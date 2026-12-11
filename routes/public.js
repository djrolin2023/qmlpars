// 公开接口（无需登录）：车牌识别、车辆查询、车辆照片访问
// 由 index.js 以 ctx 注入共享依赖后挂载
module.exports = function (ctx) {
  const express = require('express')
  const fs = require('fs')
  const path = require('path')
  const { router } = ctx
  const { db, config, upload, authMiddleware, userAuthMiddleware, genUserToken } = ctx
  const { hashPassword, verifyPassword } = require('../auth')
  const { normalizePlate, toPlateKey } = require('../plate')
  const { recognizeByBaidu, recognizeByTencent, recognizeByAliyun, recognizeByHuawei, recognizeByCustom } = require('../ocr')
  const { compressForOcr } = require('../image')
  const ai = require('../ai')
  const { isVehicleValid } = require('./common')

  // 离线包版本：车辆数 + 最后更新时间 + 最大 id，任一变化即视为有新数据
  function offlineVersion() {
    try {
      const r = db.prepare('SELECT COUNT(*) AS c, MAX(updatedAt) AS mu, MAX(id) AS mi FROM vehicles').get()
      return `${r.c || 0}|${r.mu || ''}|${r.mi || 0}`
    } catch (e) {
      return '0||0'
    }
  }

  // 并发去重锁：同一张图（按 base64/url 指纹）正在识别时复用同一 Promise，
  // 避免同一请求内多 OCR 通道并行触发各家限速/配额竞态、以及高并发下重复识别。
  const _ocrLocks = new Map()
  function withOcrLock(key, task) {
    if (_ocrLocks.has(key)) return _ocrLocks.get(key)
    const p = task().finally(() => _ocrLocks.delete(key))
    _ocrLocks.set(key, p)
    return p
  }

  // 限制同一账号同时在线设备数：先清理过期会话，若仍超出上限则删除「最早登录」的设备会话
  function enforceDeviceLimit(userId, req) {
    try {
      const max = config.MAX_USER_DEVICES || 3
      const now = new Date().toLocaleString('sv')
      // 清理已过期会话
      db.prepare("DELETE FROM user_sessions WHERE userId = ? AND datetime(expireAt) < datetime(?)").run(userId, now)
      const rows = db.prepare(
        'SELECT token FROM user_sessions WHERE userId = ? ORDER BY datetime(createdAt) ASC'
      ).all(userId)
      // 预留 1 个名额给本次新登录，超出则从头删除最旧的会话
      const overflow = rows.length - (max - 1)
      if (overflow > 0) {
        for (let i = 0; i < overflow && i < rows.length; i++) {
          db.prepare('DELETE FROM user_sessions WHERE token = ?').run(rows[i].token)
        }
      }
    } catch (e) { /* 忽略，不影响登录 */ }
  }

  // 用户登录（H5/APP 端）：普通用户（账号/手机号/ID）或管理员账号均可登录
  router.post('/api/auth/login', (req, res) => {
    const account = String((req.body && req.body.username) || '').trim()
    const password = String((req.body && req.body.password) || '')
    if (!account || !password) return res.status(400).json({ success: false, message: '请输入账号和密码' })

    // 1) 先解析用户身份（不依赖提交的字符串形式），再用规范身份做失败计数，
    // 防止攻击者轮换 username / 手机号 / 数字 ID 绕过锁定
    let user
    if (/^\d+$/.test(account)) {
      user = db.prepare('SELECT * FROM users WHERE phone = ?').get(account)
      if (!user) user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(account))
    } else {
      user = db.prepare('SELECT * FROM users WHERE username = ?').get(account)
    }
    const isAdminAccount = (account === config.ADMIN_USERNAME)
    // 规范身份键：普通用户用 userId，管理员用固定 'admin'，未知账号用原始字符串
    const lockKey = user ? ('u' + user.id) : (isAdminAccount ? 'admin' : ('raw:' + account))

    // 登录失败锁定：时间窗口直接在 SQL 内用本地时计算
    const fails = db.prepare(
      "SELECT COUNT(*) AS c FROM login_attempts WHERE username = ? AND success = 0 AND createdAt > datetime('now','localtime', ? || ' minutes')"
    ).get(lockKey, String(-config.LOCK_MINUTES))
    if (fails.c >= config.MAX_LOGIN_FAILS) {
      return res.status(429).json({ success: false, message: `失败次数过多，请 ${config.LOCK_MINUTES} 分钟后再试` })
    }
    if (user && verifyPassword(password, user.password_hash)) {
      const token = genUserToken()
      const expireAt = new Date(Date.now() + config.TOKEN_EXPIRE_HOURS * 3600000).toLocaleString('sv')
      // 限制同时在线设备数：先清理过期会话，再若超出上限则挤掉最早登录的设备
      enforceDeviceLimit(user.id, req)
      db.prepare('INSERT INTO user_sessions (token, userId, username, ip, ua, expireAt) VALUES (?,?,?,?,?,?)')
        .run(token, user.id, user.username, req.ip || null, (req.headers['user-agent'] || '').slice(0, 255), expireAt)
      db.prepare('INSERT INTO login_attempts (username, success, ip) VALUES (?,?,?)').run(lockKey, 1, req.ip || null)
      db.prepare('DELETE FROM login_attempts WHERE username = ? AND success = 0').run(lockKey)
      return res.json({ success: true, data: { token, userId: user.id, username: user.username, name: user.name || '', role: user.role, loginIp: req.ip || '' } })
    }

    // 2) 兜底：管理员账号登录（用户名取系统设置，默认 admin）
    if (account === config.ADMIN_USERNAME) {
      let ok = false
      if (config.ADMIN_PASSWORD_HASH) ok = verifyPassword(password, config.ADMIN_PASSWORD_HASH)
      else if (config.ADMIN_PASSWORD) ok = (password === config.ADMIN_PASSWORD)
      if (ok) {
        const token = genUserToken()
        const expireAt = new Date(Date.now() + config.TOKEN_EXPIRE_HOURS * 3600000).toLocaleString('sv')
        enforceDeviceLimit(0, req)
        db.prepare('INSERT INTO user_sessions (token, userId, username, ip, ua, expireAt) VALUES (?,?,?,?,?,?)')
          .run(token, 0, config.ADMIN_USERNAME, req.ip || null, (req.headers['user-agent'] || '').slice(0, 255), expireAt)
        db.prepare('INSERT INTO login_attempts (username, success, ip) VALUES (?,?,?)').run(lockKey, 1, req.ip || null)
        db.prepare('DELETE FROM login_attempts WHERE username = ? AND success = 0').run(lockKey)
        return res.json({ success: true, data: { token, userId: 0, username: config.ADMIN_USERNAME, name: '管理员', role: 'admin', loginIp: req.ip || '' } })
      }
    }

    db.prepare('INSERT INTO login_attempts (username, success, ip) VALUES (?,?,?)').run(lockKey, 0, req.ip || null)
    return res.status(401).json({ success: false, message: '账号或密码错误' })
  })

  router.get('/api/auth/me', userAuthMiddleware, (req, res) => {
    if (req.user.role === 'admin') {
      return res.json({ success: true, data: { userId: 0, username: req.user.username || config.ADMIN_USERNAME, name: '管理员', role: 'admin' } })
    }
    const u = db.prepare('SELECT name FROM users WHERE id = ?').get(req.user.userId) || {}
    res.json({ success: true, data: { userId: req.user.userId, username: req.user.username, name: u.name || '', role: req.user.role } })
  })

  router.post('/api/auth/logout', userAuthMiddleware, (req, res) => {
    db.prepare('DELETE FROM user_sessions WHERE token = ?').run(req.user.token)
    res.json({ success: true })
  })

  // APP 离线数据包：车辆基础信息（用于手机端离线查询，减少服务器压力）
  router.get('/api/app/offline-package', userAuthMiddleware, (req, res) => {
    try {
      const rows = db.prepare(`SELECT plateNo, owner, phone, department, remark, validUntil,
        bodyColor, vehicleType, energyType, updatedAt FROM vehicles ORDER BY id`).all()
      const now = new Date()
      const pad = n => String(n).padStart(2, '0')
      const generatedAt = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
      res.json({ success: true, data: { generatedAt, version: offlineVersion(), count: rows.length, vehicles: rows } })
    } catch (e) {
      res.status(500).json({ success: false, message: e.message })
    }
  })

  // 离线包版本信息（设置页自动比对用，只返回计数与版本，数据量很小）
  router.get('/api/app/offline-package/meta', userAuthMiddleware, (req, res) => {
    try {
      const row = db.prepare('SELECT COUNT(*) AS c, MAX(updatedAt) AS mu, MAX(id) AS mi FROM vehicles').get()
      const now = new Date()
      const pad = n => String(n).padStart(2, '0')
      const generatedAt = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
      res.json({ success: true, data: { version: offlineVersion(), count: row.c || 0, generatedAt } })
    } catch (e) {
      res.status(500).json({ success: false, message: e.message })
    }
  })

  // 桌面小部件汇总数据（APP 原生小部件调用，任何已登录用户可读）
  router.get('/api/widget/summary', userAuthMiddleware, (req, res) => {
    try {
      const todayTotal = (db.prepare("SELECT COUNT(*) AS c FROM recognition_logs WHERE date(createdAt) = date('now','localtime')").get().c) || 0
      const latest = db.prepare('SELECT plateNo, result, CAST(createdAt AS TEXT) AS createdAt FROM recognition_logs ORDER BY id DESC LIMIT 1').get()
      res.json({
        success: true,
        data: {
          todayTotal,
          latest: latest ? { plateNo: latest.plateNo || '', result: latest.result || '', createdAt: latest.createdAt } : null
        }
      })
    } catch (e) {
      res.status(500).json({ success: false, message: e.message })
    }
  })

  // 用户（前台/H5/APP）修改自己的密码
  router.post('/api/auth/change-password', userAuthMiddleware, (req, res) => {
    try {
      const oldPassword = String(req.body && req.body.oldPassword || '')
      const newPassword = String(req.body && req.body.newPassword || '')
      if (!oldPassword || !newPassword) return res.status(400).json({ success: false, message: '请填写当前密码和新密码' })
      if (newPassword.length < 6) return res.status(400).json({ success: false, message: '新密码至少 6 位' })

      if (req.user.username === config.ADMIN_USERNAME) {
        // 管理员账号：与后台管理员密码一致
        let ok = false
        if (config.ADMIN_PASSWORD_HASH) ok = verifyPassword(oldPassword, config.ADMIN_PASSWORD_HASH)
        else if (config.ADMIN_PASSWORD) ok = (oldPassword === config.ADMIN_PASSWORD)
        if (!ok) return res.status(403).json({ success: false, message: '当前密码错误' })

        // 修改管理员密码
        config.dbSet('ADMIN_PASSWORD_HASH', hashPassword(newPassword))
        config.dbSet('ADMIN_PASSWORD', '')
        // 使用户端 admin 会话失效，强制重新登录
        try { db.prepare("DELETE FROM user_sessions WHERE username = ?").run(config.ADMIN_USERNAME) } catch (e) {}
        return res.json({ success: true, message: '管理员密码已修改，请重新登录' })
      }

      // 普通用户
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.userId)
      if (!user) return res.status(404).json({ success: false, message: '用户不存在' })
      if (!verifyPassword(oldPassword, user.password_hash)) return res.status(403).json({ success: false, message: '当前密码错误' })
      const newHash = hashPassword(newPassword)
      db.prepare('UPDATE users SET password_hash = ?, updatedAt = datetime("now","localtime") WHERE id = ?').run(newHash, user.id)
      // 改密后使本人全部旧会话失效，避免旧 token 继续可用
      db.prepare('DELETE FROM user_sessions WHERE userId = ?').run(user.id)
      res.json({ success: true, message: '密码已修改，请重新登录' })
    } catch (e) {
      res.status(500).json({ success: false, message: '修改失败：' + e.message })
    }
  })

  // 车辆颜色英文 -> 中文
  const COLOR_CN = {
    blue: '蓝牌', yellow: '黄牌', green: '绿牌', white: '白牌', black: '黑牌',
    blue2: '蓝牌', yellow2: '黄牌', green2: '绿牌',
    '蓝': '蓝牌', '黄': '黄牌', '绿': '绿牌', '白': '白牌', '黑': '黑牌'
  }
  function toColorCn(c) {
    if (!c) return ''
    const key = String(c).trim().toLowerCase()
    return COLOR_CN[key] || COLOR_CN[c.trim()] || (String(c).includes('牌') ? c.trim() : c.trim() + '牌')
  }
  // 1. 车牌识别
  router.post('/api/recognize', userAuthMiddleware, upload.single('image'), async (req, res) => {
    const _t0 = Date.now()
    try {
      if (!req.file && !req.body.imageBase64 && !req.body.imageUrl) {
        return res.status(400).json({ success: false, message: '缺少图片数据' })
      }
      // 来源渠道：原生 APP 传 'qmlpars_APP'，微信内置浏览器传 'wechat'，H5 网页传 'h5'/'web'；缺省兜底为 h5
      const rawChannel = (req.body.channel || 'h5')
      const channel = (rawChannel === 'qmlpars_APP') ? 'qmlpars_APP'
                    : (rawChannel === 'wechat') ? 'wechat'
                    : (rawChannel === 'web' || rawChannel === 'h5') ? 'h5'
                    : 'h5'
      let imageBase64 = null, imageUrl = null
      if (req.file) {
        const b64 = fs.readFileSync(req.file.path).toString('base64')
        imageBase64 = b64
      } else if (req.body.imageBase64) {
        imageBase64 = req.body.imageBase64
      } else if (req.body.imageUrl) {
        imageUrl = req.body.imageUrl
      }
      console.log('[OCR] channel=%s, user=%s, ip=%s, hasFile=%s, base64Len=%s, url=%s', channel, (req.user && req.user.username) || '', req.ip || '', !!req.file, imageBase64 ? imageBase64.length : 0, imageUrl || '')
      const opUser = req.user ? (req.user.username) : ''
      const opName = req.user && (req.user.role === 'admin' || req.user.username === 'admin')
        ? '管理员'
        : (() => { const u = db.prepare('SELECT name FROM users WHERE id = ?').get(req.user ? req.user.userId : 0); return u ? (u.name || '') : (req.user ? req.user.username : '') })()

      let result, source, lastErr
      const channels = []
      if (config.TENCENT_ENABLED) channels.push(['腾讯OCR', recognizeByTencent])
      if (config.BAIDU_ENABLED) channels.push(['百度OCR', recognizeByBaidu])
      if (config.ALIYUN_ENABLED) channels.push(['阿里云OCR', recognizeByAliyun])
      if (config.HUAWEI_ENABLED) channels.push(['华为云OCR', recognizeByHuawei])
      if (config.CUSTOM_OCR_ENABLED) channels.push(['自定义OCR', recognizeByCustom])
      if (channels.length === 0) {
        if (req.file && fs.existsSync(req.file.path)) { try { fs.unlinkSync(req.file.path) } catch (e) {} }
        return res.status(500).json({ success: false, message: '未配置任何 OCR 通道（请到系统设置填写百度或腾讯 OCR 密钥）' })
      }
      // 图像质检：不通过直接提示重拍，不消耗 OCR 配额（仅对上传文件生效，URL 场景跳过）
      let qualityInfo = null
      if (req.file && config.AI_QUALITY_ENABLED) {
        qualityInfo = await ai.checkImageQuality(req.file.path, config)
        if (!qualityInfo.passed) {
          const msg = '图片质量不合格：' + qualityInfo.reasons.join('；') + '，请重拍'
          if (req.file && fs.existsSync(req.file.path)) { try { fs.unlinkSync(req.file.path) } catch (e) {} }
          return res.status(400).json({ success: false, message: msg, data: { quality: qualityInfo } })
        }
      }
      // 压缩图片 base64（减小体积与内存）；开启预处理时改用 AI 增强链路
      let ocrB64 = imageBase64
      if (req.file && imageBase64) {
        try {
          const c = config.AI_PREPROCESS_ENABLED
            ? await ai.preprocessForOcr(req.file.path, config)
            : await compressForOcr(req.file.path)
          if (c) ocrB64 = c
        } catch (_) {}
      }
      // 并发去重：同一张图指纹（base64/url）复用一次识别
      const ocrKey = ocrB64 || imageUrl || ('rand' + Date.now() + Math.random())
      result = await withOcrLock(ocrKey, async () => {
        // 串行：按顺序尝试（腾讯优先），前一个失败才调用下一个；
        // 避免并行时双份消耗配额、以及百度免费 QPS 被连续扫描打到限流
        for (const [name, fn] of channels) {
          // 单通道 8 秒上限：串行时避免某家网络挂起导致整次识别长时间等待
          const controller = new AbortController()
          const timer = setTimeout(() => controller.abort(), 8000)
          try {
            const r = await fn(ocrB64, imageUrl, controller.signal)
            if (r && r.plateNo) return { result: r, source: name }
          } catch (e) {
            lastErr = e
            console.log('[OCR] 通道失败 %s: %s', name, e.message)
          } finally {
            clearTimeout(timer)
          }
        }
        return null
      })
      if (result) { source = result.source; result = result.result }
      if (!result || !result.plateNo) {
        console.log('[OCR] 所有通道失败: lastErr=%s', lastErr && lastErr.stack ? lastErr.stack : lastErr)
        if (req.file && fs.existsSync(req.file.path)) { try { fs.unlinkSync(req.file.path) } catch (e) {} }
        return res.status(500).json({ success: false, message: '所有识别通道均失败:' + (lastErr && lastErr.message || '') })
      }

      const plateNo = result.plateNo
      const plateKey = toPlateKey(plateNo)
      const vehicle = plateKey ? db.prepare('SELECT * FROM vehicles WHERE plateKey = ?').get(plateKey) : null
      let snapFile = null
      if (req.file && fs.existsSync(req.file.path)) {
        try {
          snapFile = req.file.filename
          const dest = path.join(ctx.SNAP_DIR, snapFile)
          fs.renameSync(req.file.path, dest)
          console.log('[OCR] 抓拍保留: %s', snapFile)
        } catch (e) {
          try { fs.unlinkSync(req.file.path) } catch (e2) {}
        }
      }
      const snapImageUrl = snapFile ? `/uploads/snapshots/${snapFile}` : null
      // 仅当成功识别出车牌才记录；无论库中是否命中车辆都入库
      let logId = null
      if (plateNo) {
        const opUsername = (req.user && req.user.username) || (req.admin && req.admin.username) || null
        const logResult = ctx.logRecognition(plateNo, source, result.confidence, vehicle ? '成功' : '无车辆数据', channel, snapImageUrl, req.user ? req.user.userId : null, opName, opUsername)
        logId = logResult && logResult.id
        // 去重命中时本次抓拍不会被任何日志引用，立即删除，避免快照目录持续膨胀
        if (logResult && logResult.deduped && snapFile) {
          try { fs.unlinkSync(path.join(ctx.SNAP_DIR, snapFile)) } catch (_) {}
          snapFile = null
        }
        if (logId && qualityInfo) {
          try { db.prepare('UPDATE recognition_logs SET aiQuality=? WHERE id=?').run(JSON.stringify(qualityInfo), logId) } catch (_) {}
        }
      }
      // 车辆属性识别：异步执行，不拖慢识别响应；结果写入日志并回写车辆档案
      if (config.AI_ATTR_ENABLED && ai.hasLlmCredentials(config) && snapFile) {
        const attrPath = path.join(ctx.SNAP_DIR, snapFile)
        setImmediate(async () => {
          try {
            const attrs = await ai.recognizeAttributes(attrPath, config)
            if (!attrs) return
            if (logId) db.prepare('UPDATE recognition_logs SET aiAttrs=? WHERE id=?').run(JSON.stringify(attrs), logId)
            if (vehicle && vehicle.id) {
              // 安全：只更新模型实际识别出的非空字段，避免把管理员已有数据清空
              const updates = []
              const vals = []
              for (const k of ['bodyColor', 'vehicleType', 'energyType']) {
                if (attrs[k]) { updates.push(k + '=?'); vals.push(attrs[k]) }
              }
              if (updates.length) {
                vals.push(vehicle.id)
                db.prepare(`UPDATE vehicles SET ${updates.join(',')} WHERE id=?`).run(...vals)
              }
            }
          } catch (e) { console.error('[ai] 属性识别结果更新失败:', e.message) }
        })
      }
      const stat = db.prepare('SELECT COUNT(*) AS cnt, MAX(createdAt) AS lastAt FROM recognition_logs WHERE plateNo = ?').get(plateNo || '') || { cnt: 0, lastAt: '' }
      res.json({
        success: true,
        data: {
          plateNo,
          confidence: result.confidence,
          color: toColorCn(result.color),
          isInternal: !!vehicle,
          scanCount: stat.cnt || 0,
          lastScanAt: stat.lastAt || '',
          vehicle: vehicle ? { ...vehicle, photoUrl: `${config.baseUrl(req)}/api/vehicles/${vehicle.id}/photo`, valid: isVehicleValid(vehicle) } : null
        }
      })
    } catch (err) {
      if (req.file && fs.existsSync(req.file.path)) { try { fs.unlinkSync(req.file.path) } catch (e) {} }
      res.status(500).json({ success: false, message: err.message })
    }
  })

  // AI 管理助手：快捷查询走本地规则（无需模型）；自由问答走大模型
  router.post('/api/ai/assistant', userAuthMiddleware, async (req, res) => {
    try {
      const body = req.body || {}
      // 快捷按钮：本地查库，零成本、不依赖 API Key
      if (body.kind) {
        const data = ai.localAnswer(body.kind, db)
        return res.json({ success: true, data })
      }
      // 自由输入：需启用并配置大模型
      if (!config.AI_LLM_ENABLED) {
        return res.status(400).json({ success: false, message: 'AI 助手未启用。可先点击上方快捷按钮查询，或在系统设置 → AI 设置中开启并配置大模型' })
      }
      if (!ai.isLlmConfigured(config)) {
        return res.status(400).json({ success: false, message: '大模型未配置，请先填写接口地址与密钥；或使用上方快捷按钮' })
      }
      const data = await ai.assistantAnswer(body.question, config, db)
      res.json({ success: true, data })
    } catch (e) {
      res.status(500).json({ success: false, message: e.message })
    }
  })

  // 2. 车辆查询（公开）
  router.get('/api/vehicles/search', userAuthMiddleware, (req, res) => {
    try {
      const plate = req.query.plate
      if (!plate) return res.status(400).json({ success: false, message: '缺少车牌参数' })
      const plateKey = toPlateKey(plate)
      const q = plateKey
      let v = q ? db.prepare('SELECT * FROM vehicles WHERE plateKey = ?').get(q) : null
      if (!v && q && q.length >= 4) {
        // 模糊匹配交给 SQLite（plateKey 有索引），避免把全表拉到内存里 includes
        const kw = '%' + q.replace(/[\\%_]/g, '\\$&') + '%'
        v = db.prepare("SELECT * FROM vehicles WHERE plateKey LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT 1").get(kw) || null
      }
      const stat = db.prepare('SELECT COUNT(*) AS cnt, MAX(createdAt) AS lastAt FROM recognition_logs WHERE plateNo = ?').get(plate || '') || { cnt: 0, lastAt: '' }
      res.json({ success: true, data: { isInternal: !!v, scanCount: stat.cnt || 0, lastScanAt: stat.lastAt || '', vehicle: v ? { ...v, photoUrl: `${config.baseUrl(req)}/api/vehicles/${v.id}/photo`, valid: isVehicleValid(v) } : null } })
    } catch (err) {
      res.status(500).json({ success: false, message: err.message })
    }
  })

  // 车辆照片访问：接受 admin token 或 user token（含 URL ?token=，便于 <img> 直接使用）
  function photoAuthMiddleware(req, res, next) {
    const token = req.query.token || req.headers['x-admin-token'] || req.headers['x-user-token']
    if (!token) return res.status(401).json({ success: false, message: '未登录' })
    const now = Date.now()
    const admin = db.prepare('SELECT expireAt FROM admin_sessions WHERE token = ?').get(token)
    if (admin && new Date(admin.expireAt).getTime() >= now) return next()
    const user = db.prepare('SELECT expireAt FROM user_sessions WHERE token = ?').get(token)
    if (user && new Date(user.expireAt).getTime() >= now) return next()
    return res.status(401).json({ success: false, message: '登录已失效' })
  }
  router.get('/api/vehicles/:id/photo', photoAuthMiddleware, (req, res) => {
    const v = db.prepare('SELECT photo FROM vehicles WHERE id = ?').get(req.params.id)
    if (!v || !v.photo) return res.status(404).json({ success: false })
    const f = path.join(ctx.uploadDir, path.basename(v.photo))
    if (!fs.existsSync(f)) {
      try { db.prepare('UPDATE vehicles SET photo = NULL WHERE id = ?').run(req.params.id) } catch (e) {}
      return res.status(404).json({ success: false })
    }
    res.sendFile(f)
  })

  // 公开站点设置（无需登录）
  const PUBLIC_SETTING_KEYS = ['COMPANY_NAME', 'ICP_NO', 'POLICE_NO', 'POLICE_URL', 'LOGO_URL', 'POLICE_ICON_URL', 'LOGO_ICON_URL', 'LOGO_HORIZONTAL_URL', 'LOGO_VERTICAL_URL']
  const SETTING_DEFAULTS = {
    LOGO_URL: '/static/images/logo.png',
    POLICE_ICON_URL: '/static/images/police.png',
    POLICE_URL: 'https://beian.mps.gov.cn/#/query/webSearch',
    LOGO_ICON_URL: '/static/images/logo.png',
    LOGO_HORIZONTAL_URL: '/static/images/logo2.png',
    LOGO_VERTICAL_URL: '/static/images/logo3.png'
  }
  router.get('/api/settings/public', (req, res) => {
    const data = {}
    for (const k of PUBLIC_SETTING_KEYS) data[k] = config.dbGet(k, '') || (SETTING_DEFAULTS[k] || '')
    if (!data.POLICE_URL) data.POLICE_URL = 'https://beian.mps.gov.cn/#/query/webSearch'
    res.json({ success: true, data })
  })

  return router
}
