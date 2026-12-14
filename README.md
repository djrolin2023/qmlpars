# 车辆识别管理系统

基于自建后端的小区/校园内部车辆车牌识别系统。门卫（或值班员）在浏览器/微信中打开识别页，对准车牌即可自动识别并显示是否为内部车辆；管理员在后台维护车辆白名单、查看识别记录、管理账号与系统设置，并可将识别页一键打包成安卓 APP 安装到门卫设备上。

---

## 功能模块

| 模块 | 路径 | 说明 |
| --- | --- | --- |
| 识别端（H5） | `/cpsb/` | 门卫使用。摄像头实时扫描车牌，或手动输入查询；识别成功语音播报，内部车高亮提示。 |
| 管理后台 | `/admin/` | 管理员使用。车辆管理、识别记录、在场车辆、黑白名单、用户管理、系统设置、数据备份、在线升级、APP 打包与扫码分发。 |
| 安卓 APP 打包 | 后台「APP 打包」 | 填写服务器地址、应用名、包名，后端自动生成安卓安装包（Capacitor 套壳），并提供二维码扫码下载。 |

页面静态资源统一放在 `static/` 目录（`images/`、`sound/`），前端通过 `/static/...` 绝对路径引用，**识别端不使用自身目录下的本地 `images`/`sound` 文件夹**。

---

## 技术栈

- **运行时**：Node.js（建议 22+，使用内置 `node:sqlite`）
- **后端**：Express + `node:sqlite`（SQLite 数据库）
- **OCR 识别**：百度 / 腾讯车牌识别 API（后台可配置，支持双引擎）
- **前端**：原生 HTML/CSS/JS，无构建步骤
- **APP 打包**：Capacitor + Android（Gradle 构建，自动生成图标与启动图）
- **进程管理**：`install.sh` 自动完成服务注册与守护（开机自启、异常自动拉起），也可用 `bash start.sh` 手动启动

---

## 目录结构

```
.
├── index.js              # 服务入口，注册路由与静态资源
├── config.js             # 配置入口（合并 core / ocr / ai）
├── config/               # 配置分模块（core / ocr / ai，均支持数据库即时生效）
├── db.js                 # SQLite 连接与表初始化
├── auth.js               # 密码哈希工具
├── ocr.js / plate.js     # 车牌识别与车牌归一化
├── ai/                   # 可插拔 AI 模块：质检 / 预处理 / 助手 / 属性识别
├── routes/               # 各业务路由
│   ├── public.js         # 公开接口：识别、查询、登录、公开设置
│   ├── admin.js          # 后台接口：车辆、记录、用户、设置、上传
│   ├── backup.js         # 数据备份与恢复
│   ├── upgrade.js        # 在线升级（git pull / 源码包覆盖 + 重启）
│   └── buildapp.js       # 安卓 APP 打包
├── web/                  # 前端页面
│   ├── h5/               # 识别端 H5（对外路径 /cpsb）
│   ├── Android/          # 安卓 APP 页面源（buildapp.js 打包时复制）
│   ├── admin/            # 管理后台
│   └── index.html        # 入口引导页
├── static/               # 全局静态资源（images、sound、favicon、logo）
├── app/                  # APP 配置源（app-config.js 占位，打包时覆盖）
├── android-app/          # Capacitor 安卓工程（打包产物目录）
├── data/                 # SQLite 数据库与上传图片（运行时生成）
├── install.sh            # 部署初始化脚本
└── start.sh              # 启动 / 重启服务（干净环境）
```

---

## 安装与部署

### 1. 一键安装（全新系统）

在全新系统上以 **root** 执行（脚本自动判断 curl / wget，一行命令完成）。

**Gitee（推荐）**

```bash
if command -v curl >/dev/null 2>&1; then
  curl -fsSL -o install.sh https://gitee.com/dj_rolin/qmlpars/raw/main/install.sh
else
  wget -O install.sh https://gitee.com/dj_rolin/qmlpars/raw/main/install.sh
fi
bash install.sh
```

**GitHub**

```bash
if command -v curl >/dev/null 2>&1; then
  curl -fsSL -o install.sh https://raw.githubusercontent.com/djrolin2023/qmlpars/main/install.sh
else
  wget -O install.sh https://raw.githubusercontent.com/djrolin2023/qmlpars/main/install.sh
fi
bash install.sh
```

