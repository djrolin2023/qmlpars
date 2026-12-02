// AI 助手页面逻辑：调用 /api/ai/assistant（受控查询，不直接暴露数据库）
// 对话记录保存在 localStorage，刷新页面后自动恢复。
const AI_CHAT_KEY = 'qmlpars_ai_chat'
const AI_CHAT_MAX = 200 // 最多保存条数，避免 localStorage 超限

// ===== 时段问候 =====
function timeSection(h) {
  if (h >= 0 && h < 6) return { name: '凌晨', greet: '夜深了，早点休息，别熬坏身体。' }
  if (h >= 6 && h < 9) return { name: '早上', greet: '新的一天开始了，愿你今天元气满满、诸事顺利。' }
  if (h >= 9 && h < 12) return { name: '上午', greet: '上午好，精神饱满地投入工作吧。' }
  if (h >= 12 && h < 14) return { name: '中午', greet: '中午好，记得按时吃饭、稍作休息。' }
  if (h >= 14 && h < 18) return { name: '下午', greet: '下午好，保持好状态，今天也要加油。' }
  if (h >= 18 && h < 20) return { name: '傍晚', greet: '傍晚好，辛苦一天了，注意劳逸结合。' }
  return { name: '晚上', greet: '晚上好，忙完记得早点休息。' }
}

