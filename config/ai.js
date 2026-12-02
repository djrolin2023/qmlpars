// AI 功能配置（可插拔，默认全部关闭）
// 沿用项目现有机制：优先从数据库 settings 表读取（即时生效），无记录时回退 .env / 默认值。
// 所有开关均为字符串 '1' 表示开启，避免布尔值在 settings 表中出现 'true'/'false' 不一致。
const on = (v) => String(v === undefined || v === null ? '' : v) === '1'

module.exports = function (dbGet) {
  const g = (key, fallback) => dbGet(key, process.env[key] !== undefined ? process.env[key] : fallback)

  return {
    // ---------- 图像质检 ----------
    get AI_QUALITY_ENABLED() { return on(g('AI_QUALITY_ENABLED', '0')) },
    // 梯度方差下限：低于该值判定为模糊（越大越严格）
    get AI_QUALITY_MIN_SHARPNESS() { const n = Number(g('AI_QUALITY_MIN_SHARPNESS', '40')); return Number.isFinite(n) ? n : 40 },
    // 高亮像素占比上限：超过该值判定为反光/过曝（0~1）
    get AI_QUALITY_MAX_OVEREXPOSE() { const n = Number(g('AI_QUALITY_MAX_OVEREXPOSE', '0.35')); return Number.isFinite(n) ? n : 0.35 },
    // 平均亮度下限：低于该值判定为过暗（0~1）
    get AI_QUALITY_MIN_BRIGHTNESS() { const n = Number(g('AI_QUALITY_MIN_BRIGHTNESS', '0.05')); return Number.isFinite(n) ? n : 0.05 },

    // ---------- 识别增强（轻量预处理，无需模型） ----------
    get AI_PREPROCESS_ENABLED() { return on(g('AI_PREPROCESS_ENABLED', '0')) },
    get AI_PREPROCESS_AUTOCONTRAST() { return on(g('AI_PREPROCESS_AUTOCONTRAST', '1')) },
    get AI_PREPROCESS_SHARPEN() { return on(g('AI_PREPROCESS_SHARPEN', '1')) },
    // 可选裁剪区域："left,top,width,height"（均为百分比 0~100），留空表示不裁剪
    // 例："0,45,100,55" 表示只保留画面下方 55%（适合监控画面车牌在底部）
    get AI_PREPROCESS_CROP() { return String(g('AI_PREPROCESS_CROP', '') || '').trim() },

    // ---------- 大模型（管理助手 + 车辆属性识别共用） ----------
    get AI_LLM_ENABLED() { return on(g('AI_LLM_ENABLED', '0')) },
    get AI_LLM_API_URL() { return String(g('AI_LLM_API_URL', '') || '').trim() },
    get AI_LLM_API_KEY() { return String(g('AI_LLM_API_KEY', '') || '').trim() },
    get AI_LLM_MODEL() { return String(g('AI_LLM_MODEL', 'deepseek-chat') || '').trim() },
    get AI_LLM_TIMEOUT() { const n = Number(g('AI_LLM_TIMEOUT', '20000')); return Number.isFinite(n) && n > 0 ? n : 20000 },

    // ---------- 车辆属性识别（复用上面 LLM 凭证，独立开关） ----------
    get AI_ATTR_ENABLED() { return on(g('AI_ATTR_ENABLED', '0')) }
  }
}
