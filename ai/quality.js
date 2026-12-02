// 图像质检：纯 sharp 算法，无需模型。
// 检测三项：模糊（灰度梯度方差）、过暗、反光/过曝（高亮像素占比）。
// 任一异常即建议重拍；算法异常时放行，绝不阻塞识别主流程。
const sharp = require('sharp')

async function checkImageQuality(filePath, config) {
  try {
    const { data, info } = await sharp(filePath)
      .greyscale()
      .resize({ width: 320, withoutEnlargement: true })
      .raw()
      .toBuffer({ resolveWithObject: true })

    const w = info.width
    const h = info.height
    if (!w || !h || w < 3 || h < 3) return { passed: true, reasons: [], metrics: {} }

    let sum = 0
    let sumSq = 0
    let n = 0
    let brightnessSum = 0
    let over = 0
    const total = data.length

    // 梯度能量（近似 Laplacian 方差）：相邻像素差越大，画面越锐利
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x
        const gx = Math.abs(data[i + 1] - data[i - 1])
        const gy = Math.abs(data[i + w] - data[i - w])
        const g = gx + gy
        sum += g
        sumSq += g * g
        n++
      }
    }
    for (let i = 0; i < total; i++) {
      brightnessSum += data[i]
      if (data[i] > 235) over++
    }

    const mean = n ? sum / n : 0
    const sharpness = n ? Math.max(0, sumSq / n - mean * mean) : 0
    const avgBrightness = total ? brightnessSum / total / 255 : 0
    const overexposeRatio = total ? over / total : 0

    const reasons = []
    const minSharp = config ? config.AI_QUALITY_MIN_SHARPNESS : 40
    const minBright = config ? config.AI_QUALITY_MIN_BRIGHTNESS : 0.05
    const maxOver = config ? config.AI_QUALITY_MAX_OVEREXPOSE : 0.35

    if (sharpness < minSharp) {
      reasons.push(`画面模糊（清晰度 ${sharpness.toFixed(1)}，需 ≥ ${minSharp}）`)
    }
    if (avgBrightness < minBright) {
      reasons.push(`画面过暗（平均亮度 ${(avgBrightness * 100).toFixed(0)}%）`)
    }
    if (overexposeRatio > maxOver) {
      reasons.push(`反光/过曝（高亮占比 ${(overexposeRatio * 100).toFixed(0)}%）`)
    }

    return {
      passed: reasons.length === 0,
      reasons,
      metrics: {
        sharpness: Number(sharpness.toFixed(2)),
        brightness: Number(avgBrightness.toFixed(3)),
        overexpose: Number(overexposeRatio.toFixed(3))
      }
    }
  } catch (e) {
    // 质检失败不应阻断识别
    return { passed: true, reasons: [], metrics: {}, error: e.message }
  }
}

module.exports = { checkImageQuality }
