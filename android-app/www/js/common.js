/* 通用：从 query 取参数 */
function getQuery(name){ const u=new URLSearchParams(location.search); return u.get(name); }
/* HTML 转义，防止存储型 XSS（车主名/备注/部门等自由文本拼接进 innerHTML） */
function esc(s){
  return String(s==null?'':s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
const channel=getQuery('channel')||window.__CHANNEL__||'h5'; // URL ?channel= 优先；打包安卓时为 qmlpars_APP；否则 H5 网页
// 后端动态 base：优先 APP_CONFIG.serverUrl（打包注入），其次 __API_BASE__，再回退同源
// 统一去掉末尾斜杠，避免与后续 '/api/...' 拼接出 '//api'（服务器地址带不带 / 都能正常打开）
const _rawApi = (window.APP_CONFIG && window.APP_CONFIG.serverUrl) || window.__API_BASE__ || location.origin;
const API = (_rawApi || '').replace(/\/+$/, '');

/* ============ 用户登录门禁 ============ */
const USER_TOKEN_KEY='qmlpars_user_token';
function getUserToken(){ return localStorage.getItem(USER_TOKEN_KEY)||''; }
function setUserToken(t){
  if(t) localStorage.setItem(USER_TOKEN_KEY,t); else localStorage.removeItem(USER_TOKEN_KEY);
  // 同步登录态给原生（桌面「今日识别」小部件需要 token 判断是否登录）
  try{
    if(window.QmlparsApp){
      if(t && typeof window.QmlparsApp.setAuthToken==='function') window.QmlparsApp.setAuthToken(t);
      else if(!t && typeof window.QmlparsApp.clearAuthToken==='function') window.QmlparsApp.clearAuthToken();
    }
  }catch(e){}
}
// 页面加载时把已有登录态补同步给原生（APP 升级/重启后无需重新登录）
try{
  var _nativeToken=getUserToken();
  if(_nativeToken && window.QmlparsApp && typeof window.QmlparsApp.setAuthToken==='function'){
    window.QmlparsApp.setAuthToken(_nativeToken);
  }
}catch(e){}
/* 当前登录用户角色（admin/manager/user）：用于前端按权限隐藏编辑/删除入口 */
function getUserRole(){ return localStorage.getItem('qmlpars_user_role')||'user'; }

/* 带用户 token 的 fetch：自动加 x-user-token，401 needLogin 时跳登录页 */
async function userFetch(url, opts){
  opts=opts||{};
  opts.headers=Object.assign({}, opts.headers, { 'x-user-token': getUserToken() });
  const r=await fetch(url, opts);
  if(r.status===401){
    let j=null; try{ j=await r.json(); }catch(e){}
    if(j&&j.needLogin){ goLogin(); }
  }
  return r;
}

/* 安全：鉴权图片不用 token 拼 URL，改为 fetch + 请求头 → Blob URL */
async function authImageBlobUrl(url){
  if(!url) return null;
  try{
    const headers={};
    const at=(typeof getToken==='function')?getToken():'';
    const ut=getUserToken();
    if(at) headers['x-admin-token']=at;
    if(ut) headers['x-user-token']=ut;
    const res=await fetch(url,{headers,cache:'no-store'});
    if(!res.ok) return null;
    return URL.createObjectURL(await res.blob());
  }catch(_){ return null; }
}
function loadAuthImage(img, url, onFail){
  if(!img) return;
  if(!url){ if(onFail) onFail(); return; }
  authImageBlobUrl(url).then(blobUrl=>{
    if(blobUrl){ img.src=blobUrl; img.dataset.blobUrl=blobUrl; }
    else if(onFail) onFail();
  });
}

/* 站点名称（来自后台设置 COMPANY_NAME，避免硬编码）。带缓存与回退 */
let _siteNameCache=null;
async function getSiteName(){
  if(_siteNameCache!==null) return _siteNameCache;
  let name='乾明工作室';
  try{
    const r=await fetch(API+'/api/settings/public');
    const j=await r.json();
    if(j&&j.success&&j.data&&j.data.COMPANY_NAME) name=j.data.COMPANY_NAME;
  }catch(_){}
  _siteNameCache=name;
  return name;
}
/* 把站点名应用到页面：所有 [data-site] 元素 + document.title（替换占位 {SITE}） */
async function applySiteName(){
  const name=await getSiteName();
  document.querySelectorAll('[data-site]').forEach(el=>{ el.textContent=name; });
  if(document.title && document.title.indexOf('{SITE}')>=0){
    document.title=document.title.replace('{SITE}', name);
  }
  const og=document.querySelector('meta[property="og:title"]');
  if(og && og.getAttribute('content') && og.getAttribute('content').indexOf('{SITE}')>=0){
    og.setAttribute('content', og.getAttribute('content').replace('{SITE}', name));
  }
  document.querySelectorAll('[data-site-suffix]').forEach(el=>{
    el.textContent = name + (el.getAttribute('data-site-suffix') || '');
  });
  // 把 OG 标签的相对图片/URL 补全为当前站点完整地址，微信/浏览器抓取分享卡片时才有效
  const origin=location.origin;
  ['og:image','og:url'].forEach(prop=>{
    const m=document.querySelector('meta[property="'+prop+'"]');
    if(!m) return;
    let v=m.getAttribute('content')||'';
    if(v && !/^https?:\/\//i.test(v)){
      v = (v.startsWith('/') ? origin : origin+'/') + v;
      m.setAttribute('content', v);
    }
  });
}

/* 站点 LOGO（三种版式，来自后台设置，绝不硬编码）。带缓存 */
let _logosCache=null;
async function getLogos(){
  if(_logosCache) return _logosCache;
  const def='/static/images/logo.png';
  const logos={ icon:def, horizontal:def, vertical:def };
  try{
    const r=await fetch(API+'/api/settings/public');
    const j=await r.json();
    if(j&&j.success&&j.data){
      if(j.data.LOGO_ICON_URL) logos.icon=j.data.LOGO_ICON_URL;
      if(j.data.LOGO_HORIZONTAL_URL) logos.horizontal=j.data.LOGO_HORIZONTAL_URL;
      if(j.data.LOGO_VERTICAL_URL) logos.vertical=j.data.LOGO_VERTICAL_URL;
    }
  }catch(_){}
  _logosCache=logos;
  return logos;
}
/* 品牌区 LOGO 渲染：variant='stack' 顶部品牌（竖>横>纯图标>默认）；variant='icon' 仅纯图标 */
async function applyBrandLogo(container, variant){
  if(!container) return;
  const logos=await getLogos();
  const siteName=await getSiteName();
  const fallback='/static/images/logo.png';
  container.innerHTML='';
  if(variant==='icon'){
    const img=document.createElement('img');
    img.src=logos.icon; img.alt=siteName; img.className='brand-logo-img';
    img.onerror=()=>{ img.src=fallback; };
    container.appendChild(img);
    return;
  }
  // stack：优先级 竖版 > 横版 > 纯图标 > 默认
  if(logos.vertical && logos.vertical!==fallback){
    const img=document.createElement('img'); img.src=logos.vertical; img.alt=siteName; img.className='brand-logo-img';
    img.onerror=()=>{ img.src=fallback; };
    const cap=document.createElement('div'); cap.className='brand-cap'; cap.textContent=siteName;
    container.appendChild(img); container.appendChild(cap);
  } else if(logos.horizontal && logos.horizontal!==fallback){
    const img=document.createElement('img'); img.src=logos.horizontal; img.alt=siteName; img.className='brand-logo-img';
    img.onerror=()=>{ img.src=fallback; };
    const cap=document.createElement('div'); cap.className='brand-cap'; cap.textContent=siteName;
    container.classList.add('brand-horizontal');
    container.appendChild(img); container.appendChild(cap);
  } else {
    const img=document.createElement('img'); img.src=logos.icon; img.alt=siteName; img.className='brand-logo-img';
    img.onerror=()=>{ img.src=fallback; };
    container.appendChild(img);
  }
}

/* 备案信息（ICP 备案号 + 公安备案号），来自后台设置，未填写则不显示。
   公安备案链接：https://beian.mps.gov.cn/#/query/webSearch?code=<备案号>
   备案号格式为「<省简称>公网安备<编号>号」（如 粤公网安备…号 / 京公网安备…号），
   提取其中的编号时，去掉开头的「X公网安备」前缀与结尾的「号」字；图标在前、编号文字在右。 */
function normalizePoliceCode(no){
  return String(no||'').replace(/^[\u4e00-\u9fa5]+公网安备/, '').replace(/号$/, '').trim();
}
function escapeHtml(s){
  return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
async function applyBeian(){
  // 登录页 / 手机端 / APP 端：两行显示（第1行版权+技术支持，第2行备案号），全部从后台「备案信息」读取，不硬编码
  const cr=document.getElementById('copyrightLine');
  const beian=document.getElementById('beianLine');
  const year=new Date().getFullYear();
  let icpNo='', policeNo='', policeUrl='', policeIconUrl='';
  try{
    const r=await fetch(API+'/api/settings/public');
    const j=await r.json();
    if(j&&j.success&&j.data){
      icpNo=j.data.ICP_NO||'';
      policeNo=j.data.POLICE_NO||'';
      policeUrl=j.data.POLICE_URL||'';
      policeIconUrl=j.data.POLICE_ICON_URL||'';
    }
  }catch(_){}
  if(cr){
    cr.innerHTML='© '+year+' 乾明工作室 版权所有 | 技术支持：乾明';
  }
  if(beian){
    const icpPart=icpNo?`<a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener">${escapeHtml(icpNo)}</a>`:'';
    const policeLink=policeUrl && policeUrl.indexOf('#')<0
      ? policeUrl + (policeNo ? '?code='+encodeURIComponent(normalizePoliceCode(policeNo)) : '')
      : 'https://beian.mps.gov.cn/#/query/webSearch' + (policeNo ? '?code='+encodeURIComponent(normalizePoliceCode(policeNo)) : '');
    const policePart=policeNo
      ? `<a href="${policeLink}" rel="noopener" class="police-link"><img src="${policeIconUrl||'/static/images/police.png'}" class="police" alt="公安备案" onerror="this.style.display='none'"> ${escapeHtml(policeNo)}</a>`
      : '';
    beian.innerHTML=icpPart + (icpPart && policePart ? '　' : '') + policePart;
  }
}

/* 网站图标 favicon 套用纯图标 LOGO（LOGO_ICON_URL），缺省回退 logo.png */
async function applyFavicon(){
  const link=document.querySelector('link[rel="icon"]');
  if(!link) return;
  const logos=await getLogos();
  link.href=(logos.icon && logos.icon!=='/static/images/logo.png') ? logos.icon : '/static/images/logo.png';
}

/* 跳转到登录页（带 redirect 回当前页） */
function goLogin(){
  setUserToken('');
  try { localStorage.removeItem('guard_auto_login'); } catch(_){}
  const target = 'login.html?redirect=' + encodeURIComponent(location.pathname + location.search);
  // iframe 内登录失效时跳顶层，避免登录页被嵌进车辆页形成套娃
  if (window.top && window.top !== window.self) window.top.location.replace(target)
  else location.replace(target)
}

/* 登录态校验：带 token 且后端 /api/auth/me 有效才返回 true（带超时兜底，避免无限 pending） */
async function checkLogin(){
  const t=getUserToken();
  if(!t) return false;
  try {
    const ctrl=new AbortController();
    const to=setTimeout(()=>ctrl.abort(), 6000);
    const r=await fetch(API+'/api/auth/me',{headers:{'x-user-token':t}, signal:ctrl.signal});
    clearTimeout(to);
    if(r.ok){ const j=await r.json(); if(j&&j.success){ try{ if(j.data&&j.data.role) localStorage.setItem('qmlpars_user_role', j.data.role); }catch(_){} return true; } }
  } catch(_){}
  return false;
}

/* 渲染用户区：顶部右上角。已登录显示用户名下拉（修改密码、退出登录） */
function renderUserArea(){
  const token=getUserToken();
  const topUser=document.getElementById('topUser');
  if(!topUser) return;
  topUser.innerHTML='';
  if(!token) return;
  const wrap=document.createElement('div'); wrap.className='user-dropdown';
  // 账号信息收起，改为齿轮图标进入设置
  const toggle=document.createElement('button'); toggle.className='user-dropdown-toggle'; toggle.title='设置';
  toggle.innerHTML='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9c.2.5.67.85 1.21 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>';
  wrap.appendChild(toggle); topUser.appendChild(wrap);

  toggle.addEventListener('click', e=>{ e.stopPropagation(); openSettings(); });
}

/* 打开/关闭修改密码弹窗 */
function openChangePwd(){ document.getElementById('pwdModal').classList.add('show'); }
function closeChangePwd(){
  const m=document.getElementById('pwdModal'); if(m) m.classList.remove('show');
  ['pwdOld','pwdNew','pwdNew2','pwdErr'].forEach(id=>{ const el=document.getElementById(id); if(el) el.value=''; });
}

/* 提交修改密码 */
async function submitChangePwd(){
  const oldP=document.getElementById('pwdOld').value.trim();
  const newP=document.getElementById('pwdNew').value.trim();
  const newP2=document.getElementById('pwdNew2').value.trim();
  const err=document.getElementById('pwdErr');
  if(!oldP||!newP){ err.textContent='请填写当前密码和新密码'; return; }
  if(newP.length<6){ err.textContent='新密码至少 6 位'; return; }
  if(newP!==newP2){ err.textContent='两次输入的新密码不一致'; return; }
  err.textContent='';
  const btn=document.getElementById('pwdOk'); btn.disabled=true; btn.textContent='修改中…';
  try{
    const r=await fetch(API+'/api/auth/change-password',{
      method:'POST', headers:{'Content-Type':'application/json','x-user-token':getUserToken()},
      body:JSON.stringify({oldPassword:oldP,newPassword:newP})
    });
    const j=await r.json();
    if(!j||!j.success) throw new Error((j&&j.message)||'修改失败');
    closeChangePwd();
    alert('密码已修改，请重新登录');
    goLogout();
  }catch(e){ err.textContent=e.message||'修改失败'; }
  finally{ btn.disabled=false; btn.textContent='确定修改'; }
}

/* 绑定修改密码弹窗事件（index.html 引入 common.js 后调用） */
function bindChangePwdEvents(){
  document.getElementById('pwdModalX').addEventListener('click', closeChangePwd);
  document.getElementById('pwdCancel').addEventListener('click', closeChangePwd);
  document.getElementById('pwdOk').addEventListener('click', submitChangePwd);
  document.getElementById('pwdModal').addEventListener('click', e=>{ if(e.target.id==='pwdModal') closeChangePwd(); });
  document.getElementById('pwdOld').addEventListener('keydown', e=>{ if(e.key==='Enter') submitChangePwd(); });
  document.getElementById('pwdNew').addEventListener('keydown', e=>{ if(e.key==='Enter') submitChangePwd(); });
  document.getElementById('pwdNew2').addEventListener('keydown', e=>{ if(e.key==='Enter') submitChangePwd(); });
}

async function doLogin(username, password, autoLogin){
  let r;
  try {
    r = await fetch(API+'/api/auth/login',{
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({username,password})
    });
  } catch (e) {
    // 网络错误/CORS 拒绝/超时等：返回友好提示而非抛错让按钮永远卡在"登录中..."
    return {ok:false, msg:'网络异常，请检查网络后重试(' + (e && e.message ? e.message : '未知错误') + ')'};
  }
  let j;
  try { j = await r.json(); } catch(e) {
    // 拿到原始 body 帮排查：opaqueredirect / opaqueresponse / 截断等
    let raw = '';
    try { raw = await r.text(); } catch(_){}
    return {ok:false, msg:'服务器返回异常(' + r.status + ',type=' + (r.type||'?') + ',body=' + (raw||'<不可读>').slice(0,80) + ')'};
  }
  if(!j){ return {ok:false, msg:'服务器返回为空'}; }
  if(j.success && j.data && j.data.token){
    setUserToken(j.data.token);
    try { localStorage.setItem('qmlpars_user_role', j.data.role || 'user'); } catch(_){}
    // 自动登录：记住账号并标记，下次直接进入；未勾选则不标记
    try {
      localStorage.setItem('guard_auto_login', autoLogin ? '1' : '');
      localStorage.setItem('guard_remember_user', username);
    } catch(_){}
    // 提示本次登录来源 IP，增强安全感知
    if(j.data.loginIp){
      try {
        const el = document.getElementById('loginIpTip');
        if(el){ el.textContent = '本次登录来源 IP：' + j.data.loginIp; el.style.display='block'; }
      } catch(_){}
    }
    // —— redirect 安全过滤：拒绝跨协议 / 跨域跳转（防御开放重定向钓鱼）
    const rawRedirect = getQuery('redirect') || 'index.html';
    let safeRedirect = 'index.html';
    try {
      // 注意 base 用 location.href（当前页面完整 URL），不能用 location.origin：
      // 页面在 /Android/login.html 时，redirect=./ 用 origin 作 base 会解析成根路径 /（引导页），
      // 用 href 作 base 则正确解析为 /Android/（APP 主页）。
      const u = new URL(rawRedirect, location.href);
      if (u.origin === location.origin) safeRedirect = u.toString();
    } catch (_) {}
    if (/^\/(?!\/)[\w\u4e00-\u9fa5./?&=%#-]*$/.test(rawRedirect)) safeRedirect = rawRedirect;
    else if (/^[\w\u4e00-\u9fa5./?&=%#-]+\.html(\?.*)?(#.*)?$/i.test(rawRedirect)) safeRedirect = rawRedirect;
    return {ok:true, redirect: safeRedirect};
  }
  return {ok:false, msg:j.message||'登录失败'};
}

/* 退出：调用后端销毁会话，清理本地 token，跳转登录页 */
async function goLogout(){
  const t=getUserToken();
  setUserToken('');
  try { localStorage.removeItem('qmlpars_user_role'); } catch(_){}
  try { localStorage.removeItem('guard_auto_login'); } catch(_){}
  if(t){ try{ await fetch(API+'/api/auth/logout',{method:'POST',headers:{'x-user-token':t}}); }catch(_){} }
  location.replace('logout.html');
}

/* 登录页专用：DOMContentLoaded 时绑定表单（仅 login.html 调用） */
function bindCpsbLogin(){
  try {
    const ru=localStorage.getItem('guard_remember_user');
    const auto=localStorage.getItem('guard_auto_login')==='1';
    // 勾选了自动登录且 token 仍有效时直接跳过登录页
    if(auto){
      checkLogin().then(ok=>{
        if(ok){
          // —— getQuery(name) 为单参数函数，此处不能无参调用（否则返回 undefined 引发 TypeError）
          const rawRedirect = getQuery('redirect') || 'index.html';
          // 开放重定向防护：仅允许站内相对路径 / 同域绝对路径，拒绝带协议或 // 的外部跳转
          let redirect = 'index.html';
          try {
            const u = new URL(rawRedirect, location.href);
            if (u.origin === location.origin) redirect = u.toString();
          } catch (_) { /* 非法 URL 走默认 */ }
          if (/^\/(?!\/)[\w\u4e00-\u9fa5./?&=%#-]*$/.test(rawRedirect)) {
            // 合法站内相对路径（开头单个 /，后不接 //，避免 //evil.com 这种协议相对 URL）
            redirect = rawRedirect;
          } else if (/^[\w\u4e00-\u9fa5./?&=%#-]+\.html(\?.*)?(#.*)?$/i.test(rawRedirect)) {
            // 合法同目录 html 跳转（如 index.html?foo=bar）
            redirect = rawRedirect;
          }
          location.replace(redirect);
        }
      }).catch(()=>{ /* checkLogin 网络异常时不阻断页面，让用户手动登录 */ });
    }
    const uEl=document.getElementById('loginUser');
    const aEl=document.getElementById('autoLogin');
    if(uEl && ru) uEl.value=ru;
    if(aEl && auto) aEl.checked=true;
  } catch(_){}
  const form=document.getElementById('loginForm');
  if(form){
    form.addEventListener('submit', async (e)=>{
      e.preventDefault();
      const u=document.getElementById('loginUser').value.trim();
      const p=document.getElementById('loginPass').value;
      const err=document.getElementById('loginErr');
      err.textContent='';
      if(!u||!p){ err.textContent='请输入账号和密码'; return; }
      const btn=form.querySelector('button[type=submit]'); btn.disabled=true; btn.textContent='登录中...';
      const auto=document.getElementById('autoLogin') && document.getElementById('autoLogin').checked;
      const res=await doLogin(u,p,auto);
      btn.disabled=false; btn.textContent='登 录';
      if(!res.ok){ err.textContent=res.msg; return; }
      location.replace(res.redirect);
    });
  }
  const pToggle=document.getElementById('pwdToggle');
  const pEl=document.getElementById('loginPass');
  if(pToggle && pEl){
    pToggle.addEventListener('click', ()=>{
      const show=pEl.type==='password';
      pEl.type=show?'text':'password';
      pToggle.innerHTML=show
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-6.5 0-10-7-10-7a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19M1 1l22 22"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
    });
  }
}

/* ============ 语音播报 ============ */
let _audioCache={};
function playSound(type){
  try{
    const map={ 'success':'Success.mp3', 'ok':'Success.mp3', 'failure':'failure.mp3', 'no':'failure.mp3', 'noresult':'noresult.mp3' };
    const file=map[type]||(type+'.mp3');
    let a=_audioCache[file];
    if(!a){
      a=new Audio('/static/sound/'+file);
      a.preload='auto';
      _audioCache[file]=a;
    }
    a.currentTime=0;
    a.play().catch(()=>{});
  }catch(e){}
}

/* ============ 标签切换 ============ */
function switchTab(name){
  const tabs={ cam:'tab-cam', q:'tab-q' };
  const panels={ cam:'panel-cam', q:'panel-q' };
  Object.keys(tabs).forEach(k=>{
    const t=document.getElementById(tabs[k]); if(t) t.classList.toggle('active', k===name);
    const p=document.getElementById(panels[k]); if(p) p.classList.toggle('active', k===name);
  });
  // 切到摄像头时：若摄像头已被关闭（如切到查询时 stopCam 停流），重新开启；否则恢复自动扫描
  if(name==='cam'){
    if(typeof startCam==='function' && (typeof stream==='undefined' || !stream)){
      startCam();
    } else if(typeof startScanning==='function'){
      startScanning();
    }
  }
  // 切到查询时，停止摄像头自动扫描，避免后台提示/语音干扰
  if(name==='q'){
    if(typeof stopCam==='function') stopCam();
    const cs=document.getElementById('camStatus');
    if(cs && cs.textContent.indexOf('未识别')>=0) cs.textContent='';
  }
  // 切换标签时自动清除上一次扫描/查询结果
  if(typeof closeResult==='function') closeResult();
}

/* ============ 结果渲染 ============ */
function showLoading(){
  const el=document.getElementById('result');
  if(el) el.innerHTML='<div class="id-card"><div class="id-info" style="text-align:center;color:var(--sub)">查询中…</div></div>';
}
function showNotFound(html){
  const el=document.getElementById('result');
  if(el) el.innerHTML='<div class="id-card"><div class="id-badge no">未找到</div><div class="id-info" style="text-align:center;color:var(--sub)">'+html+'</div></div>';
}
function row(k,v){ return '<div class="row"><span class="k">'+esc(k)+'</span><span class="v">'+esc(v)+'</span></div>'; }
// 安全：不再往 URL 拼 token，返回裸 URL；图片加载改用 loadAuthImage()
function imgUrlWithToken(url){ return url || ''; }

/* ============ 归属地（车牌 → 省·市） ============
 * Bug#10 修复：原代码 fetch('/admin/js/plate-areas.json') 在 H5 部署于子路径
 * （如 /cpsb/xxx.html）时，若该路径未被反代到 web/admin/ 就会 404。
 * 改为内联数据（同源、零网络依赖），彻底消除 404；同时保留 fetch 兜底兼容。 */
const PLATE_AREAS_DATA = {
  "京": { "province": "北京市", "cities": { "A": "北京市" } },
  "津": { "province": "天津市", "cities": { "A": "天津市" } },
  "沪": { "province": "上海市", "cities": { "A": "上海市", "B": "上海市", "C": "上海市", "D": "上海市" } },
  "渝": { "province": "重庆市", "cities": { "A": "重庆市", "B": "重庆市", "C": "重庆市", "F": "重庆市" } },
  "冀": { "province": "河北省", "cities": { "A": "石家庄", "B": "唐山", "C": "秦皇岛", "D": "邯郸", "E": "邢台", "F": "保定", "G": "张家口", "H": "承德", "J": "沧州", "R": "廊坊", "S": "衡水", "T": "衡水" } },
  "豫": { "province": "河南省", "cities": { "A": "郑州", "B": "开封", "C": "洛阳", "D": "平顶山", "E": "安阳", "F": "鹤壁", "G": "新乡", "H": "焦作", "J": "濮阳", "K": "许昌", "L": "漯河", "M": "三门峡", "N": "商丘", "P": "周口", "Q": "驻马店", "R": "南阳", "S": "信阳", "U": "洛阳", "V": "商丘" } },
  "云": { "province": "云南省", "cities": { "A": "昆明", "C": "昭通", "D": "曲靖", "E": "楚雄", "F": "玉溪", "G": "红河", "H": "文山", "J": "普洱", "K": "西双版纳", "L": "大理", "M": "保山", "N": "德宏", "P": "丽江", "Q": "怒江", "R": "迪庆", "S": "临沧" } },
  "辽": { "province": "辽宁省", "cities": { "A": "沈阳", "B": "大连", "C": "鞍山", "D": "抚顺", "E": "本溪", "F": "丹东", "G": "锦州", "H": "营口", "J": "阜新", "K": "辽阳", "L": "盘锦", "M": "铁岭", "N": "朝阳", "P": "葫芦岛" } },
  "黑": { "province": "黑龙江省", "cities": { "A": "哈尔滨", "B": "齐齐哈尔", "C": "牡丹江", "D": "佳木斯", "E": "大庆", "F": "伊春", "G": "鸡西", "H": "鹤岗", "J": "双鸭山", "K": "七台河", "L": "松花江", "M": "绥化", "N": "黑河", "P": "大兴安岭", "R": "农垦" } },
  "湘": { "province": "湖南省", "cities": { "A": "长沙", "B": "株洲", "C": "湘潭", "D": "衡阳", "E": "邵阳", "F": "岳阳", "G": "张家界", "H": "益阳", "J": "常德", "K": "娄底", "L": "郴州", "M": "永州", "N": "怀化", "U": "湘西" } },
  "皖": { "province": "安徽省", "cities": { "A": "合肥", "B": "芜湖", "C": "蚌埠", "D": "淮南", "E": "马鞍山", "F": "淮北", "G": "铜陵", "H": "安庆", "J": "黄山", "K": "阜阳", "L": "宿州", "M": "滁州", "N": "六安", "P": "宣城", "Q": "巢湖", "R": "池州" } },
  "鲁": { "province": "山东省", "cities": { "A": "济南", "B": "青岛", "C": "淄博", "D": "枣庄", "E": "东营", "F": "烟台", "G": "潍坊", "H": "济宁", "J": "泰安", "K": "威海", "L": "日照", "M": "莱芜", "N": "临沂", "P": "德州", "Q": "聊城", "R": "临沂", "S": "菏泽", "U": "青岛", "V": "潍坊", "Y": "烟台" } },
  "新": { "province": "新疆维吾尔自治区", "cities": { "A": "乌鲁木齐", "B": "昌吉", "C": "石河子", "D": "奎屯", "E": "博尔塔拉", "F": "伊犁", "G": "塔城", "H": "阿勒泰", "J": "克拉玛依", "K": "吐鲁番", "L": "哈密", "M": "巴音郭楞", "N": "阿克苏", "P": "克孜勒苏", "Q": "喀什", "R": "和田" } },
  "苏": { "province": "江苏省", "cities": { "A": "南京", "B": "无锡", "C": "徐州", "D": "常州", "E": "苏州", "F": "南通", "G": "连云港", "H": "淮安", "J": "盐城", "K": "扬州", "L": "镇江", "M": "泰州", "N": "宿迁" } },
  "浙": { "province": "浙江省", "cities": { "A": "杭州", "B": "宁波", "C": "温州", "D": "绍兴", "E": "湖州", "F": "嘉兴", "G": "金华", "H": "衢州", "J": "台州", "K": "丽水", "L": "舟山" } },
  "赣": { "province": "江西省", "cities": { "A": "南昌", "B": "赣州", "C": "宜春", "D": "吉安", "E": "上饶", "F": "抚州", "G": "九江", "H": "景德镇", "J": "萍乡", "K": "新余", "L": "鹰潭" } },
  "鄂": { "province": "湖北省", "cities": { "A": "武汉", "B": "黄石", "C": "十堰", "D": "荆州", "E": "宜昌", "F": "襄阳", "G": "鄂州", "H": "荆门", "J": "黄冈", "K": "孝感", "L": "咸宁", "M": "仙桃", "N": "潜江", "P": "神农架", "Q": "恩施", "R": "天门", "S": "随州" } },
  "桂": { "province": "广西壮族自治区", "cities": { "A": "南宁", "B": "柳州", "C": "桂林", "D": "梧州", "E": "北海", "F": "崇左", "G": "来宾", "H": "桂林", "J": "贺州", "K": "玉林", "L": "百色", "M": "河池", "N": "钦州", "P": "防城港", "R": "贵港" } },
  "甘": { "province": "甘肃省", "cities": { "A": "兰州", "B": "嘉峪关", "C": "金昌", "D": "白银", "E": "天水", "F": "酒泉", "G": "张掖", "H": "武威", "J": "定西", "K": "陇南", "L": "平凉", "M": "庆阳", "N": "临夏", "P": "甘南" } },
  "晋": { "province": "山西省", "cities": { "A": "太原", "B": "大同", "C": "阳泉", "D": "长治", "E": "晋城", "F": "朔州", "H": "忻州", "J": "吕梁", "K": "晋中", "L": "临汾", "M": "运城" } },
  "蒙": { "province": "内蒙古自治区", "cities": { "A": "呼和浩特", "B": "包头", "C": "乌海", "D": "赤峰", "E": "呼伦贝尔", "F": "兴安盟", "G": "通辽", "H": "锡林郭勒盟", "J": "乌兰察布", "K": "鄂尔多斯", "L": "巴彦淖尔", "M": "阿拉善盟" } },
  "陕": { "province": "陕西省", "cities": { "A": "西安", "B": "铜川", "C": "宝鸡", "D": "咸阳", "E": "渭南", "F": "汉中", "G": "安康", "H": "商洛", "J": "延安", "K": "榆林", "U": "西安" } },
  "吉": { "province": "吉林省", "cities": { "A": "长春", "B": "吉林", "C": "四平", "D": "辽源", "E": "通化", "F": "白山", "G": "白城", "H": "延边", "J": "松原" } },
  "闽": { "province": "福建省", "cities": { "A": "福州", "B": "莆田", "C": "泉州", "D": "厦门", "E": "漳州", "F": "龙岩", "G": "三明", "H": "南平", "J": "宁德", "K": "省直系统" } },
  "贵": { "province": "贵州省", "cities": { "A": "贵阳", "B": "六盘水", "C": "遵义", "D": "铜仁", "E": "黔西南", "F": "毕节", "G": "安顺", "H": "黔东南", "J": "黔南" } },
  "粤": { "province": "广东省", "cities": { "A": "广州", "B": "深圳", "C": "珠海", "D": "汕头", "E": "佛山", "F": "韶关", "G": "湛江", "H": "肇庆", "J": "江门", "K": "茂名", "L": "惠州", "M": "梅州", "N": "汕尾", "P": "河源", "Q": "阳江", "R": "清远", "S": "东莞", "T": "中山", "U": "潮州", "V": "揭阳", "W": "云浮", "X": "顺德", "Y": "南海", "Z": "番禺" } },
  "青": { "province": "青海省", "cities": { "A": "西宁", "B": "海东", "C": "海北", "D": "黄南", "E": "海南", "F": "果洛", "G": "玉树", "H": "海西" } },
  "藏": { "province": "西藏自治区", "cities": { "A": "拉萨", "B": "昌都", "C": "山南", "D": "日喀则", "E": "那曲", "F": "阿里", "G": "林芝", "H": "区直系统" } },
  "川": { "province": "四川省", "cities": { "A": "成都", "B": "绵阳", "C": "自贡", "D": "攀枝花", "E": "泸州", "F": "德阳", "H": "广元", "J": "遂宁", "K": "内江", "L": "乐山", "M": "资阳", "Q": "宜宾", "R": "南充", "S": "达州", "T": "雅安", "U": "阿坝", "V": "甘孜", "W": "凉山", "X": "广安", "Y": "巴中", "Z": "眉山" } },
  "宁": { "province": "宁夏回族自治区", "cities": { "A": "银川", "B": "石嘴山", "C": "吴忠", "D": "固原", "E": "中卫" } },
  "琼": { "province": "海南省", "cities": { "A": "海口", "B": "三亚", "C": "琼北", "D": "琼南", "E": "洋浦", "F": "儋州" } },
  "使": { "province": "大使馆", "cities": { "": "外国驻华大使馆" } },
  "领": { "province": "领事馆", "cities": { "": "领事馆" } }
};
let _plateAreas = PLATE_AREAS_DATA;
async function loadPlateAreas(){
  // 优先使用内联数据（零网络依赖，避免子路径部署 404）
  _plateAreas = PLATE_AREAS_DATA;
  // 兜底：若将来内联与远程不一致，尝试 fetch 同步（失败不影响）
  try{
    const r = await fetch('/admin/js/plate-areas.json', { cache:'no-cache' });
    if(r.ok){ const d = await r.json(); if(d && typeof d === 'object') _plateAreas = d; }
  }catch(e){ /* 离线/无数据时不阻塞 */ }
}
function plateArea(plate){
  const p = String(plate || '').toUpperCase().replace(/\s+/g,'').replace(/·/g,'');
  const prov = p.charAt(0);
  const info = _plateAreas[prov];
  if(!info) return '归属地：' + prov;
  const letter = p.charAt(1);
  const city = info.cities && info.cities[letter] ? info.cities[letter] : '';
  return '归属地：' + info.province + (city && city !== info.province ? ' · ' + city : '');
}
function plateType(plate){
  const p = String(plate || '').toUpperCase().replace(/\s+/g,'').replace(/·/g,'');
  if(/使|领|警/.test(p) || /WJ$/.test(p) || /O$/.test(p)) return 'white';
  if(/挂$/.test(p) || /学$/.test(p) || /港$/.test(p) || /澳$/.test(p)) return 'yellow';
  const body = p.slice(1);
  // 新能源绿牌：城市字母后紧跟 D 或 F（小型车 6 位后缀 / 大型车 5 位后缀均涵盖），中间渲染 ev-plate-mark.png 图标
  if(/^[A-Z][DF]/.test(body)) return 'green';
  // 其他 6/7 位普通车牌 → 蓝牌（小型车）
  return 'blue';
}
function plateHtml(plate){
  // 安全：车牌来自 OCR 或用户输入，必须转义后再拼入 innerHTML
  const p = String(plate || '').trim().toUpperCase().replace(/·/g,'');
  const escHtml = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const prov = escHtml(p.charAt(0)), letter = escHtml(p.charAt(1)), rest = escHtml(p.slice(2));
  const sep = plateType(plate) === 'green'
    ? '<span class="ev-mark"><img src="/static/images/ev-plate-mark.png" alt="新能源"></span>'
    : '<span class="prov"></span>';
  return '<span class="plate-no ' + plateType(plate) + '">' + prov + letter + sep + rest + '</span>';
}
function formatValidCell(validUntil){
  if(!validUntil) return '<div class="valid-long">长期</div><div class="valid-left muted">长期有效</div>';
  let target, label = '有效期至';
  // 兼容 "2026-08-25" 或 "2026-08-25 23:59"
  const m = String(validUntil).match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/);
  if(m){ target = new Date(m[1] + 'T' + (m[2] || '23:59') + ':00'); }
  else { target = new Date(validUntil); }
  if(isNaN(target.getTime())) return '<div class="valid-long">'+esc(validUntil)+'</div>';
  const now = new Date();
  const diffMs = target.getTime() - now.getTime();
  const days = Math.ceil(diffMs / 86400000);
  const dateStr = (m ? m[1] : validUntil);
  if(days < 0){
    return '<div class="valid-long">'+esc(dateStr)+'</div>' +
      '<div class="valid-left expired">已过期 '+Math.abs(days)+' 天</div>';
  } else if(days === 0){
    return '<div class="valid-long">'+esc(dateStr)+'</div>' +
      '<div class="valid-left warn">今天到期</div>';
  } else {
    const cls = days <= 7 ? 'warn' : 'ok';
    return '<div class="valid-long">'+esc(dateStr)+'</div>' +
      '<div class="valid-left '+cls+'">还有 '+days+' 天到期</div>';
  }
}
function zoomPhoto(url){
  let m = document.getElementById('zoomModal');
  if(!m){
    m = document.createElement('div');
    m.id = 'zoomModal';
    m.className = 'modal-mask';
    m.innerHTML = '<div class="modal" style="background:transparent;box-shadow:none;border:none;max-width:92vw">' +
      '<img id="zoomImg" style="max-width:92vw;max-height:82vh;border-radius:12px;display:block" alt="车辆大图"></div>';
    document.body.appendChild(m);
    m.addEventListener('click', () => m.classList.remove('show'));
  }
  document.getElementById('zoomImg').src = url;
  m.classList.add('show');
}
/* 渲染车辆详情模态框（车辆管理页与扫描结果共用，确保显示一致） */
function renderDetail(v, modalId){
  modalId = modalId || 'detailModal';
  const modal = document.getElementById(modalId);
  if(!modal) return;
  const areaPure = plateArea(v.plateNo || '').replace(/^归属地：/, '');
  const el = modal.querySelector('#dPlate');
  if(el){
    const pp = String(v.plateNo || '').toUpperCase().replace(/·/g, '');
    const sep = plateType(v.plateNo || '') === 'green'
      ? '<span class="ev-mark"><img src="/static/images/ev-plate-mark.png" alt="新能源"></span>'
      : '<span class="prov"></span>';
    el.className = 'plate-no ' + plateType(v.plateNo || '');
    el.innerHTML = pp.charAt(0) + pp.charAt(1) + sep + pp.slice(2);
  }
  const sub = modal.querySelector('#dSub'); if(sub) sub.textContent = areaPure;
  const set = (id, val) => { const n = modal.querySelector('#' + id); if(n) n.textContent = (val || '-'); };
  set('dOwner', v.owner);
  set('dPhone', v.phone);
  set('dDept', (v.department || '').split(/[,，]/).map(s => s.trim()).filter(Boolean).join(' / '));
  set('dRemark', v.remark);
  const valid = modal.querySelector('#dValid'); if(valid) valid.innerHTML = formatValidCell(v.validUntil);
  // 缩略图
  const thumbImg = modal.querySelector('#dThumbImg');
  const thumbEmpty = modal.querySelector('#dThumbEmpty');
  const thumb = modal.querySelector('#dThumb');
  const photoUrl = (v.photoUrl) ? imgUrlWithToken(v.photoUrl) : '';
  if(v.photo && photoUrl && thumbImg){
    thumbImg.style.display = '';
    loadAuthImage(thumbImg, photoUrl);
    if(thumbEmpty) thumbEmpty.style.display = 'none';
    if(thumb){ thumb.onclick = async () => { const b=await authImageBlobUrl(photoUrl); if(b) zoomPhoto(b); }; thumb.style.cursor = 'pointer'; }
  } else if(thumbImg){
    thumbImg.removeAttribute('src'); thumbImg.style.display = 'none';
    if(thumbEmpty) thumbEmpty.style.display = '';
    if(thumb){ thumb.onclick = null; thumb.style.cursor = 'default'; }
  }
  // 命中时恢复"未找到提示隐藏 + 删除/编辑显示"（避免上轮未命中残留）
  const nfR = modal.querySelector('#dNotFound'); if(nfR) nfR.style.display='none';
  const delR = modal.querySelector('#detail-del'); if(delR) delR.style.display='';
  const editR = modal.querySelector('#detail-edit'); if(editR) editR.style.display='';
  // 删除/编辑按钮
  const del = modal.querySelector('#detail-del');
  const edit = modal.querySelector('#detail-edit');
  if(del) del.onclick = () => { closeDetail(modalId); if(typeof delVehicle==='function') delVehicle(v.id); };
  if(edit) edit.onclick = () => { closeDetail(modalId); if(typeof editVehicle==='function') editVehicle(v.id); };
  modal.classList.add('show');
}
function closeDetail(modalId){
  modalId = modalId || 'detailModal';
  const modal = document.getElementById(modalId);
  if(modal) modal.classList.remove('show');
}
function initDetailModal(modalId){
  modalId = modalId || 'detailModal';
  const modal = document.getElementById(modalId);
  if(!modal) return;
  const x = modal.querySelector('#detail-close'); if(x) x.onclick = () => closeDetail(modalId);
  modal.addEventListener('click', e => { if(e.target === e.currentTarget) closeDetail(modalId); });
}
/* 扫描 / 搜索结果：页面内下拉卡片（视觉与车辆管理页详情框一致，DOM 结构同 .modal 但不弹窗） */
function showResult(plate, data){
  data=data||{};
  const v0 = data.vehicle || null;
  const ok = !!v0 && data.isInternal!==false;
  const el = document.getElementById('result');
  if(!el) return;
  const pp = String((v0 && v0.plateNo) || plate || data.plateNo || '').toUpperCase().replace(/·/g, '');
  const areaPure = plateArea(pp).replace(/^归属地：/, '');
  // 车牌 DOM（用 plateHtml 输出完整 <span class="plate-no">）
  const plateDom = plateHtml(pp);
  if(v0 && ok){
    const v = Object.assign({}, v0);
    v.plateNo = v.plateNo || pp;
    v.photoUrl = v.photoUrl || (v.photo && v.id ? ('/api/vehicles/' + v.id + '/photo') : '');
    const photoUrl = v.photoUrl ? imgUrlWithToken(v.photoUrl) : '';
    const hasPhoto = !!(v.photo && String(v.photo).trim());
    const thumbInner = (hasPhoto && photoUrl)
      ? '<img data-auth-photo="'+esc(photoUrl)+'" src="" alt="车辆缩略图" onerror="this.style.display=\'none\'">'
      : '<div class="d-thumb-empty" title="暂无车辆图片">' +
          '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M5 11l1.5-4.5A2 2 0 0 1 8.4 5h7.2a2 2 0 0 1 1.9 1.5L19 11h.5a1.5 1.5 0 0 1 1.5 1.5V17a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H6v1a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-4.5A1.5 1.5 0 0 1 4.5 11H5zm2.1 0h9.8l-1.1-3.2a.5.5 0 0 0-.47-.35H8.67a.5.5 0 0 0-.47.35L7.1 11zM7.5 14a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4zm9 0a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4z"/></svg>' +
        '</div>';
    const dept = (v.department||'').split(/[,，]/).map(s=>s.trim()).filter(Boolean).join(' / ');
    const passTxt = ok ? '✓ 可放行' : '✕ 不可放行';
    const passCls = ok ? 'ok' : 'no';
    el.innerHTML =
      '<div class="id-card">' +
        '<div class="result-head">' +
          '<button class="id-close" onclick="closeResult()">×</button>' +
          '<div class="result-plate"><div class="modal-plate-wrap">'+plateDom+'</div></div>' +
          '<div class="result-dept">'+esc(dept || areaPure)+'</div>' +
          '<div class="result-pass '+passCls+'">'+passTxt+'</div>' +
        '</div>' +
        '<div class="modal-body">' +
          '<div class="d-row d-row-owner">' +
            '<div class="d-label">车主</div>' +
            '<div class="d-value">'+esc(v.owner||'-')+'</div>' +
            '<div class="d-thumb" id="dThumb">'+thumbInner+'</div>' +
          '</div>' +
          '<div class="d-row"><div class="d-label">电话</div><div class="d-value">'+(v.phone?esc(v.phone):'-')+'</div></div>' +
          '<div class="d-row"><div class="d-label">归属地</div><div class="d-value">'+esc(areaPure||'-')+'</div></div>' +
          '<div class="d-row"><div class="d-label">有效期</div><div class="d-value">'+formatValidCell(v.validUntil)+'</div></div>' +
          '<div class="d-row"><div class="d-label">备注</div><div class="d-value">'+(v.remark?esc(v.remark):'-')+'</div></div>' +
        '</div>' +
      '</div>';
    // 安全：异步加载鉴权照片（URL 不含 token）
    const authImg = el.querySelector('img[data-auth-photo]');
    if(authImg){
      loadAuthImage(authImg, authImg.getAttribute('data-auth-photo'));
      const thumbWrap = authImg.parentElement;
      if(thumbWrap){ thumbWrap.style.cursor='pointer'; thumbWrap.onclick=async()=>{ const b=await authImageBlobUrl(authImg.getAttribute('data-auth-photo')); if(b) zoomPhoto(b); }; }
    }
    playSound('success');
  } else {
    el.innerHTML =
      '<div class="id-card">' +
        '<div class="result-head">' +
          '<button class="id-close" onclick="closeResult()">×</button>' +
          '<div class="result-plate"><div class="modal-plate-wrap">'+plateDom+'</div></div>' +
          '<div class="result-dept">'+esc(areaPure)+'</div>' +
        '</div>' +
        '<div class="result-notfound">'+(data.notFoundText || '未找到车辆记录')+'</div>' +
      '</div>';
    playSound('failure');
  }
  setTimeout(()=>{ const c=el.querySelector('.id-card'); if(c) c.scrollIntoView({behavior:'smooth', block:'nearest'}); }, 50);
}

/* ============ 分享 ============ */
function toast(msg){
  let t=document.getElementById('toast');
  if(!t){ t=document.createElement('div'); t.id='toast'; t.style.cssText='position:fixed;left:50%;top:18%;transform:translateX(-50%);z-index:60;background:rgba(29,39,51,.92);color:#fff;padding:8px 16px;border-radius:8px;font-size:13px;box-shadow:0 4px 16px rgba(0,0,0,.35);transition:opacity .3s;'; document.body.appendChild(t); }
  t.textContent=msg; t.style.opacity='1';
  clearTimeout(t._timer); t._timer=setTimeout(()=>{ t.style.opacity='0'; }, 1800);
}
// 通用模态确认框（替代原生 confirm），返回 Promise<boolean>
function confirmModal(title, message, confirmText, danger) {
  return new Promise(resolve => {
    const id = 'confirm-modal-' + Date.now();
    const mask = document.createElement('div');
    mask.className = 'modal-mask show';
    mask.id = id;
    mask.innerHTML =
      '<div class="modal confirm-modal">' +
        '<div class="modal-head"><span>' + escapeHtml(title || '确认操作') + '</span></div>' +
        '<div class="modal-body"><p class="confirm-msg">' + escapeHtml(message || '') + '</p></div>' +
        '<div class="modal-foot">' +
          '<button class="btn" data-act="cancel">取消</button>' +
          '<button class="btn ' + (danger ? 'danger' : 'primary') + '" data-act="ok">' + escapeHtml(confirmText || '确定') + '</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(mask);
    const close = (val) => { mask.remove(); resolve(val); };
    mask.querySelector('[data-act="cancel"]').onclick = () => close(false);
    mask.querySelector('[data-act="ok"]').onclick = () => close(true);
  });
}
async function copyLink(){
  const url=location.href;
  const site=await getSiteName();
  const shareText='【'+site+' 车牌识别系统】：'+url;
  if(navigator.share){
    navigator.share({ title:site+' 车牌识别系统', text:shareText, url:url }).catch(()=>{});
    return;
  }
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(shareText).then(()=>toast('分享文字已复制，去粘贴吧')).catch(()=>toast('复制失败，请手动复制'));
  }else{
    const ta=document.createElement('textarea'); ta.value=shareText; document.body.appendChild(ta); ta.select();
    try{ document.execCommand('copy'); toast('分享文字已复制，去粘贴吧'); }catch(e){ toast('复制失败，请手动复制'); }
    document.body.removeChild(ta);
  }
}

/* APP 新版本检测：仅对构建时注入版本号的 APP 生效（UA: qmlparsAPP/x.y.z） */
function _verParts(v){ return String(v||'').split('.').map(n=>parseInt(n,10)||0); }
function _verGt(a,b){
  const x=_verParts(a), y=_verParts(b);
  for(let i=0;i<Math.max(x.length,y.length);i++){
    const xi=x[i]||0, yi=y[i]||0;
    if(xi!==yi) return xi>yi;
  }
  return false;
}
/* APP 内更新：优先调用原生下载并拉起安装（window.QmlparsApp），无桥接时回退下载页 */
async function startAppUpdate(tip){
  const bridge = window.QmlparsApp;
  if(!bridge || typeof bridge.installUpdate!=='function'){ location.href='/app'; return; }
  try{
    if(tip) tip.textContent='正在获取安装包…';
    let name='';
    try{
      const r=await fetch('/api/buildapp/latest?_='+Date.now(),{cache:'no-store'});
      if(r.ok){ const j=await r.json(); name=(j&&j.data&&j.data.outName)||''; }
    }catch(e){}
    if(!name){
      if(tip) tip.textContent='未找到安装包，请到下载页手动下载';
      location.href='/app'; return;
    }
    if(tip) tip.textContent='正在下载新版本…';
    bridge.installUpdate(location.origin + '/app/downloads/' + encodeURIComponent(name));
  }catch(e){ location.href='/app'; }
}
async function checkAppUpdate(){
  try{
    const m=/qmlparsAPP\/(\d+(?:\.\d+)*)/i.exec(navigator.userAgent||'');
    if(!m) return;
    const cur=m[1];
    const r=await fetch('/version.json?_='+Date.now(),{cache:'no-store'});
    if(!r.ok) return;
    const j=await r.json();
    const latest=(j&&j.version)||'';
    if(!latest||!_verGt(latest,cur)) return;
    try{ if(localStorage.getItem('qmlpars_app_ignore')===latest) return; }catch(e){}
    if(document.getElementById('appUpdateBar')) return;
    const bar=document.createElement('div');
    bar.id='appUpdateBar';
    bar.style.cssText='position:fixed;left:12px;right:12px;bottom:18px;z-index:9999;background:#0f172a;color:#fff;border-radius:12px;padding:10px 12px;display:flex;align-items:center;gap:10px;box-shadow:0 8px 24px rgba(0,0,0,.35);font-size:13px';
    const tip=document.createElement('span'); tip.style.flex='1'; tip.textContent='发现新版本 v'+latest;
    const go=document.createElement('button'); go.type='button'; go.textContent='立即更新'; go.style.cssText='background:#2563eb;color:#fff;padding:6px 12px;border-radius:8px;border:0;font-size:13px;cursor:pointer';
    go.onclick=function(){ go.disabled=true; startAppUpdate(tip); };
    const ig=document.createElement('button'); ig.type='button'; ig.textContent='忽略'; ig.style.cssText='background:transparent;border:0;color:#94a3b8;font-size:13px';
    ig.onclick=()=>{ try{ localStorage.setItem('qmlpars_app_ignore',latest); }catch(e){} bar.remove(); };
    bar.appendChild(tip); bar.appendChild(go); bar.appendChild(ig);
    document.body.appendChild(bar);
  }catch(e){}
}
window.addEventListener('load', function(){ setTimeout(checkAppUpdate, 2000); });

/* ================= APP 设置（齿轮入口） ================= */
const OFFLINE_PKG_KEY='qmlpars_offline_pkg';
const OFFLINE_META_KEY='qmlpars_offline_meta';

function nativeApp(){ try{ return window.QmlparsApp||null }catch(e){ return null } }

function ensureSettingsUI(){
  if(document.getElementById('appSettingsMask')) return;
  const style=document.createElement('style');
  style.textContent=`
  .as-mask{position:fixed;inset:0;background:rgba(2,6,23,.66);backdrop-filter:blur(3px);z-index:9998;display:none;align-items:center;justify-content:center;padding:18px}
  .as-mask.show{display:flex}
  .as-card{width:100%;max-width:420px;max-height:86vh;overflow:auto;background:#0F172A;border:1px solid #1E293B;border-radius:16px;color:#E2E8F0;box-shadow:0 20px 50px rgba(0,0,0,.5)}
  .as-head{display:flex;align-items:center;justify-content:space-between;padding:16px 18px 10px;font-size:16px;font-weight:600}
  .as-head button{background:transparent;border:0;color:#94A3B8;font-size:20px;line-height:1;cursor:pointer}
  .as-user{padding:0 18px 10px;color:#64748B;font-size:12px;border-bottom:1px solid #1E293B}
  .as-row{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;padding:14px 18px;background:transparent;border:0;border-bottom:1px solid #16202E;color:#E2E8F0;font-size:14px;text-align:left}
  .as-row:active{background:#16202E}
  .as-row.danger{color:#F87171}
  .as-label{display:block;font-size:14px}
  .as-sub{display:block;color:#64748B;font-size:12px;margin-top:3px}
  .as-col{display:block}
  .as-progress{height:4px;background:#1E293B;border-radius:4px;margin:10px 18px 0;overflow:hidden;display:none}
  .as-progress.show{display:block}
  .as-progress i{display:block;height:100%;width:0;background:linear-gradient(90deg,#1890FF,#36CFC9);transition:width .2s}
  .as-btn{margin:10px 18px 14px;width:calc(100% - 36px);padding:10px;border-radius:10px;border:1px solid rgba(56,189,248,.4);background:rgba(24,144,255,.14);color:#4CB3FF;font-size:14px}
  .as-btn:disabled{opacity:.6}
  .as-switch{position:relative;width:46px;height:26px;flex:none}
  .as-switch input{opacity:0;width:0;height:0}
  .as-switch i{position:absolute;inset:0;background:#334155;border-radius:20px;transition:.2s}
  .as-switch i:before{content:"";position:absolute;width:20px;height:20px;left:3px;top:3px;background:#fff;border-radius:50%;transition:.2s}
  .as-switch input:checked + i{background:linear-gradient(135deg,#1890FF,#36CFC9)}
  .as-switch input:checked + i:before{transform:translateX(20px)}
  .as-tip{padding:12px 18px 16px;color:#475569;font-size:11px;line-height:1.5}
  .as-toast{position:fixed;left:50%;bottom:70px;transform:translateX(-50%);background:rgba(15,23,42,.96);color:#E2E8F0;border:1px solid #1E293B;padding:9px 16px;border-radius:10px;font-size:13px;z-index:9999;opacity:0;transition:opacity .2s;pointer-events:none}
  .as-toast.show{opacity:1}
  .as-input{display:block;width:100%;margin-top:10px;padding:11px 12px;border-radius:10px;border:1px solid #1E293B;background:#0B1118;color:#E2E8F0;font-size:14px;outline:none}
  .as-input:focus{border-color:#38BDF8}`;
  document.head.appendChild(style);

  const mask=document.createElement('div');
  mask.id='appSettingsMask'; mask.className='as-mask';
  mask.innerHTML=`<div class="as-card" role="dialog" aria-label="设置">
    <div class="as-head"><span>设置</span><button id="asClose" aria-label="关闭">✕</button></div>
    <div class="as-user" id="asUser">当前账号：—</div>
    <button class="as-row" id="asClear"><span><span class="as-label">清除缓存</span><span class="as-sub">清理页面与图片缓存，保留登录状态</span></span><span style="color:#64748B">›</span></button>
    <div class="as-row as-col">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
        <span><span class="as-label">离线数据包</span><span class="as-sub" id="asOfflineMeta">未下载</span></span>
      </div>
      <div class="as-progress" id="asOfflineProg"><i id="asOfflineBar"></i></div>
      <div style="display:flex;gap:8px;margin-top:10px">
        <button class="as-btn" id="asOfflineCheck" style="margin:0;flex:1;background:transparent;border-color:#1E293B;color:#94A3B8">检查更新</button>
        <button class="as-btn" id="asOfflineBtn" style="margin:0;flex:1.4">下载 / 更新</button>
      </div>
    </div>
    <div class="as-row"><span class="as-label">开屏动画</span><label class="as-switch"><input type="checkbox" id="asSplash"><i></i></label></div>
    <button class="as-row" id="asChangePwd"><span class="as-label">修改密码</span><span style="color:#64748B">›</span></button>
    <button class="as-row danger" id="asLogout"><span class="as-label">退出登录</span><span style="color:#F87171">›</span></button>
    <div class="as-tip">离线包仅包含车辆基础信息（车牌、车主、部门、有效期等），用于本地查询；识别仍需联网。</div>
  </div>`;
  document.body.appendChild(mask);

  // 修改密码弹窗（独立于页面里可能不存在的 pwdModal，保证 APP 内一定能用）
  const pwd=document.createElement('div');
  pwd.id='asPwdMask'; pwd.className='as-mask';
  pwd.innerHTML=`<div class="as-card" style="max-width:360px">
    <div class="as-head"><span>修改密码</span><button id="asPwdClose" aria-label="关闭">✕</button></div>
    <div style="padding:0 18px 18px">
      <input id="asPwdOld" class="as-input" type="password" placeholder="当前密码" autocomplete="current-password">
      <input id="asPwdNew" class="as-input" type="password" placeholder="新密码（至少 6 位）" autocomplete="new-password">
      <input id="asPwdNew2" class="as-input" type="password" placeholder="确认新密码" autocomplete="new-password">
      <div id="asPwdErr" style="color:#F87171;font-size:12px;min-height:18px;margin-top:8px"></div>
      <button id="asPwdOk" class="as-btn" style="margin:4px 0 0;width:100%">确定修改</button>
    </div>
  </div>`;
  document.body.appendChild(pwd);
  pwd.addEventListener('click', e=>{ if(e.target===pwd) closePwdModal(); });
  document.getElementById('asPwdClose').addEventListener('click', closePwdModal);
  document.getElementById('asPwdOk').addEventListener('click', submitPwdModal);
  ['asPwdOld','asPwdNew','asPwdNew2'].forEach(id=>{
    document.getElementById(id).addEventListener('keydown', e=>{ if(e.key==='Enter') submitPwdModal(); });
  });

  mask.addEventListener('click', e=>{ if(e.target===mask) closeSettings(); });
  document.getElementById('asClose').addEventListener('click', closeSettings);
  document.getElementById('asClear').addEventListener('click', clearAppCache);
  document.getElementById('asOfflineBtn').addEventListener('click', downloadOfflinePackage);
  document.getElementById('asOfflineCheck').addEventListener('click', ()=>checkOfflineUpdate(true));
  document.getElementById('asChangePwd').addEventListener('click', ()=>{
    closeSettings();
    openPwdModal();
  });
  document.getElementById('asLogout').addEventListener('click', ()=>{ closeSettings(); goLogout(); });
  document.getElementById('asSplash').addEventListener('change', e=>{
    const br=nativeApp();
    if(br && typeof br.setSplashEnabled==='function'){
      try{ br.setSplashEnabled(!!e.target.checked); settingsToast(e.target.checked?'已开启开屏动画':'已关闭开屏动画'); }
      catch(err){ settingsToast('设置失败'); }
    } else {
      settingsToast('浏览器端不支持该设置');
    }
  });
}

function openSettings(){
  ensureSettingsUI();
  syncSplashSwitch();
  refreshAccountInfo();
  // 离线包只在用户点「检查更新 / 下载」时联网，打开设置仅展示本地信息
  renderLocalOffline();
  document.getElementById('appSettingsMask').classList.add('show');
}
function closeSettings(){
  const m=document.getElementById('appSettingsMask'); if(m) m.classList.remove('show');
}

/* 当前账号：显示账号 + 姓名 */
async function refreshAccountInfo(){
  const el=document.getElementById('asUser'); if(!el) return;
  const token=getUserToken();
  if(!token){ el.textContent='当前账号：未登录'; return; }
  el.textContent='当前账号：加载中…';
  try{
    const r=await fetch(API+'/api/auth/me',{headers:{'x-user-token':token},cache:'no-store'});
    const j=await r.json();
    if(j&&j.success&&j.data){
      const d=j.data;
      el.textContent='账号：'+(d.username||'-')+(d.name?('　姓名：'+d.name):'');
    } else {
      el.textContent='账号：'+(localStorage.getItem('guard_remember_user')||'已登录');
    }
  }catch(e){
    el.textContent='账号：'+(localStorage.getItem('guard_remember_user')||'已登录')+'（离线）';
  }
}

function syncSplashSwitch(){
  const sw=document.getElementById('asSplash');
  if(!sw) return;
  const br=nativeApp();
  let on=true;
  try{ if(br && typeof br.getSplashEnabled==='function') on=!!br.getSplashEnabled(); }catch(e){}
  sw.checked=on;
}

function getLocalOfflineMeta(){
  try{
    const m=JSON.parse(localStorage.getItem(OFFLINE_META_KEY)||'null');
    if(m && typeof m.count==='number') return m;
  }catch(e){}
  return null;
}

/* 仅展示本地离线包信息（打开设置时调用，不联网） */
function renderLocalOffline(){
  const meta=document.getElementById('asOfflineMeta');
  const btn=document.getElementById('asOfflineBtn');
  if(!meta) return;
  const local=getLocalOfflineMeta();
  if(local){
    const kb=Math.max(1, Math.round((local.size||0)/1024));
    meta.textContent='本地：'+local.count+' 辆 · '+kb+'KB · 更新于 '+(local.generatedAt||local.savedAt||'');
    if(btn) btn.textContent='重新下载';
  } else {
    meta.textContent='未下载，点击「下载 / 更新」获取车辆数据';
    if(btn) btn.textContent='下载';
  }
}

/* 手动检查更新：点「检查更新」时才请求服务器比对 */
async function checkOfflineUpdate(manual){
  const meta=document.getElementById('asOfflineMeta');
  const btn=document.getElementById('asOfflineBtn');
  if(!meta) return;
  const local=getLocalOfflineMeta();
  if(!getUserToken()){
    if(manual) settingsToast('请先登录');
    renderLocalOffline();
    return;
  }
  if(manual){ meta.textContent='正在检查服务器更新…'; }
  try{
    const r=await fetch(API+'/api/app/offline-package/meta',{headers:{'x-user-token':getUserToken()},cache:'no-store'});
    const j=await r.json();
    if(!j||!j.success||!j.data) throw new Error((j&&j.message)||'bad');
    const srv=j.data;
    if(!local){
      meta.textContent='检测到服务器有最新数据（'+srv.count+' 辆），尚未下载';
      if(btn) btn.textContent='立即下载';
      if(manual) settingsToast('有最新数据，可点击下载');
      return;
    }
    if(local.version && srv.version && local.version===srv.version){
      meta.textContent='当前数据为最新数据 · '+local.count+' 辆 · 更新于 '+(local.generatedAt||local.savedAt||'');
      if(btn) btn.textContent='重新下载';
      if(manual) settingsToast('当前数据为最新数据');
    } else {
      meta.textContent='检测到有最新数据（服务器 '+srv.count+' 辆 · '+srv.generatedAt+'），本地 '+local.count+' 辆';
      if(btn) btn.textContent='立即更新';
      if(manual) settingsToast('检测到有最新数据');
    }
  }catch(e){
    if(manual){
      settingsToast('检查失败，请检查网络');
      renderLocalOffline();
    }
  }
}

/* 清除缓存：清 WebView 缓存 + 页面缓存，保留登录 token */
async function clearAppCache(){
  try{
    const br=nativeApp();
    if(br && typeof br.clearCache==='function') br.clearCache();
    if(window.caches && caches.keys){
      const keys=await caches.keys();
      await Promise.all(keys.map(k=>caches.delete(k)));
    }
    try{ sessionStorage.clear(); }catch(e){}
    settingsToast('缓存已清除，登录状态已保留');
  }catch(e){ settingsToast('清除失败，请重试'); }
}

/* 离线包：下载车辆基础信息到本机（带进度，手动触发） */
async function downloadOfflinePackage(){
  const btn=document.getElementById('asOfflineBtn');
  const prog=document.getElementById('asOfflineProg');
  const bar=document.getElementById('asOfflineBar');
  const meta=document.getElementById('asOfflineMeta');
  if(!getUserToken()){ settingsToast('请先登录'); return; }
  btn.disabled=true; btn.textContent='下载中…';
  prog.classList.add('show'); bar.style.width='0%';
  if(meta) meta.textContent='正在下载… 0%';
  const setProgress=(pct, received)=>{
    if(pct!=null){
      bar.style.width=pct+'%';
      if(meta) meta.textContent='正在下载… '+pct+'%';
    }else{
      // 拿不到总长度时按已下载大小提示，用滚动条示意
      bar.style.width='60%';
      if(meta) meta.textContent='正在下载… '+(Math.max(1, Math.round(received/1024)))+'KB';
    }
  };
  try{
    const r=await fetch(API+'/api/app/offline-package',{headers:{'x-user-token':getUserToken()},cache:'no-store'});
    if(!r.ok) throw new Error('HTTP '+r.status);
    const total=parseInt(r.headers.get('content-length')||'0',10);
    let text='';
    if(r.body && typeof r.body.getReader==='function'){
      const reader=r.body.getReader();
      let received=0;
      const chunks=[];
      for(;;){
        const {done,value}=await reader.read();
        if(done) break;
        if(value){ chunks.push(value); received+=value.length; }
        const pct=total? Math.min(99, Math.round(received/total*100)) : null;
        setProgress(pct, received);
      }
      const buf=new Uint8Array(received);
      let off=0;
      for(const c of chunks){ buf.set(c, off); off+=c.length; }
      text=new TextDecoder('utf-8').decode(buf);
    } else {
      setProgress(null, 0);
      text=await r.text();
    }
    const j=JSON.parse(text);
    if(!j.success) throw new Error((j&&j.message)||'下载失败');
    const dataText=JSON.stringify(j.data);
    localStorage.setItem(OFFLINE_PKG_KEY,dataText);
    localStorage.setItem(OFFLINE_META_KEY,JSON.stringify({
      count:j.data.count||0, generatedAt:j.data.generatedAt||'', version:j.data.version||'',
      size:dataText.length, savedAt:new Date().toLocaleString()
    }));
    bar.style.width='100%';
    const kb=Math.max(1, Math.round(dataText.length/1024));
    if(meta) meta.textContent='当前数据为最新数据 · '+(j.data.count||0)+' 辆 · '+kb+'KB · 更新于 '+(j.data.generatedAt||'');
    settingsToast('下载完成，当前数据为最新数据');
  }catch(e){
    if(meta) meta.textContent='下载失败：'+(e.message||'网络异常');
    settingsToast('下载失败，请检查网络');
  }finally{
    btn.disabled=false; btn.textContent='重新下载';
    setTimeout(()=>{ prog.classList.remove('show'); bar.style.width='0'; }, 800);
  }
}

/* ===== 设置内修改密码 ===== */
function openPwdModal(){
  ensureSettingsUI();
  const m=document.getElementById('asPwdMask'); if(!m) return;
  ['asPwdOld','asPwdNew','asPwdNew2'].forEach(id=>{ const el=document.getElementById(id); if(el) el.value=''; });
  const err=document.getElementById('asPwdErr'); if(err) err.textContent='';
  m.classList.add('show');
}
function closePwdModal(){
  const m=document.getElementById('asPwdMask'); if(m) m.classList.remove('show');
}
async function submitPwdModal(){
  const oldP=(document.getElementById('asPwdOld')||{}).value||'';
  const newP=(document.getElementById('asPwdNew')||{}).value||'';
  const newP2=(document.getElementById('asPwdNew2')||{}).value||'';
  const err=document.getElementById('asPwdErr');
  const btn=document.getElementById('asPwdOk');
  const setErr=m=>{ if(err) err.textContent=m; };
  if(!oldP||!newP){ setErr('请填写当前密码和新密码'); return; }
  if(newP.length<6){ setErr('新密码至少 6 位'); return; }
  if(newP!==newP2){ setErr('两次输入的新密码不一致'); return; }
  setErr('');
  if(btn){ btn.disabled=true; btn.textContent='修改中…'; }
  try{
    const r=await fetch(API+'/api/auth/change-password',{
      method:'POST',
      headers:{'Content-Type':'application/json','x-user-token':getUserToken()},
      body:JSON.stringify({oldPassword:oldP,newPassword:newP})
    });
    const j=await r.json();
    if(!j||!j.success) throw new Error((j&&j.message)||'修改失败');
    closePwdModal();
    settingsToast('密码已修改，请重新登录');
    setTimeout(()=>goLogout(), 900);
  }catch(e){
    setErr(e.message||'修改失败');
  }finally{
    if(btn){ btn.disabled=false; btn.textContent='确定修改'; }
  }
}

/* 本地查询车辆（离线包命中返回车辆对象，未命中返回 null） */
function offlineFindVehicle(plateNo){
  try{
    const raw=localStorage.getItem(OFFLINE_PKG_KEY); if(!raw) return null;
    const pkg=JSON.parse(raw); const list=(pkg&&pkg.vehicles)||[];
    const key=String(plateNo||'').toUpperCase().replace(/\s/g,'');
    for(let i=0;i<list.length;i++){
      const v=list[i];
      if(String(v.plateNo||'').toUpperCase().replace(/\s/g,'')===key) return v;
    }
  }catch(e){}
  return null;
}

function settingsToast(msg){
  let t=document.getElementById('asToast');
  if(!t){ t=document.createElement('div'); t.id='asToast'; t.className='as-toast'; document.body.appendChild(t); }
  t.textContent=msg; t.classList.add('show');
  clearTimeout(t._timer); t._timer=setTimeout(()=>t.classList.remove('show'), 1800);
}
