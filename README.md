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
- **进程管理**：systemd 环境由 `install.sh` 自动注册 `qmlpars.service`（开机自启、崩溃自拉起）；群晖/容器等非 systemd 环境使用 `start.sh` + PM2

---

## 目录结构

```
.
├── index.js              # 服务入口，注册路由与静态资源
├── config.js             # 配置（端口、BASE_URL 自适应、OCR 密钥等）
├── db.js                 # SQLite 连接与表初始化
├── auth.js               # 密码哈希工具
├── ocr.js / plate.js     # 车牌识别与车牌归一化
├── routes/               # 各业务路由
│   ├── public.js         # 公开接口：识别、查询、登录、公开设置
│   ├── admin.js          # 后台接口：车辆、记录、用户、设置、上传
│   ├── backup.js         # 数据备份与恢复
│   ├── upgrade.js        # 在线升级（git pull + 重启）
│   └── buildapp.js       # 安卓 APP 打包
├── web/                  # 前端页面
│   ├── cpsb/             # 识别端（index.html + js/css）
│   ├── admin/            # 管理后台
│   └── index.html        # 入口引导页
├── static/               # 全局静态资源（images、sound、favicon、logo）
├── app/                  # APP 配置源（app-config.js 占位，打包时覆盖）
├── android-app/          # Capacitor 安卓工程（打包产物目录）
├── data/                 # SQLite 数据库与上传图片（运行时生成）
├── install.sh            # 部署初始化脚本
└── start.sh              # 以干净环境启动服务（PM2）
```

---

## 安装与部署

### 1. 初始化

在部署机器上执行：

```bash
bash install.sh
```

`install.sh` 负责安装依赖、初始化数据库、设置管理员密码并启动服务。脚本**不再询问域名，也不配置 nginx / HTTPS 证书**，因此 Debian、Ubuntu、CentOS、群晖、容器等环境都能安装，不会因 certbot、域名解析或 80 端口不可用而中断。

- 交互安装：引导设置安装目录、内部端口、管理员密码。
- 非交互安装：使用默认端口 `7081` 和默认密码 `admin123456`，安装结束会显示并提示立即修改。
- 安装结束会打印本机 IP + 端口形式的引导页、前台识别页和后台管理地址，以及管理员账号。

### 2. 配置对外访问

安装脚本只保证服务本体可用。对外域名、反向代理和 HTTPS 证书请按需配置：

- 系统地址：登录后台「系统设置」填写 `BASE_URL`，APP 打包页会自动读取它作为服务器地址。
- 反向代理 / HTTPS：使用后台「域名证书」面板，或群晖 DSM 反向代理、Nginx、Cloudflare Tunnel 等外部能力。

### 3. 启动服务

```bash
bash start.sh
```

`start.sh` 会以干净环境（`unset LD_LIBRARY_PATH`）启动 PM2 进程，避免系统库污染导致 Node 崩溃。服务默认监听 **7081** 端口；如需域名访问 80/443，请按上节配置反向代理。

常用命令：

```bash
pm2 status          # 查看进程
pm2 logs qmlpars      # 查看日志
pm2 reload qmlpars    # 热重启（改后端代码后）
pm2 restart qmlpars   # 完全重启
```

> 注意：本环境若直接执行 `node index.js` 可能因 `LD_LIBRARY_PATH` 指向错误 `libstdc++` 而报
> `GLIBCXX_3.4.xx not found`。请始终使用 `bash start.sh`，或在命令前加 `env -u LD_LIBRARY_PATH`。

### 4. 已有宝塔 / 1Panel / 部分环境的安装

如果机器已经装了宝塔、1Panel、nginx、MySQL、PHP 或其他 Node 服务，不需要重装系统，按下面方式部署即可。

1. 先确认内部端口未被占用，例如 `7081`：

   ```bash
   ss -ltnp | grep 7081
   ```

2. 把项目上传到最终安装目录，例如 `/www/wwwroot/qmlpars` 或 `/opt/qmlpars`，并进入该目录执行：

   ```bash
   cd /www/wwwroot/qmlpars
   bash install.sh --no-mirror --no-android-sdk
   ```

   - `--no-mirror`：保留现有系统软件源，不修改 apt/yum/dnf 源。
   - `--no-android-sdk`：本机不打包 APK 时不装 Android SDK/JDK/Gradle。
   - 建议在**最终安装目录内**执行安装脚本，避免脚本清空目标目录。
   - 安装脚本不会再安装 nginx 或申请证书，不会动宝塔/1Panel 已有的网站配置。

3. 在面板里添加反向代理：

   - 宝塔：`网站` → `添加站点` → `反向代理` → 目标 URL 填 `http://127.0.0.1:7081`。
   - 1Panel：`网站` → `创建网站` → `反向代理` → 代理地址填 `127.0.0.1:7081`。

4. 在面板里为站点申请 SSL 证书。