也可以不落地直接运行（Gitee）：

```bash
bash <(curl -fsSL https://gitee.com/dj_rolin/qmlpars/raw/main/install.sh)
```

> **系统里连 wget / curl 都没有？** 精简版 Debian / Ubuntu / 容器镜像常见，先装一个再跑上面的命令：
>
> ```bash
> apt-get update && apt-get install -y curl ca-certificates   # Debian / Ubuntu
> # dnf install -y curl                                       # CentOS / RHEL / Rocky / Alma
> # apk add curl                                              # Alpine
> ```

安装脚本自己会补齐其余环境，**不需要预先准备**任何东西：

- 缺少 `curl` / `wget` / `unzip` 时自动安装；软件源索引为空时先 `apt-get update` 再装
- `git` 只在源码包下载失败、需要 clone 回退时才安装，全新系统不必先等它装完
- Debian 12 / Ubuntu 的软件源自动换成国内镜像（清华 / 阿里云），换源失败自动回退官方源
- 自动安装 Node.js ≥ 22.5（NodeSource 源失败时回退下载官方二进制包）
- 自动安装 npm 依赖（失败自动补装 g++ / make / python3 / libvips 后重试）并配置服务守护
- 安装目录是挂载点（Docker bind mount 等）时只清空内容，不会报 `Device or resource busy`
- 结束前自动做健康检查（访问 `http://127.0.0.1:端口/`），服务没起来会直接报错并给出排查命令，不会“假成功”
- 非 root 执行、端口被占用、Node 版本过低等情况会给出明确中文提示

`install.sh` 还会初始化数据库、设置管理员密码并启动服务。脚本**不再询问域名，也不配置 nginx / HTTPS 证书**，支持 Debian、Ubuntu、CentOS 等标准发行版；没有包管理器的精简系统也可执行，但需先自行安装 Node.js ≥ 22.5（缺失依赖会给出提示）。

- 交互安装：先选择「全新使用 / 导入原数据」，再设置安装目录（可用 `QMLPARS_HOME` 预设）、内部端口、管理员密码。
- 非交互安装：使用默认端口 `7081` 和默认密码 `admin123456`；可用 `QMLPARS_INSTALL_MODE=fresh|migrate` 指定安装模式。
- 迁移旧服务器：把后台「备份与恢复 → 打包迁移」生成的 `qmlpars-migrate-*.zip` 放到 `install.sh` 同目录，
  脚本会自动导入数据库与上传图片；加密包会提示输入密码（非交互安装用 `QMLPARS_BACKUP_PASSWORD` 传入）。
  设置密码时迁移包还会包含 `.env`（OCR 密钥等配置），安装时自动合并，保留新机的端口与管理员密码。
- 源码获取：优先 Gitee `main` 归档，失败切 GitHub 归档，再失败回退 `git clone`，不依赖 Release 包。
- 安装结束会打印本机 IP + 端口形式的引导页、前台识别页和后台管理地址，以及管理员账号。

### 2. 配置对外访问

安装脚本只保证服务本体可用。对外域名、反向代理和 HTTPS 证书请按需配置：

- 系统地址：登录后台「系统设置」填写 `BASE_URL`，APP 打包页会自动读取它作为服务器地址。
- 反向代理 / HTTPS：使用后台「域名证书」面板，或 Nginx、Cloudflare Tunnel 等外部反向代理。

### 3. 启动服务

```bash
bash start.sh
```

`start.sh` 会以干净环境（`unset LD_LIBRARY_PATH`）启动服务，避免系统库污染导致 Node 崩溃。服务默认监听 **7081** 端口；如需域名访问 80/443，请按上节配置反向代理。

常用命令：

```bash
bash start.sh   # 启动服务（已在运行则跳过）
qm              # 控制面板：查看状态 / 日志、重启服务、改端口、改密码
```

> 注意：本环境若直接执行 `node index.js` 可能因 `LD_LIBRARY_PATH` 指向错误 `libstdc++` 而报
> `GLIBCXX_3.4.xx not found`。请始终使用 `bash start.sh`，或在命令前加 `env -u LD_LIBRARY_PATH`。

