#!/usr/bin/env node
// 迁移包导入：把后台「打包迁移」生成的 qmlpars-migrate-*.zip 导入安装目录
// 用法：
//   node scripts/import-backup.js --zip <迁移包.zip> [--password <密码>] [--src <项目目录>]
// 文件结构（与 routes/backup.js 保持一致）：
//   zip：data/backup.bin + uploads/**
//   bin："QMBK01" + 版本(1) + 标志(bit0=加密) + [salt16 + iv12 + tag16] + payload(tar.gz)
//   payload：vehicles.db
'use strict'

const fs = require('fs')
const os = require('os')
const path = require('path')
const crypto = require('crypto')
const { execFileSync } = require('child_process')

const BACKUP_MAGIC = Buffer.from('QMBK01', 'ascii')

function die(msg) {
  throw new Error(msg)
}

function parseArgs(argv) {
  const out = { zip: '', password: '', src: path.join(__dirname, '..') }
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--zip') out.zip = argv[++i] || ''
    else if (a === '--password') out.password = argv[++i] || ''
    else if (a === '--src') out.src = argv[++i] || ''
    else die('未知参数：' + a)
  }
  if (!out.zip) die('缺少 --zip 参数')
  out.zip = path.resolve(out.zip)
  out.src = path.resolve(out.src)
  if (!fs.existsSync(out.zip)) die('迁移包不存在：' + out.zip)
  if (!fs.existsSync(path.join(out.src, 'index.js'))) die('安装目录无效（缺少 index.js）：' + out.src)
  return out
}

function assertSafeMember(name, kind) {
  const n = String(name || '').replace(/^\.\//, '')
  if (!n || n.startsWith('/') || /^[A-Za-z]:[\\/]/.test(n) || n.split('/').some(seg => seg === '..' || seg === '.')) {
    die(kind + '包含不安全的路径，已拒绝解压')
  }
  return n
}

function extractZip(zip, dest, password) {
  let list
  try {
    list = execFileSync('unzip', ['-Z', '-1', zip], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (e) {
    die('无法读取迁移包（需要 unzip 命令）：' + String(e.stderr || e.message).trim())
  }
  for (const m of String(list || '').split(/\r?\n/).filter(Boolean)) assertSafeMember(m, '迁移包')
  const args = []
  if (password) args.push('-P', password)
  args.push('-q', '-o', zip, '-d', dest)
  try {
    execFileSync('unzip', args, { stdio: 'pipe' })
  } catch (e) {
    die('迁移包解压失败：密码错误或文件损坏')
  }
}

function extractTar(tgzPath, dest) {
  let list
  try {
    list = execFileSync('tar', ['-tzf', tgzPath], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (e) {
    die('备份数据无法读取：' + String(e.stderr || e.message).trim())
  }
  for (const m of String(list || '').split(/\r?\n/).filter(Boolean)) assertSafeMember(m, '备份包')
  execFileSync('tar', ['-xzf', tgzPath, '-C', dest, '--no-same-owner'], { stdio: 'pipe' })
}

function parseBinFile(buf, password) {
  if (buf.length < 8 || !buf.subarray(0, 6).equals(BACKUP_MAGIC)) die('不是有效的 qmlpars 备份文件')
  if (buf[6] !== 1) die('不支持的备份文件版本')
  if (buf[7] & 1) {
    if (buf.length < 52) die('备份文件已损坏（头部不完整）')
    if (!password) die('该备份已加密，请输入备份密码')
    const key = crypto.scryptSync(password, buf.subarray(8, 24), 32)
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(24, 36))
      decipher.setAuthTag(buf.subarray(36, 52))
      return Buffer.concat([decipher.update(buf.subarray(52)), decipher.final()])
    } catch (e) {
      die('密码错误或备份文件已损坏')
    }
  }
  return buf.subarray(8)
}

function validateDb(dbPath) {
  let DatabaseSync
  try {
    ({ DatabaseSync } = require('node:sqlite'))
  } catch (e) {
    die('当前 Node 不支持 node:sqlite（需要 >= 22.5）')
  }
  let db = null
  try {
    db = new DatabaseSync(dbPath)
    const row = db.prepare('SELECT COUNT(*) AS n FROM vehicles').get()
    return Number((row && row.n) || 0)
  } catch (e) {
    die('备份数据库校验失败：' + e.message)
  } finally {
    try { if (db) db.close() } catch (_) {}
  }
}

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true })
  let count = 0
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name)
    const d = path.join(dest, entry.name)
    if (entry.isDirectory()) count += copyDirRecursive(s, d)
    else if (entry.isFile()) { fs.copyFileSync(s, d); count++ }
  }
  return count
}

