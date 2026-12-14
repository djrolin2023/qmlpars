// 系统在线升级（GitHub 为主、Gitee 为备用）
// 升级策略：
//   1) 检测：git fetch 主远端 -> 比对本地 HEAD 与 origin/main 的落后提交数；
//      安装目录没有 .git（用源码包/install.sh 安装）时，改为比对远端 version.json 的版本号
//   2) 升级：有 .git 时走 git stash -> pull -> stash pop；
//      没有 .git 时下载远端源码归档包覆盖代码（自动排除 data / uploads / .env 等运行数据）
//   3) 两种方式都会 npm install 后重启进程
// 所有命令以参数数组方式调用（execFileSync），避免 shell 注入；接口需管理员鉴权。
module.exports = function (ctx) {
  const fs = require('fs')
  const os = require('os')
  const path = require('path')
  const { execFileSync } = require('child_process')
  const { router, roleGate } = ctx
  const { DB_PATH } = require('./common')

  const ROOT = __dirname.replace(/[/\\]routes$/, '')
  const VERSION_FILE = path.join(ROOT, 'version.json')
  const BACKUP_DIR = path.join(ROOT, 'web', 'backup')

  // 升级前自动做一次数据库快照（仅兜底，不加密），存放到 backup/auto-<时间戳>/
  function autoBackupDb() {
    try {
      if (!fs.existsSync(DB_PATH)) return
      fs.mkdirSync(BACKUP_DIR, { recursive: true })
      const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
      const dest = path.join(BACKUP_DIR, 'auto-' + ts)
      fs.mkdirSync(dest, { recursive: true })
      for (const f of [DB_PATH, DB_PATH + '-shm', DB_PATH + '-wal']) {
        if (fs.existsSync(f)) fs.copyFileSync(f, path.join(dest, path.basename(f)))
      }
      // 只保留最近 5 份升级快照，避免长期占用磁盘
      try {
        const dirs = fs.readdirSync(BACKUP_DIR).filter(d => /^auto-/.test(d)).sort()
        while (dirs.length > 5) {
          fs.rmSync(path.join(BACKUP_DIR, dirs.shift()), { recursive: true, force: true })
        }
      } catch (_) {}
      console.log('[qmlpars] 升级前自动快照已生成: ' + dest)
    } catch (e) {
      console.error('[qmlpars] 升级前自动快照失败（不阻断升级）:', e.message)
    }
  }
  const BRANCH = 'main'
  const GH_REMOTE = 'origin'        // 默认 origin = GitHub
  // 统一使用 HTTPS：源码包安装的服务器通常没有 SSH 私钥，用 git@ 地址必然失败
  const GH_URL = 'https://github.com/djrolin2023/qmlpars.git'
  const GITEE_REMOTE = 'gitee'
  const GITEE_URL = 'https://gitee.com/dj_rolin/qmlpars.git'
  // 无 git 仓库时的兜底：远端版本号 + 源码归档包
  const VERSION_URLS = {
    gitee: 'https://gitee.com/dj_rolin/qmlpars/raw/main/version.json',
    github: 'https://raw.githubusercontent.com/djrolin2023/qmlpars/main/version.json'
  }
  const ARCHIVE_URLS = {
    gitee: 'https://gitee.com/dj_rolin/qmlpars/repository/archive/main.tar.gz',
    github: 'https://github.com/djrolin2023/qmlpars/archive/refs/heads/main.tar.gz'
  }

  function readLocalVersion() {
    try {
      const j = JSON.parse(fs.readFileSync(VERSION_FILE, 'utf8'))
      return { version: j.version || '', updatedAt: j.updatedAt || '' }
    } catch (e) {
      return { version: '', updatedAt: '' }
    }
  }

  function runGit(args, timeout = 60000) {
    return execFileSync('git', args, { cwd: ROOT, timeout, stdio: ['ignore', 'pipe', 'pipe'] })
      .toString()
      .trim()
  }

  // 确保存在可用的远端（主用 origin，不可达则追加 gitee 备用）；
  // 若远端是旧脚本写入的 git@ SSH 地址，统一改回 HTTPS，避免没有密钥的机器永远拉不动
  function ensureRemotes() {
    let remotes = ''
    try { remotes = runGit(['remote']) } catch (e) { remotes = '' }
    const list = remotes.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
    if (!list.includes(GH_REMOTE)) {
      // origin 不存在则补上 GitHub
      try { runGit(['remote', 'add', GH_REMOTE, GH_URL]) } catch (e) {}
    }
    if (!list.includes(GITEE_REMOTE)) {
      try { runGit(['remote', 'add', GITEE_REMOTE, GITEE_URL]) } catch (e) {}
    }
    for (const [name, url] of [[GH_REMOTE, GH_URL], [GITEE_REMOTE, GITEE_URL]]) {
      try {
        const cur = runGit(['remote', 'get-url', name])
        if (cur && /^git@/.test(cur)) runGit(['remote', 'set-url', name, url])
      } catch (e) {}
    }
  }

  // 依次尝试 fetch 某个远端，成功返回该远端名
  function tryFetch(remote) {
    try {
      runGit(['fetch', remote, BRANCH], 60000)
      return remote
    } catch (e) {
      return null
    }
  }

  // 将前端传入的 source 映射到 git 远端名；'gitee' -> gitee 远端，其余 -> github(origin)
  function resolveRemote(source) {
    return (source === 'gitee') ? GITEE_REMOTE : GH_REMOTE
  }
  // 远端名 -> 展示标签
  function remoteLabel(remote) {
    return remote === GITEE_REMOTE ? 'Gitee' : (remote === GH_REMOTE ? 'GitHub' : remote)
  }

  // 取远端最新提交日期（用于显示"最后更新于"）
  function remoteCommitDate(remote) {
    try { return runGit(['log', remote + '/' + BRANCH, '-1', '--pretty=%ci']) } catch (e) { return '' }
  }

  function behindCount(remote) {
    try {
      const out = runGit(['rev-list', 'HEAD..' + remote + '/' + BRANCH, '--count'])
      return parseInt(out, 10) || 0
    } catch (e) {
      return 0
    }
  }

  // 安装目录是否是 git 工作副本（install.sh 用源码包安装时没有 .git）
  function isGitRepo() {
    try { return fs.statSync(path.join(ROOT, '.git')).isDirectory() } catch (e) { return false }
  }

  // 版本号比较：a>b 返回 1，相等 0，a<b 返回 -1
  function cmpVersion(a, b) {
    const pa = String(a || '').split('.').map(n => parseInt(n, 10) || 0)
    const pb = String(b || '').split('.').map(n => parseInt(n, 10) || 0)
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] || 0) - (pb[i] || 0)
      if (d) return d > 0 ? 1 : -1
    }
    return 0
  }

  // 读取远端 version.json（无需 git，走 HTTPS），用于无 .git 或 fetch 失败时判断版本
  async function fetchRemoteVersion(source) {
    const key = source === 'gitee' ? 'gitee' : 'github'
    const r = await fetch(VERSION_URLS[key], { signal: AbortSignal.timeout(15000) })
    if (!r.ok) throw new Error('HTTP ' + r.status)
    const j = await r.json()
    return { version: j.version || '', updatedAt: j.updatedAt || '' }
  }

  // ---------- 检测是否有更新 ----------
  router.get('/api/admin/upgrade/check', ...roleGate('admin'), async (req, res) => {
    const local = readLocalVersion()
    const source = req.query.source === 'gitee' ? 'gitee' : 'github'
    const wantRemote = resolveRemote(source)
    let result = {
      success: true,
      current: local.version,
      updatedAt: local.updatedAt,
      hasUpdate: false,
      behind: 0,
      latest: local.version,
      notes: '',
      remote: remoteLabel(wantRemote),
      reachable: true,
      method: isGitRepo() ? 'git' : 'archive',
      checkedAt: new Date().toISOString()
    }

    // 1) 远端版本号（HTTPS，无需 git；网络不通则标记不可达）
    let remoteVer = null
    try {
      remoteVer = await fetchRemoteVersion(source)
    } catch (e) {
      result.reachable = false
      result.error = '无法连接 ' + remoteLabel(wantRemote) + '：' + e.message
    }

    // 2) git 工作副本：再比对落后提交数（能拿到更精确的“落后 N 个提交”）
    if (result.method === 'git') {
      try {
        ensureRemotes()
        const remote = tryFetch(wantRemote)
        if (remote) {
          result.behind = behindCount(remote)
          result.remote = remoteLabel(remote)
        }
      } catch (e) { /* 拉取失败不影响按版本号判断 */ }
    }

    if (remoteVer && remoteVer.version) {
      result.latest = remoteVer.version
      result.hasUpdate = result.behind > 0 || cmpVersion(remoteVer.version, local.version) > 0
      result.notes = '乾明车辆识别系统 V' + remoteVer.version +
        (remoteVer.updatedAt ? '\n最后更新于 ' + remoteVer.updatedAt : '')
      result.method = result.method === 'git' ? 'git' : 'archive'
    } else if (!result.hasUpdate) {
      result.notes = '暂时无法获取远端版本信息，请检查服务器能否访问 Gitee / GitHub'
    }
    if (!result.hasUpdate && result.reachable) result.notes = result.notes || '已是最新版本'
    res.json(result)
  })

  // ---------- 执行升级 ----------
  // 无 git 仓库（源码包安装）时的升级：下载远端源码归档包，覆盖代码但保留运行数据
  async function archiveUpgrade(source, local) {
    const key = source === 'gitee' ? 'gitee' : 'github'
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qmlpars-upgrade-'))
    try {
      // 1) 下载源码归档
      const tarFile = path.join(tmp, 'src.tar.gz')
      const r = await fetch(ARCHIVE_URLS[key], { signal: AbortSignal.timeout(180000) })
      if (!r.ok) throw new Error('下载源码包失败：HTTP ' + r.status)
      fs.writeFileSync(tarFile, Buffer.from(await r.arrayBuffer()))

      // 2) 解压并定位真实源码根目录（归档包通常带一层 qmlpars-main/）
      const outDir = path.join(tmp, 'src')
      fs.mkdirSync(outDir, { recursive: true })
      execFileSync('tar', ['xzf', tarFile, '-C', outDir], { timeout: 120000 })
      let inner = outDir
      if (!fs.existsSync(path.join(inner, 'index.js'))) {
        const sub = fs.readdirSync(outDir).map(n => path.join(outDir, n))
          .find(d => fs.existsSync(path.join(d, 'index.js')))
        if (!sub) throw new Error('源码包结构异常：未找到 index.js')
        inner = sub
      }

      // 3) 升级前自动快照数据库
      autoBackupDb()

      // 4) 覆盖代码到安装目录：排除数据库/上传图片/.env 等运行数据
      const stage = path.join(tmp, 'stage.tar.gz')
      execFileSync('tar', [
        'czf', stage, '-C', inner,
        '--exclude=./data', '--exclude=./uploads', '--exclude=./node_modules',
        '--exclude=./.env', '--exclude=./logs', '--exclude=./web/backup', '.'
      ], { timeout: 120000 })
      execFileSync('tar', ['xzf', stage, '-C', ROOT], { timeout: 120000 })

      // 5) 依赖可能有变化，重装一次（失败不阻断重启）
      try {
        execFileSync('npm', ['install', '--omit=dev', '--no-audit', '--no-fund'],
          { cwd: ROOT, timeout: 300000, stdio: 'ignore' })
      } catch (e) { /* npm 安装失败不阻断重启 */ }

      const now = readLocalVersion()
      if (local.version && cmpVersion(now.version, local.version) <= 0) {
        throw new Error('源码包版本未变化（' + now.version + '），请稍后重试')
      }
      return now
    } finally {
      try { fs.rmSync(tmp, { recursive: true, force: true }) } catch (e) {}
    }
  }

  router.post('/api/admin/upgrade/do', ...roleGate('admin'), async (req, res) => {
    const source = (req.body && req.body.source) === 'gitee' ? 'gitee' : 'github'
    const wantRemote = resolveRemote(source)
    const local = readLocalVersion()

    // 没有 .git：源码包安装，按“下载归档包覆盖代码”的方式升级
    if (!isGitRepo()) {
      try {
        const remote = await fetchRemoteVersion(source).catch(() => null)
        if (remote && remote.version && cmpVersion(remote.version, local.version) <= 0) {
          return res.json({ success: true, message: '已经是最新版本（' + local.version + '），无需升级', restarted: false })
        }
        const ver = await archiveUpgrade(source, local)
        res.json({
          success: true,
          message: '升级完成（' + local.version + ' → ' + ver.version + '），系统将在数秒后自动重启，请刷新重新登录',
          restarted: true
        })
        setTimeout(() => { try { process.exit(0) } catch (e) {} }, 1500)
      } catch (e) {
        res.status(500).json({ success: false, message: '升级失败：' + e.message })
      }
      return
    }

    // 有 .git：走原有 stash + pull 流程
    try {
      ensureRemotes()
      const remote = tryFetch(wantRemote)
      if (!remote) {
        return res.status(502).json({ success: false, message: '无法连接所选的 ' + remoteLabel(wantRemote) + '，请检查服务器网络后重试，或改用另一来源' })
      }
      const behind = behindCount(remote)
      const remoteVer = await fetchRemoteVersion(source).catch(() => null)
      const newerByVersion = remoteVer && remoteVer.version && cmpVersion(remoteVer.version, local.version) > 0
      if (behind <= 0 && !newerByVersion) {
        return res.json({ success: true, message: '已经是最新版本，无需升级', restarted: false })
      }

      // 0) 升级前自动快照数据库（兜底，防升级异常导致数据丢失）
      autoBackupDb()

      // 1) 暂存本地未提交改动（保护管理员在本机改过的文件）
      let stashed = false
      try {
        const status = runGit(['status', '--porcelain'])
        if (status.trim()) {
          runGit(['stash', 'push', '-m', 'qmlpars-auto-upgrade'])
          stashed = true
        }
      } catch (e) { /* 无改动或 stash 失败，继续 */ }

      // 2) 拉取远端；失败时恢复本地改动，避免改动被留在 stash 中
      try {
        runGit(['pull', remote, BRANCH], 120000)
      } catch (e) {
        if (stashed) { try { runGit(['stash', 'pop'], 30000) } catch (_) {} }
        throw new Error('拉取远端失败，已恢复本地改动：' + e.message)
      }

      // 3) 恢复本地改动（冲突则保留 stash 并提示人工处理）
      if (stashed) {
        try {
          runGit(['stash', 'pop'], 30000)
        } catch (e) {
          // 冲突：保留 stash，避免覆盖远端更新；记录提示
          return res.json({
            success: true,
            message: '代码已更新，但本地改动与更新存在冲突，已保留在 git stash 中，请手动处理（git stash pop）后重启服务。',
            restarted: false
          })
        }
      }

      // 4) 依赖变更（失败不致命，继续执行）
      try { runGit(['show', remote + '/' + BRANCH + ':package.json'], 120000); } catch (e) {}
      try {
        execFileSync('npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], { cwd: ROOT, timeout: 180000, stdio: 'ignore' })
      } catch (e) { /* npm 安装失败不阻断重启 */ }

      // 5) 同步 version.json 中的更新时间（用远端最新提交时间）
      try {
        const infoDate = remoteCommitDate(remote)
        const j = JSON.parse(fs.readFileSync(VERSION_FILE, 'utf8'))
        if (infoDate) {
          j.updatedAt = infoDate.slice(0, 10)
          fs.writeFileSync(VERSION_FILE, JSON.stringify(j, null, 2))
        }
      } catch (e) {}

      // 6) 返回成功并退出进程，由 pm2 / 守护进程自动重启
      res.json({ success: true, message: '升级完成，系统将在数秒后自动重启，请刷新重新登录', restarted: true })
      setTimeout(() => { try { process.exit(0) } catch (e) {} }, 1500)
    } catch (e) {
      res.status(500).json({ success: false, message: '升级失败：' + e.message })
    }
  })

  return router
}