### 4. 已有 Web 服务环境的安装

如果机器上已经装了 nginx、MySQL、PHP 或其他 Node 服务，不需要重装系统，按下面方式部署即可。

1. 先确认内部端口未被占用，例如 `7081`：

   ```bash
   ss -ltnp | grep 7081
   ```

2. 把项目上传到最终安装目录，例如 `/www/wwwroot/qmlpars` 或 `/docker/qmlpars`，并进入该目录执行：

   ```bash
   cd /www/wwwroot/qmlpars
   bash install.sh --no-mirror --no-android-sdk
   ```

   - `--no-mirror`：保留现有系统软件源，不修改 apt/yum/dnf 源。
   - `--no-android-sdk`：本机不打包 APK 时不装 Android SDK/JDK/Gradle。
   - 建议在**最终安装目录内**执行安装脚本，避免脚本清空目标目录。
   - 安装脚本不会再安装 nginx 或申请证书，也不会改动已有的网站配置。

3. 在现有 Web 服务里为站点添加反向代理，例如 nginx：

   ```nginx
   location / {
       proxy_pass http://127.0.0.1:7081;
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-Proto $scheme;
       proxy_set_header X-Forwarded-Host $host;
   }
   ```

4. 在现有 Web 服务里为站点配置 SSL 证书。

5. 登录后台「系统设置」填写系统地址，例如 `https://car.example.com`。APP 打包页会自动读取该地址。

6. 如本机还要打包 APK，再执行：

   ```bash
   bash install.sh --android-only
   ```

> 如果机器上已有旧版 Node 且不能升级，项目实际需要 Node `>=22.5`（`node:sqlite`）。这种情况下请单独安装 Node 22 并调整 PATH，再执行安装脚本。

### 5. Docker / docker-compose 部署（从零开始）

适合不想在宿主机装任何运行环境的情况：用 `debian:12-slim` 起容器，进容器执行同一份 `install.sh`，
代码、数据库、上传图片都放在宿主机目录里，删容器不丢数据。容器内没有开机自启机制，服务由 `start.sh` 拉起。

**前置条件**

| 项目 | 要求 |
| --- | --- |
| Docker | 宿主机已安装 Docker（`docker -v` 有输出即可），docker-compose 方式需 Docker Compose v2（`docker compose version`） |
| 端口 | 默认用宿主 `7081` → 容器 `7081`，被占用时改映射（如 `9081:7081`） |
| 磁盘 | 完整安装约 300MB（Node 运行时 + 依赖），另加你的数据库与上传图片 |
| 权限 | 执行 `docker` 的用户需在 docker 组或使用 root |

#### 方式 A：docker run

**步骤 1：宿主机建目录**

```bash
mkdir -p /docker/qmlpars
```

这个目录就是安装目录：源码、`data/vehicles.db`、`uploads/` 都在里面。

**步骤 2：启动容器**

```bash
docker run -d --name qmlpars \
  --restart unless-stopped \
  -p 7081:7081 \
  -v /docker/qmlpars:/wwwroot/qmlpars \
  --entrypoint bash \
  docker.1ms.run/library/debian:12-slim \
  -lc "if [ -f /wwwroot/qmlpars/start.sh ]; then bash /wwwroot/qmlpars/start.sh; fi; tail -f /dev/null"
```

| 参数 | 作用 |
| --- | --- |
| `-d` | 后台运行 |
| `--name qmlpars` | 容器名，后面 `docker exec` / `docker restart` 都用它 |
| `--restart unless-stopped` | 宿主机重启后自动拉起容器 |
| `-p 7081:7081` | 宿主 7081 → 容器 7081（左边被占用时改左边） |
| `-v /docker/qmlpars:/wwwroot/qmlpars` | 把宿主目录挂成容器内的安装目录，数据持久化 |
| `--entrypoint bash ... -lc "..."` | 容器启动时：已装好就先执行 `start.sh` 拉起服务，再 `tail -f /dev/null` 保持容器不退出 |

**步骤 3：进容器做首次安装**

```bash
docker exec -it qmlpars bash
apt-get update && apt-get install -y curl ca-certificates
wget -O install.sh https://gitee.com/dj_rolin/qmlpars/raw/main/install.sh && bash install.sh
```

