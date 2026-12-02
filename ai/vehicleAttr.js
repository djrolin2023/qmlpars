// 车辆属性识别：通过 OpenAI 兼容视觉模型识别车身颜色 / 车型 / 能源类型。
// 复用管理助手的大模型配置，独立开关；失败时返回 null，不影响车牌识别主结果。
const fs = require('fs')
const path = require('path')
const { callLlm, hasCredentials, parseJsonLoose } = require('./llm')

function clean(v) {
  if (v == null) return ''
  const s = String(v).trim()
  if (!s || s === '未知' || s === 'null') return ''
  return s.slice(0, 30)
}

async function recognizeAttributes(filePath, config) {
  try {
    if (!config || !config.AI_ATTR_ENABLED || !hasCredentials(config)) return null
    if (!filePath || !fs.existsSync(filePath)) return null

    let imageBase64 = null
    try {
      imageBase64 = await require('../image').compressForOcr(filePath, 1280, 80)
    } catch (_) {}
    if (!imageBase64) imageBase64 = fs.readFileSync(filePath).toString('base64')
    const ext = path.extname(filePath).toLowerCase()
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg'

    const text = await callLlm([{
      role: 'user',
      content: [
        {
          type: 'text',
          text: '识别图中车辆属性，仅返回 JSON，不要解释：{"bodyColor":"车身颜色：白/黑/灰/银/蓝/红/黄/绿/其他","vehicleType":"车型：轿车/SUV/MPV/面包车/货车/客车/其他","energyType":"能源：燃油/新能源/未知"}。看不清的字段填"未知"。'
        },
        { type: 'image_url', image_url: { url: `data:${mime};base64,${imageBase64}` } }
      ]
    }], config, { jsonMode: false, temperature: 0 })

    const obj = parseJsonLoose(text)
    if (!obj) return null
    const attrs = {
      bodyColor: clean(obj.bodyColor),
      vehicleType: clean(obj.vehicleType),
      energyType: clean(obj.energyType)
    }
    return attrs.bodyColor || attrs.vehicleType || attrs.energyType ? attrs : null
  } catch (e) {
    console.error('[ai] 车辆属性识别失败:', e.message)
    return null
  }
}

module.exports = { recognizeAttributes }
