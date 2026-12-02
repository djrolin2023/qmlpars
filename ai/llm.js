// 大模型通道：OpenAI 兼容 chat/completions，供管理助手与车辆属性识别共用。
// 管理助手采用「意图解析 → 后端受控查询 → 模型生成回答」两步，绝不把数据库直接暴露给模型。
const axios = require('axios')
const { normalizePlate } = require('../plate')
const { isVehicleValid } = require('../routes/common')

// 仅校验凭证，不含功能总开关；各功能自行判断自己的 ENABLED。
function hasCredentials(config) {
  return !!(config && config.AI_LLM_API_URL && config.AI_LLM_API_KEY)
}
function isConfigured(config) {
  return !!(config && config.AI_LLM_ENABLED && hasCredentials(config))
}

function parseJsonLoose(text) {
  let s = String(text == null ? '' : text).trim()
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence) s = fence[1].trim()
  const a = s.indexOf('{')
  const b = s.lastIndexOf('}')
  if (a >= 0 && b > a) s = s.slice(a, b + 1)
  try { return JSON.parse(s) } catch (_) { return null }
}

async function callLlm(messages, config, options = {}) {
  if (!hasCredentials(config)) throw new Error('大模型未配置')
  const payload = {
    model: config.AI_LLM_MODEL || 'deepseek-chat',
    messages,
    temperature: options.temperature === undefined ? 0.2 : options.temperature,
    stream: false
  }
  if (options.jsonMode) payload.response_format = { type: 'json_object' }
  let res
  try {
    res = await axios.post(config.AI_LLM_API_URL, payload, {
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + config.AI_LLM_API_KEY
      },
      timeout: config.AI_LLM_TIMEOUT || 20000
    })
  } catch (e) {
    // 提取服务商返回的具体错误（如模型不存在、余额不足、无效 Key），
    // 避免只显示 "Request failed with status code 404" 让人无法排查
    const data = e.response && e.response.data
    let detail = ''
    if (typeof data === 'string') detail = data.slice(0, 300)
    else if (data) {
      const err = data.error || data
      detail = (typeof err === 'string' ? err : (err.message || JSON.stringify(err))) || ''
    }
    const hint = e.code === 'ECONNABORTED' ? '请求超时' : (detail ? String(detail).slice(0, 300) : e.message)
    throw new Error('大模型请求失败（' + hint + '）')
  }
  const choice = res.data && res.data.choices && res.data.choices[0]
  let text = choice && choice.message && choice.message.content
  if (Array.isArray(text)) text = text.map(p => (typeof p === 'string' ? p : (p.text || ''))).join('')
  if (!text) throw new Error('大模型返回内容为空')
  return String(text)
}

// 根据意图从数据库采集有限字段，避免敏感信息（手机号、密码哈希等）外发
function collectContext(db, intent) {
  const i = intent && typeof intent === 'object' ? intent : {}
  const out = {}
  try {
    if (i.intent === 'stats') {
      out.登记车辆总数 = db.prepare('SELECT COUNT(*) c FROM vehicles').get().c
      out.今日识别次数 = db.prepare("SELECT COUNT(*) c FROM recognition_logs WHERE createdAt >= datetime('now','localtime','start of day')").get().c
      out.累计识别次数 = db.prepare('SELECT COUNT(*) c FROM recognition_logs').get().c
      out.黑名单车辆数 = db.prepare("SELECT COUNT(*) c FROM vehicle_lists WHERE type='black'").get().c
      const rows = db.prepare('SELECT validUntil FROM vehicles').all()
      out.长期车辆数 = rows.filter(v => isVehicleValid(v) === null).length
      out.临时车辆数 = rows.filter(v => isVehicleValid(v) === true).length
      out.过期车辆数 = rows.filter(v => isVehicleValid(v) === false).length
    } else if (i.intent === 'search') {
      const plate = normalizePlate(i.plate || i.plateNo || '')
      if (plate) {
        const v = db.prepare('SELECT plateNo,owner,department,validUntil,remark FROM vehicles WHERE plateNo=? OR plateKey=? LIMIT 1').get(plate, plate)
        out.查询车牌 = plate
        out.车辆信息 = v || '未登记'
        out.最近识别 = db.prepare('SELECT plateNo,result,confidence,flag,createdAt FROM recognition_logs WHERE plateNo=? ORDER BY id DESC LIMIT 5').all(plate)
      } else {
        out.提示 = '用户未提供可识别的车牌号'
      }
    } else if (i.intent === 'list') {
      const rows = db.prepare('SELECT plateNo,owner,department,validUntil FROM vehicles ORDER BY id DESC LIMIT 50').all()
      const cat = String(i.category || '').toLowerCase()
      let filtered = rows
      if (cat === 'long') filtered = rows.filter(v => isVehicleValid(v) === null)
      else if (cat === 'temp') filtered = rows.filter(v => isVehicleValid(v) === true)
      else if (cat === 'expired') filtered = rows.filter(v => isVehicleValid(v) === false)
      out.分类 = cat || '全部'
      out.车辆列表 = filtered.slice(0, 10)
      out.符合条件的总数 = filtered.length
    }
  } catch (e) {
    out.查询错误 = e.message
  }
  return out
}

