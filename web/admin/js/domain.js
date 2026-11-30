// ===== 域名与 HTTPS 证书（系统设置内） =====

let dmCurrentDomains = []
let dmUpdateNote = ''

function dmStat(container, key, value, cls) {
  const el = document.createElement('div')
  el.className = 'dm-stat'
  const k = document.createElement('div')
  k.className = 'k'
  k.textContent = key
  const v = document.createElement('div')
  v.className = 'v' + (cls ? ' ' + cls : '')
  v.textContent = value == null || value === '' ? '—' : String(value)
  el.appendChild(k)
  el.appendChild(v)
  container.appendChild(el)
  return v
}

function dmDomainStat(container, d) {
  const el = document.createElement('div')
  el.className = 'dm-stat'
  const k = document.createElement('div')
  k.className = 'k'
  k.textContent = '访问域名'
  const v = document.createElement('div')
  v.className = 'v'
  const text = document.createElement('span')
  text.textContent = (d.domains && d.domains.length ? d.domains.join(', ') : d.domain) || '未获取'
  v.appendChild(text)

  const edit = document.createElement('span')
  edit.textContent = '修改'
  edit.title = '修改访问域名，多个域名用逗号分隔'
  edit.style.cssText = 'cursor:pointer;color:#60a5fa;font-size:12px;margin-left:8px;font-weight:400'
  edit.addEventListener('click', () => {
    const input = document.getElementById('dm-domain')
    if (!input) return
    input.value = dmCurrentDomains.join(', ')
    input.focus()
    input.scrollIntoView({ behavior: 'smooth', block: 'center' })
  })
  v.appendChild(edit)

  if (dmUpdateNote) {
    const note = document.createElement('span')
    note.textContent = ' · ' + dmUpdateNote
    note.style.cssText = 'color:#86efac;font-size:12px;font-weight:400'
    v.appendChild(note)
  }
  el.appendChild(k)
  el.appendChild(v)
  container.appendChild(el)
}

function dmCertbotStat(container, d) {
  const el = document.createElement('div')
  el.className = 'dm-stat'
  const k = document.createElement('div')
  k.className = 'k'
  k.textContent = 'certbot'
  const v = document.createElement('div')
  v.className = 'v ' + (d.certbotInstalled ? 'ok' : 'warn')
  if (d.certbotInstalled) {
    v.textContent = '已安装'
  } else {
    v.textContent = '未安装'
    const btn = document.createElement('span')
    btn.textContent = '（点击安装）'
    btn.title = '自动安装 certbot 及 nginx 插件'
    btn.style.cssText = 'cursor:pointer;color:#60a5fa;font-size:12px;font-weight:400'
    btn.addEventListener('click', () => installCertbot(btn))
    v.appendChild(btn)
  }
  el.appendChild(k)
  el.appendChild(v)
  container.appendChild(el)
}

function dmModeText(mode) {
  return { letsencrypt: 'Let’s Encrypt（自动）', custom: '自定义证书', none: '未启用' }[mode] || mode || '—'
}

function dmDate(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return iso
  return d.toLocaleString('zh-CN', { hour12: false })
}