安装向导按提示走：

1. 安装目录直接回车（保持 `/wwwroot/qmlpars`，即挂载进来的宿主目录）
2. 内部端口直接回车（默认 `7081`，与 `-p` 的容器端口一致即可）
3. 选择「全新使用」或「导入原数据（迁移包）」：迁移包需先拷到宿主 `/docker/qmlpars` 下
4. 设置管理员密码（至少 6 位）

脚本会自动补 `curl`、安装 Node.js 22 与 npm 依赖、初始化数据库、写入 `.env`、启动服务，
最后会做健康检查（访问 `http://127.0.0.1:7081/`），失败会直接报错。

**步骤 4：验证**

```bash
exit                                   # 退出容器
docker ps | grep qmlpars               # 状态应为 Up
curl -I http://127.0.0.1:7081/         # 应返回 HTTP/1.1 200
```

浏览器打开 `http://服务器IP:7081/admin`，账号 `admin`，密码是第 3 步设置的。

**步骤 5：以后重启 / 升级 / 看日志**

```bash
docker restart qmlpars                       # 重启容器（启动时自动执行 start.sh 拉起服务）
docker exec -it qmlpars qm                   # 控制面板：状态 / 日志 / 重启服务 / 改端口 / 改密码
```

升级不用进容器：后台「版本更新」→ 检查更新 → 立即升级，升级完成后服务自动重启。

#### 方式 B：docker-compose（推荐，项目名 qmlpars）

**步骤 1：写 `docker-compose.yml`**

`docker-compose.yml` 的内容只有下面这一段（**在面板/编辑器里只粘贴这段 YAML，不要带 `cat`、`EOF`、`docker compose` 等命令**，否则会报 `Implicit keys need to be on a single line` 之类的 YAML 错误）：

```yaml
name: qmlpars
services:
  qmlpars:
    image: docker.1ms.run/library/debian:12-slim
    container_name: qmlpars
    restart: unless-stopped
    ports:
      - "7081:7081"
    volumes:
      - ./:/wwwroot/qmlpars
    # 已装好就先执行 start.sh 拉起服务，然后保持容器不退出
    command: bash -lc "if [ -f /wwwroot/qmlpars/start.sh ]; then bash /wwwroot/qmlpars/start.sh; fi; tail -f /dev/null"
```

保存到 `/docker/qmlpars/docker-compose.yml`：

- 命令行：`mkdir -p /docker/qmlpars && cd /docker/qmlpars && nano docker-compose.yml`，粘贴上面的 YAML 保存
- 容器管理面板：新建项目 → 项目名 `qmlpars` → 来源选「创建 docker-compose.yml」→ 把上面 YAML 整段粘进编辑器保存

字段说明：`name` 是 compose 项目名；`./:/wwwroot/qmlpars` 表示把 compose 文件所在目录整个挂进容器，所以不需要再建 `data/` 子目录；端口/目录不同就改 `ports`、`volumes`。

**步骤 2：启动容器**

```bash
docker run -d --name qmlpars \
  --restart unless-stopped \
  -p 7081:7081 \
  -v /docker/qmlpars:/wwwroot/qmlpars \
  --entrypoint bash \
  docker.1ms.run/library/debian:12-slim \
  -lc "if [ -f /wwwroot/qmlpars/start.sh ]; then bash /wwwroot/qmlpars/start.sh; fi; tail -f /dev/null"
```

| 参数 | 作用 |
| --- | --- |
| `-d` | 后台运行 |
| `--name qmlpars` | 容器名，后面 `docker exec` / `docker restart` 都用它 |
| `--restart unless-stopped` | 宿主机重启后自动拉起容器 |
| `-p 7081:7081` | 宿主 7081 → 容器 7081（左边被占用时改左边） |
| `-v /docker/qmlpars:/wwwroot/qmlpars` | 把宿主目录挂成容器内的安装目录，数据持久化 |
| `--entrypoint bash ... -lc "..."` | 容器启动时：已装好就先执行 `start.sh` 拉起服务，再 `tail -f /dev/null` 保持容器不退出 |

**步骤 3：进容器做首次安装**

