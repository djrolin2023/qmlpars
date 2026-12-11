// 识别增强（轻量版）：不引入模型，仅用 sharp 做裁剪 / 自动对比度 / 锐化。
// 目的：提升监控抓拍等场景的车牌可读性；失败时回退到原有 compressForOcr。
const sharp = require('sharp')

function parseCrop(str) {
  if (!str) return null
  const parts = String(str).split(',').map(s => Number(String(s).trim()))
  if (parts.length !== 4 || parts.some(v => !Number.isFinite(v))) return null
  const [left, top, width, height] = parts
  if (left < 0 || top < 0 || width <= 0 || height <= 0) return null
  if (left + width > 100.01 || top + height > 100.01) return null
  return { left, top, width, height }
}

async function preprocessForOcr(filePath, config, maxEdge = 1600, quality = 82) {
  try {
    // sharp 的 metadata() 不会应用 EXIF 旋转，方向 5-8 时需交换宽高，
    // 与下面 rotate() 自动矫正后的画面保持一致，否则竖拍图的裁剪区域会错位
    const meta = await sharp(filePath).metadata()
    let w = meta.width || 0
    let h = meta.height || 0
    if (meta.orientation >= 5 && meta.orientation <= 8) { const t = w; w = h; h = t }
    let pipeline = sharp(filePath).rotate()

    const crop = parseCrop(config && config.AI_PREPROCESS_CROP)
    if (crop && w > 0 && h > 0) {
      const left = Math.max(0, Math.min(w - 1, Math.round(crop.left / 100 * w)))
      const top = Math.max(0, Math.min(h - 1, Math.round(crop.top / 100 * h)))
      const width = Math.max(1, Math.min(w - left, Math.round(crop.width / 100 * w)))
      const height = Math.max(1, Math.min(h - top, Math.round(crop.height / 100 * h)))
      pipeline = pipeline.extract({ left, top, width, height })
    }

    if (!config || config.AI_PREPROCESS_AUTOCONTRAST !== false) pipeline = pipeline.normalise()
    if (!config || config.AI_PREPROCESS_SHARPEN !== false) pipeline = pipeline.sharpen()

    const long = Math.max(w, h)
    if (long > maxEdge) {
      pipeline = pipeline.resize({ width: maxEdge, height: maxEdge, fit: 'inside', withoutEnlargement: true })
    }
    const buf = await pipeline.jpeg({ quality }).toBuffer()
    return buf.toString('base64')
  } catch (e) {
    console.error('[ai] 图像预处理失败，回退原图压缩:', e.message)
    try {
      return await require('../image').compressForOcr(filePath, maxEdge, quality)
    } catch (_) {
      return null
    }
  }
}

module.exports = { preprocessForOcr, parseCrop }
