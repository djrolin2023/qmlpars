// 服务配置文件
// 配置优先从数据库 settings 表读取（即时生效，无需重启），
// 数据库中没有时回退到 .env 环境变量（仅用于首次初始化/部署）。
//
// 文件拆分说明：
//   - config/core.js  服务核心配置（端口/上传/管理员等）
//   - config/ocr.js   OCR 各通道配置（百度/腾讯/阿里云/华为云/自定义）
//   - config/ai.js    AI 功能配置（质检/预处理/助手/属性识别，默认关闭）
//   - config.js       入口：合并上面各模块并导出，对调用方完全透明
const db = require('./db')
const buildCore = require('./config/core')
const buildOcr = require('./config/ocr')
const buildAi = require('./config/ai')

// 从数据库 settings 表读取一个配置值
// 注意：数据库中存在该 key 但值为空串('')时，也应回退到 fallback，
// 否则调用方写的默认值（如 TENCENT_REGION 的 'ap-guangzhou'）会失效，
// 导致字段被清空后配置整体失效。
function dbGet(key, fallback) {
  try {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key)
    if (!row) return fallback
    return (row.value === '' || row.value == null) ? fallback : row.value
  } catch (e) {
    return fallback
  }
}

// 写配置到数据库（即时生效）
function dbSet(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, value == null ? '' : String(value))
}

// 首次启动：把 .env 中的配置迁移进数据库（仅当库里没有对应记录时）
function migrateEnvToDb() {
  const envKeys = [
    'BASE_URL', 'ADMIN_USERNAME', 'ADMIN_PASSWORD_HASH', 'ADMIN_PASSWORD',
    'BAIDU_API_KEY', 'BAIDU_SECRET_KEY',
    'TENCENT_SECRET_ID', 'TENCENT_SECRET_KEY', 'TENCENT_REGION',
    'ALIYUN_ACCESS_KEY_ID', 'ALIYUN_ACCESS_KEY_SECRET', 'ALIYUN_REGION',
    'HUAWEI_AK', 'HUAWEI_SK', 'HUAWEI_PROJECT_ID', 'HUAWEI_REGION',
    'CUSTOM_OCR_URL', 'CUSTOM_OCR_METHOD', 'CUSTOM_OCR_HEADERS', 'CUSTOM_OCR_BODY_TEMPLATE',
    'CUSTOM_OCR_PLATE_FIELD', 'CUSTOM_OCR_CONFIDENCE_FIELD', 'CUSTOM_OCR_COLOR_FIELD',
    'AI_QUALITY_ENABLED', 'AI_QUALITY_MIN_SHARPNESS', 'AI_QUALITY_MAX_OVEREXPOSE', 'AI_QUALITY_MIN_BRIGHTNESS',
    'AI_PREPROCESS_ENABLED', 'AI_PREPROCESS_AUTOCONTRAST', 'AI_PREPROCESS_SHARPEN', 'AI_PREPROCESS_CROP',
    'AI_LLM_ENABLED', 'AI_LLM_API_URL', 'AI_LLM_API_KEY', 'AI_LLM_MODEL', 'AI_LLM_TIMEOUT', 'AI_ATTR_ENABLED'
  ]
  for (const k of envKeys) {
    const envVal = process.env[k]
    if (envVal === undefined) continue
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(k)
    if (!row) dbSet(k, envVal)
  }
}

// 合并各模块。注意：必须用 defineProperties + getOwnPropertyDescriptors，
// 否则普通 {...a, ...b} / Object.assign 会触发 getter 求值并变成静态值，
// 导致「改配置即时生效」的特性被破坏。
const config = {}
const modules = [buildCore(dbGet), buildOcr(dbGet), buildAi(dbGet)]
for (const mod of modules) {
  Object.defineProperties(config, Object.getOwnPropertyDescriptors(mod))
}

// 通用数据库辅助方法（供 qm 命令行等直接操作业务表使用）
function dbRun(sql, params = []) {
  return db.prepare(sql).run(...params)
}
function dbAll(sql, params = []) {
  return db.prepare(sql).all(...params)
}
function dbGetOne(sql, params = []) {
  return db.prepare(sql).get(...params)
}

// 读写方法（供系统设置接口调用）
config.dbGet = dbGet
config.dbSet = dbSet
config.dbRun = dbRun
config.dbAll = dbAll
config.dbGetOne = dbGetOne
config.migrateEnvToDb = migrateEnvToDb

module.exports = config
