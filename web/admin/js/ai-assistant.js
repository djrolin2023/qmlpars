// AI 助手页面逻辑：调用 /api/ai/assistant（受控查询，不直接暴露数据库）
// 对话记录保存在 localStorage，刷新页面后自动恢复。
const AI_CHAT_KEY = 'qmlpars_ai_chat'
const AI_CHAT_MAX = 200 // 最多保存条数，避免 localStorage 超限

function initAiAssistant() {
  const box = document.getElementById('messages')
  const input = document.getElementById('q')
  const send = document.getElementById('send')
  const status = document.getElementById('status')
  const clearBtn = document.getElementById('chat-clear')
  if (!box || !input || !send) return

  const WELCOME = '你好，我是管理助手。上方快捷按钮直接查本地数据库，无需配置即可使用；自由问答（如「查询车牌 粤A12345」）需先在系统设置 → AI 设置中开启并配置大模型。'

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
        .map(d => ({
          role: d.classList.contains('user') ? 'user' : 'ai',
          text: d.textContent,
          local: d.classList.contains('local') ? 1 : 0,
          error: d.classList.contains('error') ? 1 : 0
        }))
        .slice(-AI_CHAT_MAX)
      localStorage.setItem(AI_CHAT_KEY, JSON.stringify(msgs))
    } catch (_) { /* localStorage 不可用时静默 */ }
  }
  function restoreHistory() {
    const arr = loadHistory()
    if (!arr) {
      addMsg('sys', WELCOME)
      return
    }
    arr.forEach(m => {
      const d = addMsg(m.role, m.text)
      if (m.local) d.classList.add('local')
      if (m.error) d.classList.add('error')
    })
    addMsg('sys', '— 以上为上次对话记录 —')
  }

  function addMsg(role, text) {
    const d = document.createElement('div')
    d.className = 'msg ' + role
    d.textContent = text
    box.appendChild(d)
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
      if (r.data && r.data.local) pending.classList.add('local')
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
    box.innerHTML = ''
    addMsg('sys', WELCOME)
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