5. 登录后台「系统设置」填写系统地址，例如 `https://car.example.com`。APP 打包页会自动读取该地址。

6. 如本机还要打包 APK，再执行：

   ```bash
   bash install.sh --android-only
   ```

> 如果机器上已有旧版 Node 且不能升级，项目实际需要 Node `>=22.5`（`node:sqlite`）。这种情况下要么单独安装 Node 22 并调整 PATH，要么改用 Docker 隔离部署。

### 5. Docker 部署（Docker Hub 不可访问时）

`scripts/up.sh` 不再依赖 `docker pull djrolin/qmlpars:...`，而是从 Gitee 拉取源码后使用 `docker compose up -d --build` 在本地构建。Docker Hub 不可访问时，通过 `DOCKER_MIRROR` 指定你所在网络可用的镜像加速域名即可：

```bash
DOCKER_MIRROR=镜像加速域名 bash <(curl -sSL https://gitee.com/dj_rolin/qmlpars/raw/main/scripts/up.sh)
```

`DOCKER_MIRROR` 只填写域名，不要带 `https://`，例如 `DOCKER_MIRROR=docker.m.daocloud.io`。脚本会自动为 `node`、`eclipse-temurin`、`nginx`、`certbot`、`watchtower` 等基础镜像加前缀。也可以单独设置 `NODE_IMAGE`、`JDK_IMAGE`、`NGINX_IMAGE`、`CERTBOT_IMAGE`、`WATCHTOWER_IMAGE` 覆盖。

如果镜像源也不可用，请在服务器上自行导入基础镜像或在 `/etc/docker/daemon.json` 配置可用的 `registry-mirrors`。

### 6. 生成自有镜像并推送到 Registry/Harbor

`gitee.com/dj_rolin/qmlpars:latest` 不是标准 Docker Registry 地址；Gitee 代码仓库不能直接当镜像仓库使用。可以使用自建 Registry/Harbor，例如 `reg.jy.wl.gd.cn/qm/qmlpars:latest`。

```bash
docker login reg.jy.wl.gd.cn

IMAGE_REPO=reg.jy.wl.gd.cn/qm/qmlpars APP_TAG=latest \
  bash scripts/docker-build.sh runtime push

IMAGE_REPO=reg.jy.wl.gd.cn/qm/qmlpars-builder APP_TAG=latest \
  bash scripts/docker-build.sh builder push
```

部署时在 `.env` 中指定：

```env
RUNTIME_IMAGE=reg.jy.wl.gd.cn/qm/qmlpars:latest
BUILDER_IMAGE=reg.jy.wl.gd.cn/qm/qmlpars-builder:latest
```

说明：

- `runtime`：普通运行镜像，不含 Android SDK。
- `builder`：带 Android SDK/JDK/Gradle，用于后台在线打包 APK。
- 镜像名格式是 `仓库域名/命名空间/镜像名:标签`，例如 `reg.jy.wl.gd.cn/qm/qmlpars:latest`。
- 私有仓库需要每台部署机先 `docker login`。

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

---

## 管理后台功能

- **车辆管理**：增删改查内部车辆（车牌、车主、部门、电话、有效期、照片），支持批量导入与事务保障。
- **识别记录**：查看每次识别的时间、车牌、来源、置信度、结果，可按车牌/时间筛选。
- **在场车辆**：实时展示近 30 分钟在场车辆（同车牌同通道 5 分钟去重防抖，避免噪声刷屏）。
- **黑白名单**：白名单车辆识别时自动放行，黑名单车辆命中时实时告警（写入系统日志），支持后台维护。
- **用户管理**：创建门卫/值班员账号（仅能使用识别端），或管理员账号。
- **系统设置**：系统地址（`BASE_URL`）、备案信息、品牌 LOGO、OCR 密钥。
- **数据备份**：一键导出数据库与上传图片，支持恢复。
- **在线升级**：从代码仓库拉取最新代码并自动重启（需服务器可访问仓库）。
- **APP 打包**：填写服务器地址、应用名称、应用包名、平台，后端自动构建安卓 APK（进度可轮询），打包页「分发下载」可生成二维码供手机扫码安装。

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

**Q：修改后端代码后页面没变化？**
后端需热重启：`pm2 reload qmlpars`。前端静态文件（html/js/css）保存即生效，无需重启。

**Q：语音播报没声音？**
识别端语音文件位于 `static/sound/`（`Success.mp3` / `failure.mp3` / `noresult.mp3`），由 `common.js` 通过 `/static/sound/...` 加载，请确保这些文件存在且可通过网络访问。

**Q：识别接口返回「请先登录」？**
识别端需先用「门卫/值班员」账号登录获取 `user-token`，再调用识别/查询接口。

**Q：站点名/LOGO 不生效？**
在后台「系统设置」中维护公司名称与品牌 LOGO 后刷新页面即可。

---

## 许可证

AGPL-3.0