async function loadDomainStatus() {
  const box = document.getElementById('dm-status')
  try {
    const r = await api('/api/admin/domain/status')
    const d = r.data || {}
    dmCurrentDomains = (d.domains && d.domains.length) ? d.domains : (d.domain ? [d.domain] : [])

    box.innerHTML = ''
    dmDomainStat(box, d)
    dmStat(box, '系统地址（BASE_URL）', d.baseUrl)
    dmStat(box, 'HTTPS', d.ssl ? '已启用' : '未启用', d.ssl ? 'ok' : 'warn')
    dmStat(box, '证书方式', dmModeText(d.certMode))
    if (d.certExpiry) {
      const days = d.certExpiry.daysLeft
      dmStat(box, '证书到期', days + ' 天（' + dmDate(d.certExpiry.notAfter) + '）', days < 15 ? 'bad' : 'ok')
    } else {
      dmStat(box, '证书到期', '无证书', 'warn')
    }
    dmStat(box, 'nginx 配置', d.nginxConf + (d.confExists ? '（已配置）' : '（不存在）'), d.confExists ? 'ok' : 'bad')
    dmCertbotStat(box, d)
    dmStat(box, '自动续期', d.renew && (d.renew.timer === 'enabled' || d.renew.cron) ? '已配置' : '未配置', d.renew && (d.renew.timer === 'enabled' || d.renew.cron) ? 'ok' : 'warn')

    document.getElementById('dm-domain').value = dmCurrentDomains.join(', ')
    document.getElementById('dm-https').checked = !!d.ssl
    document.getElementById('dm-mode').value = d.ssl && d.certMode !== 'none' ? d.certMode : 'letsencrypt'

    document.getElementById('dm-save').disabled = !d.nginxInstalled
    document.getElementById('dm-cert-apply').disabled = !d.nginxInstalled
    document.getElementById('dm-upload').disabled = !d.nginxInstalled
    document.getElementById('dm-renew').disabled = !d.certbotInstalled || d.certMode !== 'letsencrypt'

    const hint = document.getElementById('dm-status-hint')
    let text = '本面板用于管理站点访问域名、HTTPS 证书与续期。域名修改会同步 nginx 配置和系统 BASE_URL；证书支持 Let’s Encrypt 自动申请或上传自有证书，操作前自动备份，nginx 校验通过后才生效。系统地址（BASE_URL）用于 APP、分享链接等对外访问地址，显示已保存的值，不随当前访问地址变化。'
    if (!d.nginxInstalled) text += ' 当前未检测到 nginx，域名修改不可用。'
    else if (!d.certbotInstalled) text += ' certbot 未安装，可点击状态区的「未安装（点击安装）」自动安装，或直接使用自定义证书。'
    hint.textContent = text
  } catch (e) {
    box.innerHTML = ''
    dmStat(box, '加载失败', e.message || '未知错误', 'bad')
    toast('读取域名状态失败：' + (e.message || ''), 'error')
  }
}

async function installCertbot(btn) {
  if (!confirm('确定要自动安装 certbot 及 nginx 插件吗？这需要服务器能访问软件源，并可能需要几分钟。')) return
  const old = btn.textContent
  btn.textContent = '安装中…'
  try {
    const r = await api('/api/admin/domain/certbot/install', { method: 'POST', body: '{}' })
    toast(r.message || 'certbot 已安装', 'success')
    await loadDomainStatus()
  } catch (e) {
    toast(e.message || '安装失败', 'error')
    btn.textContent = old
  }
}

async function saveDomain() {
  const btn = document.getElementById('dm-save')
  btn.disabled = true
  try {
    const domain = document.getElementById('dm-domain').value.trim()
    if (!domain) throw new Error('请填写域名或 IP')
    const r = await api('/api/admin/domain/change', { method: 'POST', body: JSON.stringify({ domain, domainOnly: true }) })
    dmUpdateNote = '刚刚已更新'
    toast(r.message || '域名已更新', 'success')
    await loadDomainStatus()
  } catch (e) {
    toast(e.message || '保存失败', 'error')
  } finally {
    btn.disabled = false
  }
}

async function saveCertSettings() {
  const btn = document.getElementById('dm-cert-apply')
  btn.disabled = true
  try {
    if (!dmCurrentDomains.length) throw new Error('请先在访问域名处设置域名')
    const body = {
      domain: dmCurrentDomains.join(', '),
      email: document.getElementById('dm-email').value.trim(),
      https: document.getElementById('dm-https').checked,
      certMode: document.getElementById('dm-mode').value
    }
    const r = await api('/api/admin/domain/change', { method: 'POST', body: JSON.stringify(body) })
    toast(r.message || '证书设置已更新', 'success')
    await loadDomainStatus()
  } catch (e) {
    toast(e.message || '保存失败', 'error')
  } finally {
    btn.disabled = false
  }
}

async function uploadDomainCert() {
  const btn = document.getElementById('dm-upload')
  btn.disabled = true
  try {
    const certEl = document.getElementById('dm-cert')
    const keyEl = document.getElementById('dm-key')
    if (!certEl.files[0] || !keyEl.files[0]) throw new Error('请同时选择证书和私钥文件')
    const fd = new FormData()
    fd.append('cert', certEl.files[0])
    fd.append('key', keyEl.files[0])
    const r = await api('/api/admin/domain/cert/upload', { method: 'POST', body: fd, noJson: true })
    toast(r.message || '证书已上传', 'success')
    certEl.value = ''
    keyEl.value = ''
    await loadDomainStatus()
  } catch (e) {
    toast(e.message || '上传失败', 'error')
  } finally {
    btn.disabled = false
  }
}