```bash
docker exec -it qmlpars bash
apt-get update && apt-get install -y curl ca-certificates
wget -O install.sh https://gitee.com/dj_rolin/qmlpars/raw/main/install.sh && bash install.sh
```

安装向导按提示走：

1. 安装目录直接回车（保持 `/wwwroot/qmlpars`，即挂载进来的宿主目录）
2. 内部端口直接回车（默认 `7081`，与 `-p` 的容器端口一致即可）
3. 选择「全新使用」或「导入原数据（迁移包）」：迁移包需先拷到宿主 `/docker/qmlpars` 下
4. 设置管理员密码（至少 6 位）

脚本会自动补 `curl`、安装 Node.js 22 与 npm 依赖、初始化数据库、写入 `.env`、启动服务，
最后会做健康检查（访问 `http://127.0.0.1:7081/`），失败会直接报错。

**步骤 4：验证**

```bash
exit                                   # 退出容器
docker ps | grep qmlpars               # 状态应为 Up
curl -I http://127.0.0.1:7081/         # 应返回 HTTP/1.1 200
```

浏览器打开 `http://服务器IP:7081/admin`，账号 `admin`，密码是第 3 步设置的。

**步骤 5：以后重启 / 升级 / 看日志**

```bash
docker restart qmlpars                       # 重启容器（启动时自动执行 start.sh 拉起服务）
docker exec -it qmlpars qm                   # 控制面板：状态 / 日志 / 重启服务 / 改端口 / 改密码
```

升级不用进容器：后台「版本更新」→ 检查更新 → 立即升级，升级完成后服务自动重启。

#### 方式 B：docker-compose（推荐，项目名 qmlpars）

**步骤 1：建目录并写 compose 文件**

```bash
mkdir -p /docker/qmlpars
cd /docker/qmlpars
cat > docker-compose.yml <<'EOF'
name: qmlpars
services:
  qmlpars:
    image: docker.1ms.run/library/debian:12-slim
    container_name: qmlpars
    restart: unless-stopped
    ports:
      - "7081:7081"
    volumes:
      - ./:/wwwroot/qmlpars
    # 已装好就先执行 start.sh 拉起服务，然后保持容器不退出
    command: bash -lc "if [ -f /wwwroot/qmlpars/start.sh ]; then bash /wwwroot/qmlpars/start.sh; fi; tail -f /dev/null"
EOF
```

- `name: qmlpars` 是 compose 项目名，`docker compose` 在该目录下执行即可识别
- `./:/wwwroot/qmlpars` 表示把 compose 文件所在目录整个挂进容器，所以这里不需要再建 `data/` 子目录
- 端口/目录不同就改 `ports` 和 `volumes`

**步骤 2：启动容器**

```bash
cd /docker/qmlpars
docker compose up -d
docker compose ps          # 状态应为 running
```

**步骤 3：进容器做首次安装**

```bash
docker exec -it qmlpars bash
apt-get update && apt-get install -y curl ca-certificates
wget -O install.sh https://gitee.com/dj_rolin/qmlpars/raw/main/install.sh && bash install.sh
exit
```

向导步骤与方式 A 的步骤 3 完全一致（安装目录回车、端口回车、选全新或迁移、设密码）。

**步骤 4：验证**

```bash
curl -I http://127.0.0.1:7081/     # 200 即正常
```

浏览器访问 `http://服务器IP:7081/admin`。

**步骤 5：日常运维**

```bash
cd /docker/qmlpars
docker compose restart      # 重启（command 会自动 start.sh 拉起服务）
docker compose down         # 停止并删除容器（宿主目录里的代码和数据不受影响）
docker compose up -d        # 重新启动
docker exec -it qmlpars qm  # 控制面板：状态 / 日志 / 重启服务
```

#### Docker 部署说明与注意事项