// 合并迁移包内的 config.env：只迁移 OCR 相关配置；
// 端口/管理员/路径等机器相关项（含 JAVA_HOME、ANDROID_*）一律保留本机
function mergeConfigEnv(srcDir, envFile) {
  const importable = /^(BAIDU_|TENCENT_|ALIYUN_|HUAWEI_|CUSTOM_OCR_)/
  const extra = new Set(['OCR_PROVIDER'])
  const incoming = new Map()
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line)
    if (!m || !(importable.test(m[1]) || extra.has(m[1]))) continue
    incoming.set(m[1], m[2])
  }
  if (!incoming.size) return 0
  const envPath = path.join(srcDir, '.env')
  const orig = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8').split(/\r?\n/) : []
  const written = new Set()
  const out = orig.map(line => {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line)
    if (!m || !incoming.has(m[1]) || written.has(m[1])) return line
    written.add(m[1])
    return `${m[1]}=${incoming.get(m[1])}`
  })
  while (out.length && out[out.length - 1] === '') out.pop()
  for (const [k, v] of incoming) {
    if (!written.has(k)) out.push(`${k}=${v}`)
  }
  fs.writeFileSync(envPath, out.join('\n').replace(/\n*$/, '\n'))
  return incoming.size
}

function main() {
  const args = parseArgs(process.argv)
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'qmlpars-import-'))
  const zipWork = path.join(work, 'zip')
  const tarWork = path.join(work, 'tar')
  fs.mkdirSync(zipWork, { recursive: true })
  fs.mkdirSync(tarWork, { recursive: true })
  try {
    extractZip(args.zip, zipWork, args.password)
    const innerBin = path.join(zipWork, 'data', 'backup.bin')
    if (!fs.existsSync(innerBin)) die('迁移包内容不完整：缺少 data/backup.bin')

    const tgz = parseBinFile(fs.readFileSync(innerBin), args.password)
    const tgzPath = path.join(work, 'payload.tar.gz')
    fs.writeFileSync(tgzPath, tgz)
    extractTar(tgzPath, tarWork)

    const newDb = path.join(tarWork, 'vehicles.db')
    if (!fs.existsSync(newDb)) die('备份内容不完整：缺少 vehicles.db')
    const vehicleCount = validateDb(newDb)

    const srcData = path.join(args.src, 'data')
    const srcUploads = path.join(args.src, 'uploads')
    const dbPath = path.join(srcData, 'vehicles.db')

    // 旧数据移入 data/import-trash-*，便于回滚，不直接删除
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
    const trash = path.join(srcData, 'import-trash-' + stamp)
    fs.mkdirSync(trash, { recursive: true })
    let movedDb = false
    for (const suffix of ['', '-wal', '-shm']) {
      const p = dbPath + suffix
      if (fs.existsSync(p)) {
        fs.renameSync(p, path.join(trash, 'vehicles.db' + suffix))
        movedDb = true
      }
    }
    fs.copyFileSync(newDb, dbPath)
    try { fs.chmodSync(dbPath, 0o644) } catch (_) {}

    const zipUploads = path.join(zipWork, 'uploads')
    let imageCount = 0
    if (fs.existsSync(zipUploads)) {
      if (fs.existsSync(srcUploads)) fs.renameSync(srcUploads, path.join(trash, 'uploads'))
      imageCount = copyDirRecursive(zipUploads, srcUploads)
    }

    // 整机迁移包：合并 config.env（保留本机端口/管理员，恢复 OCR 等配置）
    let configKeys = 0
    const cfgFile = [path.join(zipWork, 'config.env'), path.join(zipWork, '.env')].find(p => fs.existsSync(p))
    if (cfgFile) configKeys = mergeConfigEnv(args.src, cfgFile)

    console.log('迁移包导入成功：车辆 ' + vehicleCount + ' 条，图片 ' + imageCount + ' 个文件' +
      (configKeys ? '，配置项 ' + configKeys + ' 个' : ''))
    if (movedDb || imageCount || fs.existsSync(path.join(trash, 'uploads'))) {
      console.log('旧数据已备份到：' + trash)
    } else {
      try { fs.rmSync(trash, { recursive: true, force: true }) } catch (_) {}
    }
  } finally {
    try { fs.rmSync(work, { recursive: true, force: true }) } catch (_) {}
  }
}

try {
  main()
} catch (e) {
  console.error('!! 迁移包导入失败：' + e.message)
  process.exit(1)
}