// ===== 法定节假日（2025-2035，公历日期；农历节日按每年对应公历预置） =====
// 格式：'MM-DD': '节日名'；跨天的按每天一条
const HOLIDAYS = {
  '01-01': '元旦',
  // 春节（2025-2035 初一公历，含除夕与初一、初二）
  '2025-01-28': '除夕', '2025-01-29': '春节', '2025-01-30': '春节',
  '2026-02-16': '除夕', '2026-02-17': '春节', '2026-02-18': '春节',
  '2027-02-05': '除夕', '2027-02-06': '春节', '2027-02-07': '春节',
  '2028-01-25': '除夕', '2028-01-26': '春节', '2028-01-27': '春节',
  '2029-02-12': '除夕', '2029-02-13': '春节', '2029-02-14': '春节',
  '2030-02-01': '除夕', '2030-02-02': '春节', '2030-02-03': '春节',
  '2031-01-22': '除夕', '2031-01-23': '春节', '2031-01-24': '春节',
  '2032-02-10': '除夕', '2032-02-11': '春节', '2032-02-12': '春节',
  '2033-01-30': '除夕', '2033-01-31': '春节', '2033-02-01': '春节',
  '2034-02-18': '除夕', '2034-02-19': '春节', '2034-02-20': '春节',
  '2035-02-07': '除夕', '2035-02-08': '春节', '2035-02-09': '春节',
  // 清明（公历 4/4 或 4/5）
  '04-04': '清明节', '04-05': '清明节',
  '05-01': '劳动节', '05-02': '劳动节', '05-03': '劳动节',
  // 端午（农历五月初五）
  '2025-05-31': '端午节', '2026-06-19': '端午节', '2027-06-09': '端午节',
  '2028-05-28': '端午节', '2029-06-16': '端午节', '2030-06-05': '端午节',
  '2031-05-24': '端午节', '2032-06-12': '端午节', '2033-06-01': '端午节',
  '2034-05-21': '端午节', '2035-06-09': '端午节',
  // 中秋（农历八月十五）
  '2025-10-06': '中秋节', '2026-09-25': '中秋节', '2027-09-15': '中秋节',
  '2028-10-03': '中秋节', '2029-09-22': '中秋节', '2030-09-12': '中秋节',
  '2031-10-01': '中秋节', '2032-09-19': '中秋节', '2033-09-08': '中秋节',
  '2034-09-27': '中秋节', '2035-09-16': '中秋节',
  '10-01': '国庆节', '10-02': '国庆节', '10-03': '国庆节'
}
function holidayToday(d) {
  const y = d.getFullYear()
  const md = String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  return HOLIDAYS[y + '-' + md] || HOLIDAYS[md] || ''
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']
function formatNow(d) {
  const p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}年${p(d.getMonth() + 1)}月${p(d.getDate())}日 ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())} 星期${WEEKDAYS[d.getDay()]}`
}

function initAiAssistant() {
  const box = document.getElementById('messages')
  const input = document.getElementById('q')
  const send = document.getElementById('send')
  const status = document.getElementById('status')
  const clearBtn = document.getElementById('chat-clear')
  if (!box || !input || !send) return

  const WELCOME_TIP = '我是管理助手。上方快捷按钮直接查本地数据库无需配置；自由问答需先在系统设置 → AI 设置中开启并配置大模型。'
  const AVATAR_SVG = {
    ai: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V5m0-2v.01"/><circle cx="9" cy="14" r="1"/><circle cx="15" cy="14" r="1"/><path d="M9 17h6"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-6 8-6s8 2 8 6"/></svg>'
  }

  // 创建人性化欢迎语（含姓名/时段/问候语/实时时钟/节假日）
  let welcomeTimer = null
  function addWelcome() {
    const row = document.createElement('div')
    row.className = 'msg-row sys welcome-row'
    const av = document.createElement('div')
    av.className = 'msg-avatar ai'
    av.innerHTML = AVATAR_SVG.ai
    const d = document.createElement('div')
    d.className = 'msg sys welcome'
    d.innerHTML =
      '<div class="w-greet"><span id="w-name">你好</span>，<span id="w-section"></span>好！<span id="w-word"></span></div>' +
      '<div class="w-time" id="w-time"></div>' +
      '<div class="w-holiday" id="w-holiday" style="display:none"></div>' +
      '<div class="w-tip">' + WELCOME_TIP + '</div>'
    row.appendChild(av)
    row.appendChild(d)
    box.insertBefore(row, box.firstChild)

    function refresh() {
      const now = new Date()
      const sec = timeSection(now.getHours())
      const sn = document.getElementById('w-section')
      const sw = document.getElementById('w-word')
      const st = document.getElementById('w-time')
      const sh = document.getElementById('w-holiday')
      if (!sn || !sw || !st || !sh) return
      sn.textContent = sec.name
      sw.textContent = sec.greet
      st.textContent = '现在是 ' + formatNow(now)
      const holiday = holidayToday(now)
      if (holiday) {
        sh.style.display = ''
        sh.textContent = '今天是 ' + holiday + '，祝你节日快乐！'
      } else {
        sh.style.display = 'none'
      }
    }
    refresh()
    if (welcomeTimer) clearInterval(welcomeTimer)
    welcomeTimer = setInterval(refresh, 1000)

    // 异步获取用户真实姓名（users.name），失败回退"你好"
    api('/api/admin/me').then(j => {
      const el = document.getElementById('w-name')
      if (el && j && j.data && j.data.name) el.textContent = j.data.name
    }).catch(() => {})
    return d
  }

  // ---------- 对话记录持久化 ----------
  function loadHistory() {
    try {
      const raw = localStorage.getItem(AI_CHAT_KEY)
      if (!raw) return null
      const arr = JSON.parse(raw)
      return Array.isArray(arr) && arr.length ? arr : null
    } catch (_) { return null }
  }
  function saveHistory() {
    try {
      // 只保存 user / ai 消息，跳过系统欢迎语；保留最后 N 条
      const msgs = Array.from(box.querySelectorAll('.msg'))
        .filter(d => d.classList.contains('user') || d.classList.contains('ai'))
        .map(d => {
          // 排除「本地查询」标签文字，只保存正文
          let text = d.textContent
          if (d.classList.contains('local') && text.endsWith('本地查询')) text = text.slice(0, -4)
          return {
            role: d.classList.contains('user') ? 'user' : 'ai',
            text,
            local: d.classList.contains('local') ? 1 : 0,
            error: d.classList.contains('error') ? 1 : 0
          }
        })
        .slice(-AI_CHAT_MAX)
      localStorage.setItem(AI_CHAT_KEY, JSON.stringify(msgs))
    } catch (_) { /* localStorage 不可用时静默 */ }
  }
  function restoreHistory() {
    addWelcome()
    const arr = loadHistory()
    if (!arr) return
    arr.forEach(m => {
      const d = addMsg(m.role, m.text)
      if (m.local) {
        d.classList.add('local')
        const tag = document.createElement('span')
        tag.className = 'msg-local-tag'
        tag.textContent = '本地查询'
        d.appendChild(tag)
      }
      if (m.error) d.classList.add('error')
    })
    addMsg('sys', '— 以上为上次对话记录 —')
    box.scrollTop = 0
  }

  function addMsg(role, text) {
    // 系统提示（非欢迎语）不加头像，直接整行展示
    if (role === 'sys') {
      const row = document.createElement('div')
      row.className = 'msg-row sys'
      const d = document.createElement('div')
      d.className = 'msg sys'
      d.textContent = text
      row.appendChild(d)
      box.appendChild(row)
      box.scrollTop = box.scrollHeight
      return d
    }
    const row = document.createElement('div')
    row.className = 'msg-row ' + role
    const av = document.createElement('div')
    av.className = 'msg-avatar ' + role
    av.innerHTML = AVATAR_SVG[role] || ''
    const d = document.createElement('div')
    d.className = 'msg ' + role
    d.textContent = text
    row.appendChild(av)
    row.appendChild(d)
    box.appendChild(row)
    box.scrollTop = box.scrollHeight
    return d
  }

  let busy = false
  async function ask(q, kind) {
    const question = String(q || '').trim()
    if ((!question && !kind) || busy) return
    busy = true
    send.disabled = true
    addMsg('user', question || (kind === 'today' ? '今日识别量' : kind === 'stats' ? '车辆统计' : '过期车辆'))
    input.value = ''
    const pending = addMsg('ai', '正在查询…')
    pending.classList.add('pending')
    try {
      const r = await api('/api/ai/assistant', {
        method: 'POST',
        body: JSON.stringify(kind ? { kind } : { question })
      })
      if (!r.success) throw new Error(r.message || '请求失败')
      pending.textContent = (r.data && r.data.answer) || '（未返回回答）'
      if (r.data && r.data.local) {
        pending.classList.add('local')
        const tag = document.createElement('span')
        tag.className = 'msg-local-tag'
        tag.textContent = '本地查询'
        pending.appendChild(tag)
      }
    } catch (e) {
      let msg = e.message || '请求失败'
      // 服务商返回模型/权限错误时，给出可操作的排查建议
      if (/model|permission|unauthorized|invalid.*key|余额|quota/i.test(msg)) {
        msg += '\n\n排查建议：到「系统设置 → AI 设置」检查接口地址、模型名和 API Key；确认账号已开通对应模型且有可用额度。也可点「如何申请？」查看教程。'
      }
      pending.textContent = '查询失败：' + msg
      pending.classList.add('error')
    } finally {
      pending.classList.remove('pending')
      busy = false
      send.disabled = false
      input.focus()
      saveHistory()
    }
  }

  send.addEventListener('click', () => ask(input.value))
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); ask(input.value) }
  })
  document.querySelectorAll('#quick button').forEach(b => {
    b.addEventListener('click', () => ask('', b.getAttribute('data-kind')))
  })

  // 清空对话
  if (clearBtn) clearBtn.addEventListener('click', () => {
    try { localStorage.removeItem(AI_CHAT_KEY) } catch (_) {}
    if (welcomeTimer) { clearInterval(welcomeTimer); welcomeTimer = null }
    box.innerHTML = ''
    addWelcome()
  })

  // 恢复历史对话
  restoreHistory()

  // 拖拽调整输入框高度（上下拖动改变 composer 的 min-height）
  const resizer = document.getElementById('chat-resizer')
  const composer = document.getElementById('composer')
  if (resizer && composer) {
    let dragging = false
    let startY = 0
    let startH = 0
    resizer.addEventListener('mousedown', e => {
      dragging = true
      startY = e.clientY
      startH = composer.getBoundingClientRect().height
      document.body.style.userSelect = 'none'
      e.preventDefault()
    })
    window.addEventListener('mousemove', e => {
      if (!dragging) return
      const delta = startY - e.clientY
      const h = Math.max(56, Math.min(window.innerHeight * 0.5, startH + delta))
      composer.style.minHeight = h + 'px'
    })
    window.addEventListener('mouseup', () => {
      if (!dragging) return
      dragging = false
      document.body.style.userSelect = ''
    })
  }

  // 配置状态提示（密钥为脱敏值，非空即视为已配置）
  api('/api/admin/settings').then(j => {
    const get = k => (j.data || []).find(f => f.key === k)
    const enabled = get('AI_LLM_ENABLED')
    const url = get('AI_LLM_API_URL')
    const key = get('AI_LLM_API_KEY')
    const ok = enabled && enabled.value === '1' && url && url.value && key && key.value
    status.textContent = ok ? '大模型已启用' : '本地查询可用 · 大模型未配置'
    status.className = 'chat-status ' + (ok ? 'on' : 'off')
  }).catch(() => { status.textContent = '状态未知' })
}