- **数据在哪**：`/docker/qmlpars/data/vehicles.db`（数据库）、`/docker/qmlpars/uploads/`（上传图片）、`/docker/qmlpars/.env`（端口与密钥）
- **备份与迁移**：后台「备份恢复」导出 `.bin`（仅数据）或 `.zip`（数据 + 图片）迁移包；换机器时把 zip 放到新宿主安装目录，安装向导选「导入原数据」即可
- **重装/升级不会丢数据**：清空目录时脚本会保留 `.env`、`data/`、`uploads/`、`docker-compose.yml`
- **端口冲突**：改 `-p 9081:7081` 或 compose 的 `"9081:7081"`，访问改用 `http://服务器IP:9081/admin`；后台「系统设置」里的系统地址也要填对应端口
- **域名 / HTTPS**：在宿主机用 nginx 反代到 `http://127.0.0.1:7081`，并透传 `Host`、`X-Forwarded-Proto`、`X-Forwarded-Host`；证书在宿主机配置
- **容器时区**：如需与服务器时间一致，可加 `-e TZ=Asia/Shanghai`（compose 里加在 `environment` 下）
- **不要用 `docker compose down -v`**：数据在宿主目录里不受影响，但容器内临时状态会被清掉，重启后需要 `start.sh` 重新拉起

---

## 配置说明

### BASE_URL（后台填写）

图片完整地址由后端在响应时根据**当前请求的域名**自动生成（兼容反向代理的 `X-Forwarded-Proto` / `X-Forwarded-Host` 头），内外网、不同部署域名均可自适应。

`BASE_URL` 主要用于 APP 打包时自动填入服务器地址、生成带域名的分享/下载链接。安装脚本不再写死该值，请登录后台「系统设置」填写系统对外地址，例如 `https://car.example.com`。APP 打包页会优先读取它。

后台「系统设置」中可配置：

- 系统地址（`BASE_URL`）
- 备案信息（公司名称、ICP 备案号、公安备案号）
- 品牌 LOGO（图标 / 横版 / 竖版）
- OCR 识别引擎密钥（百度、腾讯）

### 识别引擎

- 百度车牌识别：填写 `BAIDU_API_KEY` / `BAIDU_SECRET_KEY`
- 腾讯车牌识别：填写 `TENCENT_SECRET_ID` / `TENCENT_SECRET_KEY` / `TENCENT_REGION`
- 两个都填时自动优先可用引擎；均可在后台「设置」页维护。

### AI 功能（可选，默认关闭）

后台「系统设置 → AI 设置」中提供四项可插拔能力，保存后即时生效，无需重启：

| 功能 | 开关 | 依赖 | 作用 |
| --- | --- | --- | --- |
| 图像质检 | `AI_QUALITY_ENABLED=1` | 无（本地 `sharp` 计算） | 识别前检测模糊、过暗、反光/过曝，不合格直接提示重拍，不消耗 OCR 配额 |
| 识别增强 | `AI_PREPROCESS_ENABLED=1` | 无 | 上传图片做 EXIF 矫正、自动对比度、锐化、可选区域裁剪后再送 OCR |
| AI 助手 | `AI_LLM_ENABLED=1` | OpenAI 兼容大模型接口 | 后台「AI 助手」页用自然语言查询车辆、统计、过期车辆等 |
| 车辆属性识别 | `AI_ATTR_ENABLED=1` | 支持图片输入的大模型 | 识别车牌后异步识别车身颜色 / 车型 / 能源类型，写入日志并在车辆列表展示 |

大模型配置（助手与属性识别共用）：`AI_LLM_API_URL`、`AI_LLM_API_KEY`、`AI_LLM_MODEL`、`AI_LLM_TIMEOUT`。后台「系统设置 → AI 设置」中接口地址和模型名均为下拉选择（预置 DeepSeek / 通义千问 / 智谱 GLM / Moonshot Kimi / OpenAI，末项为自定义），API Key 字段旁有「如何申请？」教程弹窗。

**模型选型要点**：

- **文本模型**（用于 AI 助手问答）：`deepseek-chat`、`qwen-plus`、`glm-4-flash`（免费）、`moonshot-v1-8k` 等
- **视觉模型**（用于车辆属性识别，必须支持图片输入）：`qwen-vl-plus` / `qwen-vl-max`、`glm-4v-flash`（免费）、`gpt-4o` / `gpt-4o-mini`
- DeepSeek 目前不提供视觉模型；若开启车辆属性识别，需改用上述视觉模型
- 多数服务商提供新用户免费额度（具体以官网为准）；OpenAI 基本付费
- 后台会在开启车辆属性识别但选了纯文本模型时给出红色警告