const INTENT_PROMPT = [
  '你是车牌识别管理系统的查询意图解析器。只输出一个 JSON 对象，不要任何解释文字。',
  '可选 intent：stats（统计/数量/日报）、search（查询某辆车）、list（列出车辆）、unknown（其他）。',
  'JSON 格式：{"intent":"stats|search|list|unknown","plate":"车牌号或空字符串","category":"long|temp|expired|空字符串","days":7}',
  'category 含义：long=长期车辆，temp=临时车辆，expired=过期车辆。'
].join('\n')

async function assistantAnswer(question, config, db) {
  const q = String(question == null ? '' : question).trim().slice(0, 1000)
  if (!q) throw new Error('请输入问题')

  let intent = null
  try {
    const raw = await callLlm([
      { role: 'system', content: INTENT_PROMPT },
      { role: 'user', content: q }
    ], config, { jsonMode: true, temperature: 0 })
    intent = parseJsonLoose(raw)
  } catch (_) {
    // 意图解析失败不阻断：退化为无数据上下文的通用回答
  }

  const context = collectContext(db, intent)
  const system = [
    '你是乾明车牌识别系统的管理助手，用简洁中文回答管理员问题。',
    '只能依据下面提供的系统数据回答，不要编造数字；数据中没有的信息请如实说明。',
    '回答控制在 200 字以内，可用短列表。',
    '系统数据：' + JSON.stringify(context)
  ].join('\n')
  const answer = await callLlm([
    { role: 'system', content: system },
    { role: 'user', content: q }
  ], config, { temperature: 0.3 })

  return { answer, intent: intent ? intent.intent : 'unknown', context }
}

// 本地快捷查询：不依赖大模型，用固定模板直接回答预置问题
function localAnswer(kind, db) {
  const fmt = v => escapeMd(String(v == null ? '-' : v))
  const escapeMd = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
  try {
    if (kind === 'today') {
      const total = db.prepare("SELECT COUNT(*) c FROM recognition_logs WHERE createdAt >= datetime('now','localtime','start of day')").get().c
      const internal = db.prepare("SELECT COUNT(*) c FROM recognition_logs WHERE createdAt >= datetime('now','localtime','start of day') AND plateNo IN (SELECT plateNo FROM vehicles)").get().c
      const unique = db.prepare("SELECT COUNT(DISTINCT plateNo) c FROM recognition_logs WHERE createdAt >= datetime('now','localtime','start of day')").get().c
      return { answer: `今日识别次数：**${fmt(total)}** 次\n其中内部车辆：${fmt(internal)} 次\n不同车牌：${fmt(unique)} 个`, intent: 'stats', local: true }
    }
    if (kind === 'stats') {
      const vehicles = db.prepare('SELECT COUNT(*) c FROM vehicles').get().c
      const today = db.prepare("SELECT COUNT(*) c FROM recognition_logs WHERE createdAt >= datetime('now','localtime','start of day')").get().c
      const totalLogs = db.prepare('SELECT COUNT(*) c FROM recognition_logs').get().c
      const black = db.prepare("SELECT COUNT(*) c FROM vehicle_lists WHERE type='black'").get().c
      const rows = db.prepare('SELECT validUntil FROM vehicles').all()
      const long = rows.filter(v => isVehicleValid(v) === null).length
      const temp = rows.filter(v => isVehicleValid(v) === true).length
      const expired = rows.filter(v => isVehicleValid(v) === false).length
      return { answer: `车辆统计：\n- 登记车辆：${fmt(vehicles)} 辆（长期 ${fmt(long)} / 临时 ${fmt(temp)} / 过期 ${fmt(expired)}）\n- 今日识别：${fmt(today)} 次\n- 累计识别：${fmt(totalLogs)} 次\n- 黑名单：${fmt(black)} 辆`, intent: 'stats', local: true }
    }
    if (kind === 'expired') {
      const rows = db.prepare('SELECT plateNo, owner, validUntil FROM vehicles ORDER BY id DESC').all()
      const expired = rows.filter(v => isVehicleValid(v) === false)
      if (!expired.length) return { answer: '当前没有过期车辆。', intent: 'list', local: true }
      const list = expired.slice(0, 15).map(v => `- ${fmt(v.plateNo)}${v.owner ? '（' + fmt(v.owner) + '）' : ''} · 有效期至 ${fmt(v.validUntil)}`).join('\n')
      const more = expired.length > 15 ? `\n\n仅显示前 15 辆，共 ${fmt(expired.length)} 辆。` : ''
      return { answer: `过期车辆共 **${fmt(expired.length)}** 辆：\n${list}${more}`, intent: 'list', local: true }
    }
    return { answer: '未知的快捷查询。', intent: 'unknown', local: true }
  } catch (e) {
    return { answer: '本地查询失败：' + e.message, intent: 'unknown', local: true, error: true }
  }
}

module.exports = { isConfigured, hasCredentials, callLlm, parseJsonLoose, assistantAnswer, localAnswer }
