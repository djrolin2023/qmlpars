// AI 助手页面逻辑：调用 /api/ai/assistant（受控查询，不直接暴露数据库）
function initAiAssistant() {
  const box = document.getElementById('messages')
  const input = document.getElementById('q')
  const send = document.getElementById('send')
  const status = document.getElementById('status')
  if (!box || !input || !send) return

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
    }
  }

  send.addEventListener('click', () => ask(input.value))
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); ask(input.value) }
  })
  document.querySelectorAll('#quick button').forEach(b => {
    b.addEventListener('click', () => ask('', b.getAttribute('data-kind')))
  })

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
