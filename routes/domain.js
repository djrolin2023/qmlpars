// 域名与 HTTPS 证书管理（仅适用于 Linux/nginx + certbot 部署）
module.exports = function (ctx) {
  const fs = require('fs')
  const path = require('path')
  const { execFileSync } = require('child_process')
  const { router, config, roleGate, addSysLog } = ctx

  const NGINX_CONF = process.env.NGINX_CONF || '/etc/nginx/conf.d/qmlpars.conf'
  const CERT_DIR = '/etc/ssl/qmlpars'
  const CERT_FILE = path.join(CERT_DIR, 'fullchain.pem')
  const KEY_FILE = path.join(CERT_DIR, 'privkey.pem')
  const ENV_FILE = path.join(__dirname, '..', '.env')
  const UPLOAD_TMP = path.join(__dirname, '..', 'web', 'backup', '.cert-upload')
  fs.mkdirSync(UPLOAD_TMP, { recursive: true })

  function run(cmd, args, opts) {
    try {
      const out = execFileSync(cmd, args, Object.assign({
        encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe']
      }, opts || {}))
      return { ok: true, out: String(out || '') }
    } catch (e) {
      return { ok: false, out: String(e.stdout || ''), err: String(e.stderr || e.message || '') }
    }
  }

  function hasCmd(cmd) {
    return run('sh', ['-c', 'command -v ' + cmd]).ok
  }

  function readEnv() {
    const o = {}
    if (!fs.existsSync(ENV_FILE)) return o
    for (const line of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/)
      if (m) o[m[1]] = m[2].replace(/^['"]|['"]$/g, '')
    }
    return o
  }

  function writeEnv(key, value) {
    let lines = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/) : []
    const re = new RegExp('^\\s*(?:export\\s+)?' + key + '\\s*=')
    let found = false
    lines = lines.map(l => {
      if (re.test(l)) { found = true; return key + '=' + value }
      return l
    })
    if (!found) {
      if (lines.length && lines[lines.length - 1] !== '') lines.push('')
      lines.push(key + '=' + value)
    }
    fs.writeFileSync(ENV_FILE, lines.join('\n').replace(/\n+$/, '\n'))
  }

  function hostFromBase(base) {
    try { return new URL(base).hostname } catch (e) {
      return String(base || '').replace(/^https?:\/\//, '').split('/')[0].split(':')[0]
    }
  }

  function requestHost(req) {
    const h = req && req.headers && (req.headers['x-forwarded-host'] || req.headers.host)
    return String(h || '').split(',')[0].trim().replace(/:\d+$/, '')
  }

  function currentDomains(req) {
    const info = confInfo()
    let list = info.serverName ? info.serverName.split(/\s+/).filter(Boolean) : []
    if (!list.length) {
      const host = hostFromBase(config.dbGet('BASE_URL', '') || readEnv().BASE_URL || '')
      if (host) list = [host]
    }
    if (!list.length) {
      const host = requestHost(req)
      if (host && host !== 'localhost') list = [host]
    }
    return { list, primary: list[0] || '' }
  }

  function currentDomain(req) {
    return currentDomains(req).primary
  }

  function parseDomainList(raw) {
    const list = String(raw || '').split(/[,，\s]+/).map(s => s.trim().toLowerCase()).filter(Boolean)
    if (!list.length || list.length > 10) throw new Error('请输入 1-10 个域名，多个域名用逗号分隔')
    for (const d of list) {
      if (!isValidDomain(d)) throw new Error('域名/IP 格式不正确：' + d)
    }
    return Array.from(new Set(list))
  }

  function currentScheme() {
    const base = config.dbGet('BASE_URL', '') || readEnv().BASE_URL || ''
    return /^https:\/\//i.test(base) ? 'https' : 'http'
  }

  function isValidDomain(s) {
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) {
      return s.split('.').every(n => Number(n) >= 0 && Number(n) <= 255)
    }
    if (s.length > 253 || !/^[a-z0-9.-]+$/i.test(s) || s.indexOf('..') >= 0) return false
    return s.includes('.') && s.split('.').every(l =>
      l.length > 0 && l.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(l)
    )
  }

  function isValidEmail(s) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)
  }

  function getPort() {
    if (fs.existsSync(NGINX_CONF)) {
      const m = fs.readFileSync(NGINX_CONF, 'utf8').match(/proxy_pass\s+http:\/\/127\.0\.0\.1:(\d+)/)
      if (m) return m[1]
    }
    return readEnv().PORT || process.env.PORT || '7081'
  }

  function getConf() {
    return fs.existsSync(NGINX_CONF) ? fs.readFileSync(NGINX_CONF, 'utf8') : ''
  }

  function confInfo() {
    const conf = getConf()
    const serverName = (conf.match(/server_name\s+([^;]+);/) || [])[1] || ''
    const ssl = /listen\s+443\s+ssl/.test(conf)
    const sslCert = (conf.match(/ssl_certificate\s+([^;]+);/) || [])[1] || ''
    let mode = 'none'
    if (ssl) mode = sslCert.indexOf(CERT_DIR) === 0 ? 'custom' : 'letsencrypt'
    return { exists: !!conf, serverName: serverName.trim(), ssl, sslCert: sslCert.trim(), mode }
  }

  function certExpiry(certPath) {
    if (!certPath || !fs.existsSync(certPath)) return null
    const r = run('openssl', ['x509', '-in', certPath, '-noout', '-enddate'])
    if (!r.ok) return null
    const m = r.out.match(/notAfter=(.+)/)
    if (!m) return null
    const t = new Date(m[1].trim())
    if (isNaN(t.getTime())) return null
    return { notAfter: t.toISOString(), daysLeft: Math.ceil((t.getTime() - Date.now()) / 86400000) }
  }

  function renewStatus() {
    const timer = run('systemctl', ['is-enabled', 'certbot.timer'])
    const cron = run('sh', ['-c', "crontab -l 2>/dev/null | grep -c 'certbot renew'"])
    return {
      timer: timer.ok ? timer.out.trim() : 'unknown',
      cron: cron.ok && Number(cron.out.trim()) > 0
    }
  }

  function httpConf(domain, port) {
    return `server {
    listen 80;
    server_name ${domain};
    location / {
        proxy_pass http://127.0.0.1:${port};
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        client_max_body_size 15m;
    }
}
`
  }

  function customHttpsConf(domain, port) {
    return `server {
    listen 80;
    server_name ${domain};
    return 301 https://$host$request_uri;
}
server {
    listen 443 ssl;
    server_name ${domain};
    ssl_certificate ${CERT_FILE};
    ssl_certificate_key ${KEY_FILE};
    location / {
        proxy_pass http://127.0.0.1:${port};
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        client_max_body_size 15m;
    }
}
`
  }

  function backupConf() {
    if (!fs.existsSync(NGINX_CONF)) return ''
    const bak = NGINX_CONF + '.bak-' + Date.now()
    fs.copyFileSync(NGINX_CONF, bak)
    return bak
  }

  function restoreConf(bak) {
    try {
      if (bak && fs.existsSync(bak)) fs.copyFileSync(bak, NGINX_CONF)
      else if (fs.existsSync(NGINX_CONF)) fs.unlinkSync(NGINX_CONF)
      reloadNginx()
    } catch (e) { /* ignore */ }
  }

  function reloadNginx() {
    if (fs.existsSync('/run/systemd/system')) {
      const r = run('systemctl', ['reload', 'nginx'])
      if (r.ok) return r
    }
    return run('nginx', ['-s', 'reload'])
  }

  function applyConf(content) {
    const bak = backupConf()
    fs.mkdirSync(path.dirname(NGINX_CONF), { recursive: true })
    fs.writeFileSync(NGINX_CONF, content)
    const test = run('nginx', ['-t'])
    if (!test.ok) {
      restoreConf(bak)
      return { ok: false, err: 'nginx 配置校验失败：' + (test.err || test.out).trim() }
    }
    const reload = reloadNginx()
    if (!reload.ok) {
      restoreConf(bak)
      return { ok: false, err: 'nginx 重载失败：' + (reload.err || reload.out).trim() }
    }
    return { ok: true, bak }
  }

  function ensureRenew() {
    if (fs.existsSync('/run/systemd/system')) {
      run('systemctl', ['enable', 'certbot.timer'])
      run('systemctl', ['start', 'certbot.timer'])
    }
    const cmd = "(crontab -l 2>/dev/null | grep -v 'certbot renew'; echo; echo '0 3 * * * certbot renew --quiet --nginx && systemctl reload nginx') | crontab -"
    run('sh', ['-c', cmd])
  }

  function certEmail(domain) {
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(domain)) return ''
    const parts = domain.split('.')
    return 'admin@' + parts.slice(-2).join('.')
  }

  function installCertbot() {
    if (hasCmd('certbot')) return { ok: true, message: 'certbot 已安装' }
    const has = cmd => hasCmd(cmd)
    let steps = []
    if (has('apt-get')) {
      steps = [
        ['apt-get', ['update', '-qq']],
        ['apt-get', ['install', '-y', '-qq', 'certbot', 'python3-certbot-nginx']]
      ]
    } else if (has('dnf')) {
      steps = [['dnf', ['install', '-y', 'certbot', 'python3-certbot-nginx']]]
    } else if (has('yum')) {
      steps = [['yum', ['install', '-y', 'certbot', 'python3-certbot-nginx']]]
    } else if (has('apk')) {
      steps = [['apk', ['add', '--no-cache', 'certbot', 'certbot-nginx']]]
    } else {
      return { ok: false, err: '未识别的包管理器，请手动安装 certbot 与 certbot-nginx 插件' }
    }
    let last = null
    for (const [cmd, args] of steps) {
      last = run(cmd, args, { timeout: 300000, env: Object.assign({}, process.env, { DEBIAN_FRONTEND: 'noninteractive' }) })
      if (!last.ok) return { ok: false, err: (last.err || last.out).trim() }
    }
    if (!hasCmd('certbot')) return { ok: false, err: '安装命令已结束，但未检测到 certbot，请查看系统日志' }
    return { ok: true, message: 'certbot 安装完成' }
  }

  function pubHash(file, isCert) {
    // 不用 sh -c 拼接路径：避免文件名中的 $()/反引号/引号造成命令注入。
    // 三步管道全部走 execFileSync + 参数数组，中间 DER 以 Buffer 传递。
    try {
      const pub = execFileSync('openssl',
        isCert
          ? ['x509', '-in', file, '-noout', '-pubkey']
          : ['pkey', '-in', file, '-pubout'],
        { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] })
      const der = execFileSync('openssl', ['pkey', '-pubin', '-outform', 'DER'],
        { input: pub, timeout: 30000, stdio: ['pipe', 'pipe', 'pipe'] })
      const hash = execFileSync('openssl', ['dgst', '-sha256'],
        { input: der, encoding: 'utf8', timeout: 30000, stdio: ['pipe', 'pipe', 'pipe'] })
      return String(hash || '').trim()
    } catch (_) {
      return ''
    }
  }

  router.post('/api/admin/domain/certbot/install', ...roleGate('admin'), (req, res) => {
    try {
      const r = installCertbot()
      if (!r.ok) return res.status(500).json({ success: false, message: 'certbot 安装失败：' + r.err })
      addSysLog('安装certbot', '', r.message, req.admin.username, req.ip)
      res.json({ success: true, message: r.message })
    } catch (e) {
      res.status(500).json({ success: false, message: e.message })
    }
  })

  router.get('/api/admin/domain/status', ...roleGate('admin'), (req, res) => {
    try {
      const info = confInfo()
      const certPath = info.sslCert || (info.mode === 'custom' ? CERT_FILE : '')
      const domains = currentDomains(req)
      res.json({
        success: true,
        data: {
          domain: domains.primary,
          domains: domains.list,
          baseUrl: config.dbGet('BASE_URL', '') || readEnv().BASE_URL || '',
          scheme: currentScheme(),
          port: getPort(),
          nginxConf: NGINX_CONF,
          nginxInstalled: hasCmd('nginx'),
          certbotInstalled: hasCmd('certbot'),
          systemd: fs.existsSync('/run/systemd/system'),
          confExists: info.exists,
          serverName: info.serverName,
          ssl: info.ssl,
          certMode: info.mode,
          certPath,
          certExpiry: certExpiry(certPath),
          renew: renewStatus()
        }
      })
    } catch (e) {
      res.status(500).json({ success: false, message: e.message })
    }
  })

  router.post('/api/admin/domain/change', ...roleGate('admin'), (req, res) => {
    const body = req.body || {}
    const domainRaw = String(body.domain || '')
    const useHttps = !!body.https
    const mode = body.certMode === 'custom' ? 'custom' : 'letsencrypt'
    let bak = ''
    try {
      const domains = parseDomainList(domainRaw)
      const primary = domains[0]
      const domainText = domains.join(' ')
      if (!hasCmd('nginx')) return res.status(400).json({ success: false, message: '未检测到 nginx，请先安装 nginx' })

      const port = getPort()

      if (body.domainOnly) {
        const cur = confInfo()
        const content = cur.exists
          ? getConf().replace(/server_name\s+[^;]+;/g, 'server_name ' + domainText + ';')
          : httpConf(domainText, port)
        const applied = applyConf(content)
        if (!applied.ok) return res.status(500).json({ success: false, message: applied.err })
        const base = (cur.ssl ? 'https://' : 'http://') + primary
        config.dbSet('BASE_URL', base)
        writeEnv('BASE_URL', base)
        addSysLog('修改域名', domains.join(','), '保留现有证书配置', req.admin.username, req.ip)
        return res.json({ success: true, message: '域名已更新，nginx 已重载', data: { domain: primary, domains, base, https: cur.ssl, certMode: cur.mode } })
      }

      bak = backupConf()
      fs.mkdirSync(path.dirname(NGINX_CONF), { recursive: true })
      fs.writeFileSync(NGINX_CONF, httpConf(domainText, port))
      const test = run('nginx', ['-t'])
      if (!test.ok) {
        restoreConf(bak)
        return res.status(500).json({ success: false, message: 'nginx 配置校验失败：' + (test.err || test.out).trim() })
      }

      if (useHttps && mode === 'letsencrypt') {
        if (!hasCmd('certbot')) {
          restoreConf(bak)
          return res.status(400).json({ success: false, message: 'certbot 未安装，请先点击状态区的「未安装」进行安装' })
        }
        const email = String(body.email || '').trim() || certEmail(primary)
        if (!isValidEmail(email)) {
          restoreConf(bak)
          return res.status(400).json({ success: false, message: '请填写有效的通知邮箱' })
        }
        const certArgs = ['--nginx']
        domains.forEach(d => certArgs.push('-d', d))
        certArgs.push('--non-interactive', '--agree-tos', '-m', email, '--redirect')
        const r = run('certbot', certArgs, { timeout: 180000 })
        if (!r.ok) {
          restoreConf(bak)
          return res.status(500).json({ success: false, message: '证书申请失败：' + (r.err || r.out).trim() })
        }
        ensureRenew()
        const reload = reloadNginx()
        if (!reload.ok) {
          restoreConf(bak)
          return res.status(500).json({ success: false, message: 'nginx 重载失败：' + (reload.err || reload.out).trim() })
        }
      } else if (useHttps && mode === 'custom') {
        if (!fs.existsSync(CERT_FILE) || !fs.existsSync(KEY_FILE)) {
          restoreConf(bak)
          return res.status(400).json({ success: false, message: '自定义证书不存在，请先上传证书和私钥' })
        }
        const applied = applyConf(customHttpsConf(domainText, port))
        if (!applied.ok) return res.status(500).json({ success: false, message: applied.err })
      } else {
        const applied = applyConf(httpConf(domainText, port))
        if (!applied.ok) return res.status(500).json({ success: false, message: applied.err })
      }

      const base = (useHttps ? 'https://' : 'http://') + primary
      config.dbSet('BASE_URL', base)
      writeEnv('BASE_URL', base)
      addSysLog('修改域名与证书', domains.join(','), 'HTTPS=' + (useHttps ? '开启/' + mode : '关闭'), req.admin.username, req.ip)
      res.json({ success: true, message: '域名已更新，nginx 已重载', data: { domain: primary, domains, base, https: useHttps, certMode: useHttps ? mode : 'none' } })
    } catch (e) {
      if (bak) restoreConf(bak)
      res.status(400).json({ success: false, message: e.message })
    }
  })

  const certUpload = ctx.multer({ dest: UPLOAD_TMP, limits: { fileSize: 5 * 1024 * 1024 } }).fields([
    { name: 'cert', maxCount: 1 }, { name: 'key', maxCount: 1 }
  ])

  router.post('/api/admin/domain/cert/upload', ...roleGate('admin'), certUpload, (req, res) => {
    const files = req.files || {}
    const certTmp = files.cert && files.cert[0] && files.cert[0].path
    const keyTmp = files.key && files.key[0] && files.key[0].path
    let bakConf = ''
    let bakCert = ''
    let bakKey = ''
    try {
      if (!certTmp || !keyTmp) return res.status(400).json({ success: false, message: '请同时选择证书和私钥文件' })
      const certCheck = run('openssl', ['x509', '-in', certTmp, '-noout', '-dates', '-subject'])
      if (!certCheck.ok) return res.status(400).json({ success: false, message: '证书文件无效' })
      const keyCheck = run('openssl', ['pkey', '-in', keyTmp, '-noout', '-check'])
      if (!keyCheck.ok) return res.status(400).json({ success: false, message: '私钥文件无效' })
      const ch = pubHash(certTmp, true)
      const kh = pubHash(keyTmp, false)
      if (!ch || !kh || ch !== kh) return res.status(400).json({ success: false, message: '证书与私钥不匹配' })

      fs.mkdirSync(CERT_DIR, { recursive: true })
      const stamp = Date.now()
      if (fs.existsSync(CERT_FILE)) { bakCert = CERT_FILE + '.bak-' + stamp; fs.copyFileSync(CERT_FILE, bakCert) }
      if (fs.existsSync(KEY_FILE)) { bakKey = KEY_FILE + '.bak-' + stamp; fs.copyFileSync(KEY_FILE, bakKey) }
      fs.copyFileSync(certTmp, CERT_FILE)
      fs.copyFileSync(keyTmp, KEY_FILE)
      fs.chmodSync(CERT_FILE, 0o644)
      fs.chmodSync(KEY_FILE, 0o600)

      const domainText = currentDomains(req).list.join(' ')
      if (!domainText) throw new Error('请先设置访问域名，再上传证书')
      bakConf = backupConf()
      const applied = applyConf(customHttpsConf(domainText, getPort()))
      if (!applied.ok) throw new Error(applied.err)

      addSysLog('上传SSL证书', domainText, '自定义证书已更新', req.admin.username, req.ip)
      res.json({ success: true, message: '证书已上传并生效', data: { certExpiry: certExpiry(CERT_FILE) } })
    } catch (e) {
      try {
        if (bakCert) fs.copyFileSync(bakCert, CERT_FILE)
        else if (fs.existsSync(CERT_FILE)) fs.unlinkSync(CERT_FILE)
        if (bakKey) fs.copyFileSync(bakKey, KEY_FILE)
        else if (fs.existsSync(KEY_FILE)) fs.unlinkSync(KEY_FILE)
        if (bakConf) restoreConf(bakConf)
      } catch (_) { /* ignore */ }
      res.status(500).json({ success: false, message: e.message })
    } finally {
      try { if (certTmp) fs.unlinkSync(certTmp) } catch (_) {}
      try { if (keyTmp) fs.unlinkSync(keyTmp) } catch (_) {}
    }
  })

  router.post('/api/admin/domain/renew', ...roleGate('admin'), (req, res) => {
    try {
      const info = confInfo()
      if (info.mode !== 'letsencrypt') return res.status(400).json({ success: false, message: '当前使用自定义证书，请直接上传新证书完成更新' })
      if (!hasCmd('certbot')) return res.status(400).json({ success: false, message: 'certbot 未安装' })
      const force = !!(req.body && req.body.force)
      const args = ['renew', '--nginx', '--non-interactive']
      if (force) args.push('--force-renewal')
      const r = run('certbot', args, { timeout: 180000 })
      if (!r.ok) return res.status(500).json({ success: false, message: '续期失败：' + (r.err || r.out).trim() })
      const reload = reloadNginx()
      if (!reload.ok) return res.status(500).json({ success: false, message: 'nginx 重载失败：' + (reload.err || reload.out).trim() })
      addSysLog('续期SSL证书', currentDomains(req).primary, force ? '强制续期' : '常规续期', req.admin.username, req.ip)
      res.json({ success: true, message: '证书续期完成', data: { certExpiry: certExpiry(info.sslCert) } })
    } catch (e) {
      res.status(500).json({ success: false, message: e.message })
    }
  })

  return router
}
