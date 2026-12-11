// 公共工具函数：供各路由模块复用，避免重复实现导致逻辑漂移
const path = require('path')

// 数据库文件路径：与 db.js 保持一致（启动即固定，支持 DB_PATH 覆盖）
const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'vehicles.db')

// 判断车辆是否在有效期内：返回 true=有效 / false=过期 / null=长期有效（无截止日期）
// 同时兼容两种写法：纯日期 "2026-12-31" 或区间 "2026-01-01~2026-12-31"
function isVehicleValid(v) {
  if (!v || !v.validUntil) return null
  const endStr = v.validUntil.includes('~') ? v.validUntil.split('~')[1] : v.validUntil
  const end = new Date(String(endStr).replace(/-/g, '/') + ' 23:59:59').getTime()
  if (isNaN(end)) return null
  return Date.now() <= end
}

// SQL 侧“长期有效”判定，必须与 isVehicleValid 保持一致：
// NULL / 空串 / '长期' / "2026-09-06~"（只填开始日期，结束留空）都视为长期有效。
// 否则这类车辆会被大屏统计和列表筛选全部漏掉。
const LONG_VALID_SQL = "(validUntil IS NULL OR validUntil = '' OR validUntil = '长期' OR (instr(validUntil,'~') > 0 AND substr(validUntil, instr(validUntil,'~')+1) = ''))"
// 有效期结束日期表达式（区间取 ~ 之后；无 ~ 时取原值）
const VALID_END_SQL = "CASE WHEN instr(validUntil,'~') > 0 THEN substr(validUntil, instr(validUntil,'~')+1) ELSE validUntil END"

module.exports = { DB_PATH, isVehicleValid, LONG_VALID_SQL, VALID_END_SQL }