> AI 助手的三个快捷按钮（今日识别量 / 车辆统计 / 过期车辆）直接查本地数据库，**无需配置大模型即可使用**；只有自由输入的问题才走大模型。

图像质检阈值：`AI_QUALITY_MIN_SHARPNESS`（默认 40，越大越严格）、`AI_QUALITY_MAX_OVEREXPOSE`（默认 0.35）、`AI_QUALITY_MIN_BRIGHTNESS`（默认 0.05）。

识别增强裁剪：`AI_PREPROCESS_CROP` 格式为 `left,top,宽,高`（百分比），例如 `0,45,100,55` 表示只保留画面下方 55%，适合监控画面中车牌位于底部的场景；留空则不裁剪。

> 管理助手采用「意图解析 → 后端受控查询 → 模型生成回答」两步机制，只把必要统计字段交给模型，不暴露手机号、密码哈希等敏感数据，也不会让模型直接操作数据库。

---

## 管理后台功能

- **车辆管理**：增删改查内部车辆（车牌、车主、部门、电话、有效期、照片），支持批量导入与事务保障。
- **识别记录**：查看每次识别的时间、车牌、来源、置信度、结果，可按车牌/时间筛选。
- **在场车辆**：实时展示近 30 分钟在场车辆（同车牌同通道 5 分钟去重防抖，避免噪声刷屏）。
- **黑白名单**：白名单车辆识别时自动放行，黑名单车辆命中时实时告警（写入系统日志），支持后台维护。
- **用户管理**：创建门卫/值班员账号（仅能使用识别端），或管理员账号。
- **系统设置**：系统地址（`BASE_URL`）、备案信息、品牌 LOGO、OCR 密钥、AI 功能开关与大模型配置。
- **AI 助手**：自然语言查询车辆、统计与过期车辆（需开启并配置大模型）。
- **AI 属性**：车辆列表展示识别出的车身颜色 / 车型 / 能源类型（需开启车辆属性识别）。
- **数据备份**：一键导出数据库与上传图片，支持恢复。
- **在线升级**：后台「版本更新」检查并升级。git 工作副本走 `git pull`；用 `install.sh` 源码包安装（无 `.git`）时自动改为下载源码归档包覆盖代码，保留 `data/`、`uploads/`、`.env`，无需 git 与 SSH 密钥。
- **APP 打包**：填写服务器地址、应用名称、应用包名、平台，后端自动构建安卓 APK（进度可轮询），打包页「分发下载」可生成二维码供手机扫码安装。

### 备份与迁移

后台「备份恢复」页提供两种文件：

| 类型 | 格式 | 内容 | 用途 |
|---|---|---|---|
| 数据备份 | `.bin` | 仅数据库（车辆、记录、配置等），可设密码加密 | 日常备份、版本回退 |
| 迁移包 | `.zip` | 数据备份(`data/backup.bin`) + 全部上传图片(`uploads/`) | 整机迁移到新服务器 |

**恢复方式**：两种文件都可在「恢复备份」中直接上传并在线恢复，输入生成时的密码（若有）。恢复会覆盖当前数据，系统先把现有数据暂存到 `web/backup/trash-*`（可手动找回），完成后自动重启。

- 恢复 `.bin`：只覆盖数据库，保留当前上传图片
- 恢复 `.zip`：覆盖数据库 **和** 图片，一步完成整机迁移

> 迁移到新服务器时：先按「安装与部署」在新机装好系统，登录后台后在「备份恢复」上传旧机生成的 `.zip` 即可，无需手动拷贝文件。若 zip 加密，密码需同时用于解压和内部 backup.bin 解密（两者生成时用的是同一个密码）。

---

## 安卓 APP 打包

在管理后台「APP 打包」页：

1. **服务器地址**默认自动取后台「系统设置」里的 `BASE_URL`（如 `https://your-domain.com`），也可手动修改；打包后 APP 内所有接口请求均指向该地址。
2. 填写应用名、包名（如 `com.yourorg.gate`）、选择平台（android）。
3. 点击「开始打包」，后端会复制前端、注入配置、生成图标/启动图、调用 Capacitor/Gradle 构建。
4. 打包完成后在「下载」处获取 APK。