async function renewDomainCert() {
  const btn = document.getElementById('dm-renew')
  btn.disabled = true
  try {
    const force = document.getElementById('dm-force').checked
    const r = await api('/api/admin/domain/renew', { method: 'POST', body: JSON.stringify({ force }) })
    toast(r.message || '续期完成', 'success')
    await loadDomainStatus()
  } catch (e) {
    toast(e.message || '续期失败', 'error')
  } finally {
    btn.disabled = false
  }
}

function dmPanelHtml() {
  return `
    <h3>域名与 HTTPS 证书 <span class="badge">Linux/nginx + certbot</span></h3>
    <div class="panel-sub">在这里集中管理站点访问域名、HTTPS 证书和自动续期。域名修改会同步到 nginx 与系统 BASE_URL；证书可选 Let’s Encrypt 自动申请或上传自有证书。所有配置在保存前自动备份并校验，失败自动回滚。</div>
    <div class="dm-grid" id="dm-status">
      <div class="dm-stat"><div class="k">访问域名</div><div class="v">加载中…</div></div>
    </div>
    <div class="dm-hint" id="dm-status-hint"></div>

    <div class="dm-box">
      <h3>修改域名</h3>
      <div class="dm-row">
        <div class="form-row"><label>域名或 IP（多个用逗号分隔）</label><input type="text" id="dm-domain" placeholder="example.com, www.example.com"></div>
      </div>
      <div class="dm-actions"><button class="btn primary" id="dm-save">保存域名</button></div>
      <div class="dm-hint">第一个域名作为主域名写入 BASE_URL，其余域名写入 nginx 的 server_name。只改域名时不会重新申请证书。</div>
    </div>

    <div class="dm-box">
      <h3>申请 / 切换证书</h3>
      <div class="dm-row">
        <div class="form-row"><label>证书方式</label><select id="dm-mode">
          <option value="letsencrypt">Let’s Encrypt（certbot 自动申请）</option>
          <option value="custom">自定义证书（使用下方上传的证书）</option>
          <option value="none">不启用 HTTPS</option>
        </select></div>
        <div class="form-row"><label>通知邮箱（Let’s Encrypt 用，留空自动生成）</label><input type="email" id="dm-email" placeholder="admin@example.com"></div>
      </div>
      <div class="dm-actions">
        <label class="dm-inline"><input type="checkbox" id="dm-https" style="width:auto"> 启用 HTTPS</label>
        <button class="btn primary" id="dm-cert-apply">应用证书设置</button>
      </div>
      <div class="dm-hint">选择 Let’s Encrypt 时会为上面所有域名申请证书；选择自定义证书前请先上传证书和私钥。</div>
    </div>

    <div class="dm-box">
      <h3>上传自定义证书</h3>
      <div class="dm-row">
        <div class="form-row"><label>证书文件（fullchain.pem）</label><input type="file" id="dm-cert" class="dm-file" accept=".pem,.crt,.cer"></div>
        <div class="form-row"><label>私钥文件（privkey.pem）</label><input type="file" id="dm-key" class="dm-file" accept=".pem,.key"></div>
      </div>
      <div class="dm-actions"><button class="btn primary" id="dm-upload">上传并启用</button></div>
      <div class="dm-hint">写入 <code>/etc/ssl/qmlpars/</code>，私钥权限 600。上传前会校验证书与私钥是否匹配。</div>
    </div>

    <div class="dm-box">
      <h3>证书续期</h3>
      <div class="dm-actions">
        <button class="btn" id="dm-renew">立即续期（Let’s Encrypt）</button>
        <label class="dm-inline"><input type="checkbox" id="dm-force" style="width:auto"> 强制续期（谨慎，可能触发速率限制）</label>
      </div>
      <div class="dm-hint">常规续期仅在证书临近到期时真正更新；自定义证书请直接上传新证书。</div>
    </div>`
}

function initDomain() {
  if (!document.getElementById('dm-status')) {
    const panel = document.getElementById('domain-panel')
    if (!panel) return
    panel.innerHTML = dmPanelHtml()
  }
  document.getElementById('dm-save').addEventListener('click', saveDomain)
  document.getElementById('dm-cert-apply').addEventListener('click', saveCertSettings)
  document.getElementById('dm-upload').addEventListener('click', uploadDomainCert)
  document.getElementById('dm-renew').addEventListener('click', renewDomainCert)
  loadDomainStatus()
}