> APP 安装时一次性授予摄像头权限，之后进入即直接识别，避免微信端每次授权。若修改对外域名，请重新打包 APK。

---

## 常见问题

### 部署 / 安装常见错误

| 报错或现象 | 原因 | 解决办法 |
| --- | --- | --- |
| `wget: command not found` / `curl: command not found` | 精简系统没有下载工具，第一条命令就跑不起来 | 先 `apt-get update && apt-get install -y curl ca-certificates`（CentOS 用 `dnf install -y curl`）再重跑 |
| `E: Unable to locate package wget`（或 curl） | 软件包索引为空，或换源失败只剩部分索引 | 先 `apt-get update` 再装；仍失败可执行 `bash <(curl -sSL https://linuxmirrors.cn/main.sh)` 换源后重跑 |
| `E: The repository 'http://... bookworm-security Release' does not have a Release file` | Debian 12 的 DEB822 源里安全更新挂到了主仓库 | 用最新 `install.sh`（已自动拆到 `debian-security` 仓库）；旧脚本手动修正 `/etc/apt/sources.list.d/debian.sources` |
| `rm: cannot remove '/wwwroot/qmlpars': Device or resource busy` | 安装目录是挂载点（Docker bind mount 等） | 已修复：脚本保留目录只清空内容；如仍报错，把安装目录改成非挂载路径 |
| `Permission denied` / `mkdir: cannot create directory '/wwwroot'` | 非 root 用户执行 | `sudo bash install.sh`（脚本会检测并提示） |
| `No such built-in module: node:sqlite` | Node.js 低于 22.5 | 装 Node 22 后重跑：`curl -fsSL https://deb.nodesource.com/setup_22.x \| bash - && apt-get install -y nodejs` |
| `GLIBCXX_3.4.xx not found`，或 `node index.js` 直接崩溃 | `LD_LIBRARY_PATH` 指向了错误的 libstdc++ | 用 `bash start.sh` 启动，或 `env -u LD_LIBRARY_PATH node index.js` |
| `Error: listen EADDRINUSE`，或安装完成但页面打不开 | 端口被占用 | `ss -ltnp \| grep 7081` 查占用进程，重装时换一个端口 |
| `npm install` 失败 / `sharp` 安装报错 | 网络超时或缺少编译工具 | 脚本会自动补装 g++ / make / python3 / libvips 并重试 3 次；仍失败可手动 `npm install --registry=https://registry.npmmirror.com` |
| `!! 后端未能在 http://127.0.0.1:7081/ 响应` | 服务没有真正启动 | 执行 `qm` → 查看服务日志（或后台「系统日志」）定位原因 |
| 迁移包导入提示密码错误 | 输入密码与打包时不一致 | `QMLPARS_BACKUP_PASSWORD=你的密码 bash install.sh` 重跑 |
| 提示“无法自动安装 Node.js” | 系统里没有 apt / dnf / yum 等包管理器 | 手动安装 Node.js ≥ 22.5 后重跑安装脚本 |
| 点「检查更新」没反应，或一直显示已是最新版本 | 旧版升级依赖 git 仓库与 SSH 密钥，源码包安装没有 `.git` | 用最新代码（1.1.46+）：无 `.git` 时按远端 `version.json` 判断版本，并下载源码包覆盖升级 |
| 容器重启后服务没起来 | 容器内没有开机自启机制 | compose 的 `command` 会自动执行 `start.sh`；手工创建的容器进容器执行 `bash /wwwroot/qmlpars/start.sh` |

**Q：修改后端代码后页面没变化？**
后端需重启：`qm` → 重启服务（或重新执行 `bash start.sh`）。前端静态文件（html/js/css）保存即生效，无需重启。

**Q：语音播报没声音？**
识别端语音文件位于 `static/sound/`（`Success.mp3` / `failure.mp3` / `noresult.mp3`），由 `common.js` 通过 `/static/sound/...` 加载，请确保这些文件存在且可通过网络访问。

**Q：识别接口返回「请先登录」？**
识别端需先用「门卫/值班员」账号登录获取 `user-token`，再调用识别/查询接口。

**Q：站点名/LOGO 不生效？**
在后台「系统设置」中维护公司名称与品牌 LOGO 后刷新页面即可。

---

## 许可证

AGPL-3.0
