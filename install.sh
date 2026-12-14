#!/bin/bash
# ============================================================
# qmlpars 一键安装脚本（自适配 Debian / Ubuntu / CentOS / RHEL / 等）
# QianMing License Plate Automatic Recognition System
# 参考：https://linuxmirrors.cn/main.sh 的发行版自适应思路
# 用法（一行命令安装）：
#   bash <(curl -sSL https://gitee.com/dj_rolin/qmlpars/raw/main/install.sh)
#   或
#   wget -O install.sh https://gitee.com/dj_rolin/qmlpars/raw/main/install.sh && bash install.sh
# 可覆盖环境变量：
#   QMLPARS_PKG_URL   自定义源码/安装包地址；不含文件名时自动追加 qmlpars.tar.gz，
#                     默认取 Gitee / GitHub 的 main 分支源码归档
#   QMLPARS_PKG_NAME   tar 包文件名，默认 qmlpars.tar.gz
#   QMLPARS_HOME      安装目录，默认 /wwwroot/qmlpars
#   QMLPARS_INSTALL_MODE       auto（默认）/ fresh（全新安装）/ migrate（导入迁移包）
#   QMLPARS_MIGRATE_ZIP       迁移包路径；默认自动扫描脚本目录下 qmlpars-migrate-*.zip
#   QMLPARS_BACKUP_PASSWORD   迁移包密码；非交互安装时通过它传入，交互安装会提示输入
# ============================================================
set -e

# 用 bash <(curl ...) 或 curl ... | bash 方式执行时，stdin 是下载管道而不是终端，
# 安装向导会退化成“非交互”（跳过目录/端口/密码输入）。若能访问 /dev/tty，
# 就把标准输入接回终端，保持和在终端里直接运行一致的可交互体验。
if [ ! -t 0 ]; then
  if ( : < /dev/tty ) 2>/dev/null; then
    exec < /dev/tty
  fi
fi

# IS-9：安全删除安装目录——仅当 HOME_DIR 落在受控前缀且非根/系统目录时才允许 rm -rf，
# 避免交互误填 / 、/root、/wwwroot 父目录等导致整盘数据被删
safe_rm_home() {
  local d="$HOME_DIR"
  # 安装目录与脚本所在目录相同时不删除，避免删掉正在执行的脚本和本地安装包
  if [ "$d" = "$SCRIPT_DIR" ]; then
    echo "==> 安装目录与脚本目录相同，跳过清空目录"
    return 0
  fi
  case "$d" in
    /|/root|/home|/usr|/var|/etc|/bin|/sbin|/www|/wwwroot|/opt) echo "!! 拒绝删除危险路径: $d"; exit 1 ;;
  esac
  case "$d" in
    /wwwroot/*|/opt/*|/srv/*|/data/*|/home/*|/volume[0-9]/*)
      # compose 部署时 docker-compose.yml 就放在安装目录里，清空前先收起来，装完再放回
      local compose_keep=""
      if [ -d "$d" ]; then
        for f in "$d/docker-compose.yml" "$d/docker-compose.yaml" "$d/compose.yml" "$d/compose.yaml"; do
          [ -f "$f" ] || continue
          [ -n "$compose_keep" ] || compose_keep="$(mktemp -d /tmp/qmlpars-compose-XXXXXX)"
          cp -f "$f" "$compose_keep"/ 2>/dev/null || true
        done
      fi
      # Docker / 宿主机把安装目录做了 bind mount 时，rm -rf 该目录会报
      # "Device or resource busy"：此时保留目录本身，只清空里面的内容
      if awk -v p="$d" '$2==p{found=1} END{exit !found}' /proc/mounts 2>/dev/null; then
        echo "==> $d 是挂载点，保留目录自身，仅清空内容"
        # 迁移包若放在安装目录里，清空前先搬到 /tmp，避免刚放进去就被删掉
        if [ -n "${MIGRATE_ZIP:-}" ] && [ -f "$MIGRATE_ZIP" ]; then
          case "$MIGRATE_ZIP" in
            "$d"/*)
              local keep="/tmp/qmlpars-migrate-keep-$$.zip"
              if cp -f "$MIGRATE_ZIP" "$keep" 2>/dev/null; then
                MIGRATE_ZIP="$keep"
                echo "==> 迁移包位于安装目录内，已临时移到 $keep 以免被清空"
              fi
              ;;
          esac
        fi
        find "$d" -mindepth 1 -maxdepth 1 -exec rm -rf {} + 2>/dev/null || true
      else
        rm -rf "$d"
      fi
      if [ -n "$compose_keep" ] && [ -d "$compose_keep" ]; then
        mkdir -p "$d"
        cp -f "$compose_keep"/* "$d"/ 2>/dev/null || true
        rm -rf "$compose_keep" 2>/dev/null || true
        echo "==> 已保留安装目录中的 docker-compose 文件"
      fi
      ;;
    *) echo "!! HOME_DIR($d) 不在允许的删除前缀(/wwwroot /opt /srv /data /home /volumeN)，拒绝删除以防误删"; exit 1 ;;
  esac
}

# 项目使用 node:sqlite，要求 Node >= 22.5
node_version_ok() {
  command -v node >/dev/null 2>&1 || return 1
  local full major minor rest
  full="$(node -v 2>/dev/null | sed 's/^v//')"
  major="${full%%.*}"
  rest="${full#*.}"
  minor="${rest%%.*}"
  [[ "$major" =~ ^[0-9]+$ ]] && [[ "$minor" =~ ^[0-9]+$ ]] || return 1
  [ "$major" -gt 22 ] && return 0
  [ "$major" -eq 22 ] && [ "$minor" -ge 5 ] && return 0
  return 1
}

# 隔离可能由 IDE/终端注入的 LD_LIBRARY_PATH（如 CodeBuddy CN 携带的 libstdc++ 会导致 node 崩溃）
unset LD_LIBRARY_PATH
unset LD_PRELOAD

# ================= TUI 封装（whiptail → dialog → 纯文本三级降级）=================
# 报告 §8 要求 installer 增加交互界面。为保证无 whiptail 的老机器不退化，
# 所有函数都实现 fallback：TUI_BIN 为空时直接退回原 read/echo 行为。
NEWT_COLORS='root=,blue'   # 品牌蓝主题（仅 whiptail 生效）
tui_ensure() {
  if command -v whiptail >/dev/null 2>&1; then TUI_BIN=whiptail
  elif command -v dialog >/dev/null 2>&1; then TUI_BIN=dialog
  else TUI_BIN=""; fi
  # 非交互终端（管道/面板）强制文本
  [ -t 0 ] || TUI_BIN=""
  export TUI_BIN
}
tui_ensure

# 文本输入框：tui_input <prompt> [default] -> 写入 REPLY
tui_input() {
  local prompt="$1" def="$2"
  if [ -z "$TUI_BIN" ]; then
    if [ -n "$def" ]; then printf '%s（回车沿用：%s）： ' "$prompt" "$def"
    else printf '%s： ' "$prompt"; fi
    read -r REPLY
    REPLY="${REPLY:-$def}"
    return
  fi
  REPLY="$( $TUI_BIN --title "乾明车牌识别" --inputbox "$prompt" 10 70 "$def" 3>&1 1>&2 2>&3 )" || REPLY="$def"
}
# 密码框：tui_password <prompt> -> REPLY
tui_password() {
  local prompt="$1"
  if [ -z "$TUI_BIN" ]; then
    local char pass=""
    printf '%s（输入不回显）： ' "$prompt"
    while IFS= read -r -s -n1 char; do
      [[ $char == $'\0' || $char == $'\n' ]] && break
      [[ $char == $'\177' ]] && { pass="${pass%?}"; continue; }
      pass+="$char"; printf '*'
    done; echo
    REPLY="$pass"; return
  fi
  REPLY="$( $TUI_BIN --title "乾明车牌识别" --passwordbox "$prompt" 10 70 3>&1 1>&2 2>&3 )" || REPLY=""
}

# 是否确认框：tui_yesno <prompt> [yes|no]，第二个参数为默认选项
tui_yesno() {
  local prompt="$1" def="${2:-yes}" ans hint="[Y/n]"
  if [ -n "$TUI_BIN" ]; then
    if [ "$def" = "no" ]; then
      $TUI_BIN --title "乾明车牌识别" --defaultno --yesno "$prompt" 12 70 3>&1 1>&2 2>&3
    else
      $TUI_BIN --title "乾明车牌识别" --yesno "$prompt" 12 70 3>&1 1>&2 2>&3
    fi
    return $?
  fi
  [ "$def" = "no" ] && hint="[y/N]"
  printf '%s %s： ' "$prompt" "$hint"
  read -r ans
  ans="${ans:-$def}"
  case "$ans" in n|N|no|NO|否) return 1 ;; *) return 0 ;; esac
}

# 阶段进度条（只对 whiptail 有效；无 TUI 时退化为 printf，零回归）
tui_gauge_begin() {
  [ -z "$TUI_BIN" ] && { echo; return; }
  { for ((i=0;i<=100;i++)); do echo "$i"; sleep 0.03; done; } | $TUI_BIN --title "乾明车牌识别" --gauge "准备中…" 8 60 0 &
  TUI_GAUGE_PID=$!
}
tui_gauge_set() {
  local pct="$1" text="$2"
  # 无 TUI（管道 / 面板 / 无控制终端执行）时直接按行输出；
  # 不再写 /dev/tty，避免 "No such device or address" 干扰日志
  [ -z "$TUI_BIN" ] && { printf '[%s%%] %s\n' "$pct" "$text"; return; }
  [ -n "$TUI_GAUGE_PID" ] && { echo "$pct"; sleep 0.03; } > /proc/$TUI_GAUGE_PID/fd/0 2>/dev/null || true
}
tui_gauge_end() {
  [ -z "$TUI_BIN" ] && return
  [ -n "$TUI_GAUGE_PID" ] && { echo 100; sleep 0.1; } > /proc/$TUI_GAUGE_PID/fd/0 2>/dev/null; kill $TUI_GAUGE_PID 2>/dev/null || true; wait $TUI_GAUGE_PID 2>/dev/null || true
}

# ---------- 命令行参数解析 ----------
#   --no-android-sdk   跳过 Android SDK / JDK 构建链安装（该机仅运行服务，不打包 APP）
#   --android-only     仅安装安卓构建链（不重装服务/重置密码），用于构建机就绪验证
#   --no-mirror        不修改系统软件源（已有 Web 环境推荐）
SKIP_ANDROID_SDK=0
ANDROID_ONLY=0
SKIP_MIRROR=0
for arg in "$@"; do
  case "$arg" in
    --no-android-sdk) SKIP_ANDROID_SDK=1 ;;
    --android-only) ANDROID_ONLY=1 ;;
    --no-mirror) SKIP_MIRROR=1 ;;
  esac
done

# ---------- 阶段式进度指示（全中文） ----------
TOTAL_STEPS=11
# 启动 TUI 进度条（无 whiptail 时 tui_gauge_begin 为空操作，零回归）
tui_gauge_begin 100
CUR_STEP=0
step_start() {
  CUR_STEP=$((CUR_STEP+1))
  printf "\n[%d/%d] %s ...\n" "$CUR_STEP" "$TOTAL_STEPS" "$1"
  tui_gauge_set $((CUR_STEP*100/TOTAL_STEPS)) "$1"
}
step_done() {
  printf "[%d/%d] %s ... 完成 ✓\n" "$CUR_STEP" "$TOTAL_STEPS" "$1"
  tui_gauge_set $((CUR_STEP*100/TOTAL_STEPS)) "$1 完成"
}
# 安装结束后关闭进度条
step_finish() { tui_gauge_end; }

# 包名与模式：install_data.sh 会设置 QMLPARS_PKG_NAME=qmlpars_data.tar.gz + QMLPARS_DATA_MODE=1
PKG_NAME="${QMLPARS_PKG_NAME:-qmlpars.tar.gz}"
DATA_MODE="${QMLPARS_DATA_MODE:-0}"
# $0 不是真实文件时（如 bash <(curl ...) 的进程替换，$0=/dev/fd/63），
# 回退到当前工作目录，避免 SCRIPT_DIR 指向 /dev/fd 导致找不到同目录的安装包/迁移包
if [ -f "$0" ]; then
  SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
else
  SCRIPT_DIR="$(pwd)"
fi

# 迁移包：优先取 QMLPARS_MIGRATE_ZIP，否则自动扫描脚本目录下最新的 qmlpars-migrate-*.zip
# （后台「备份与恢复 -> 打包迁移」生成的 zip，内含 data/backup.bin + uploads/）
MIGRATE_ZIP="${QMLPARS_MIGRATE_ZIP:-}"
MIGRATE_EXPLICIT=0
if [ -z "$MIGRATE_ZIP" ]; then
  MIGRATE_ZIP="$(ls -1t "$SCRIPT_DIR"/qmlpars-migrate-*.zip 2>/dev/null | head -n 1 || true)"
fi
if [ -n "$MIGRATE_ZIP" ] && [ ! -f "$MIGRATE_ZIP" ]; then
  case "$MIGRATE_ZIP" in
    /*) ;;
    *) MIGRATE_ZIP="$SCRIPT_DIR/$MIGRATE_ZIP" ;;
  esac
fi

# 导入迁移包（数据库 + 上传图片）。失败返回 1，由调用方决定是否中止安装。
import_migration_package() {
  local zip="$1" pwd="${QMLPARS_BACKUP_PASSWORD:-}" out="" tries=0
  if ! command -v unzip >/dev/null 2>&1; then
    echo "==> 安装 unzip（导入迁移包需要）..."
    $PKG_INSTALL unzip >/dev/null 2>&1 || true
    if ! command -v unzip >/dev/null 2>&1; then
      echo "!! 缺少 unzip 命令，无法导入迁移包（请先用系统包管理器安装 unzip）"
      return 1
    fi
  fi
  if [ ! -f "$SRC_DIR/scripts/import-backup.js" ]; then
    echo "!! 当前源码缺少 scripts/import-backup.js（源码包过旧），无法导入迁移包"
    echo "   请重新拉取最新源码，或手动把该文件放到 scripts/ 目录"
    return 1
  fi
  while true; do
    local rc=0
    local -a cmd=(--zip "$zip" --src "$SRC_DIR")
    if [ -n "$pwd" ]; then cmd+=(--password "$pwd"); fi
    out="$("$NODE_BIN" --no-warnings "$SRC_DIR/scripts/import-backup.js" "${cmd[@]}" 2>&1)" || rc=$?
    if [ "$rc" -eq 0 ]; then
      echo "$out"
      return 0
    fi
    echo "$out"
    # 非交互模式只用 QMLPARS_BACKUP_PASSWORD；交互模式在密码错误时最多再给 3 次机会
    if [ "$NON_INTERACTIVE" = "1" ] || ! echo "$out" | grep -q "密码"; then
      return 1
    fi
    tries=$((tries + 1))
    if [ "$tries" -gt 3 ]; then
      return 1
    fi
    tui_password "迁移包已加密，请输入备份密码："
    pwd="$REPLY"
    if [ -z "$pwd" ]; then
      return 1
    fi
  done
}

# ---------- 系统信息收集与包管理器适配（参考 linuxmirrors 思路） ----------
SYSTEM_NAME=""
PKG_MGR=""
PKG_UPDATE=""
PKG_INSTALL=""

collect_system_info() {
  if [ -f /etc/os-release ]; then
    . /etc/os-release
    SYSTEM_NAME="${PRETTY_NAME:-$NAME}"
    case "$ID" in
      debian|ubuntu|raspbian|linuxmint|kali)
        PKG_MGR="apt"
        PKG_UPDATE="apt-get update -y"
        PKG_INSTALL="apt-get install -y"
        ;;
      centos|rhel|fedora|rocky|almalinux|anolis|openEuler|opencloudos|tencentos)
        if command -v dnf >/dev/null 2>&1; then
          PKG_MGR="dnf"
          PKG_UPDATE="dnf makecache"
          PKG_INSTALL="dnf install -y"
        else
          PKG_MGR="yum"
          PKG_UPDATE="yum makecache"
          PKG_INSTALL="yum install -y"
        fi
        ;;
      opensuse*|sles)
        PKG_MGR="zypper"
        PKG_UPDATE="zypper refresh"
        PKG_INSTALL="zypper install -y"
        ;;
      arch|manjaro)
        PKG_MGR="pacman"
        PKG_UPDATE="pacman -Sy"
        PKG_INSTALL="pacman -S --noconfirm"
        ;;
      alpine)
        PKG_MGR="apk"
        PKG_UPDATE="apk update"
        PKG_INSTALL="apk add"
        ;;
      *)
        PKG_MGR=""
        ;;
    esac
  fi
  if [ -z "$PKG_MGR" ]; then
    if [ -f /etc/debian_version ]; then
      PKG_MGR="apt"; PKG_UPDATE="apt-get update -y"; PKG_INSTALL="apt-get install -y"
    elif [ -f /etc/redhat-release ]; then
      if command -v dnf >/dev/null 2>&1; then
        PKG_MGR="dnf"; PKG_UPDATE="dnf makecache"; PKG_INSTALL="dnf install -y"
      else
        PKG_MGR="yum"; PKG_UPDATE="yum makecache"; PKG_INSTALL="yum install -y"
      fi
    fi
  fi
  # 校验包管理器是否真的存在（部分定制系统有 /etc/debian_version 却没有 apt）
  case "$PKG_MGR" in
    apt) command -v apt-get >/dev/null 2>&1 || PKG_MGR="none" ;;
    dnf) command -v dnf >/dev/null 2>&1 || PKG_MGR="none" ;;
    yum) command -v yum >/dev/null 2>&1 || PKG_MGR="none" ;;
    zypper) command -v zypper >/dev/null 2>&1 || PKG_MGR="none" ;;
    pacman) command -v pacman >/dev/null 2>&1 || PKG_MGR="none" ;;
    apk) command -v apk >/dev/null 2>&1 || PKG_MGR="none" ;;
    ""|none) PKG_MGR="none" ;;
  esac
  # 无可用包管理器：把安装/更新命令置为 true，缺失依赖由各阶段显式检查并给出提示
  if [ "$PKG_MGR" = "none" ]; then
    [ -z "$SYSTEM_NAME" ] && SYSTEM_NAME="$(uname -s 2>/dev/null) $(uname -r 2>/dev/null)"
    PKG_UPDATE="true"
    PKG_INSTALL="true"
    echo "WARN: 未检测到可用的系统包管理器（apt / dnf / yum / apk），缺失依赖需手动安装"
  fi
}

collect_system_info

# 全新系统上非 root 无法创建 /wwwroot、写 .env、注册服务，
# 提前给出明确提示（否则会在建目录那一步抛 Permission denied）
if [ "$(id -u)" != "0" ]; then
  echo "!! 请使用 root 用户执行安装（或 sudo bash install.sh）"
  echo "   当前用户：$(id -un 2>/dev/null || echo 未知)（uid=$(id -u)）"
  exit 1
fi

###########################################################
# 下载工具封装：全新精简系统（debian:12-slim 等）可能既没有 wget 也没有 curl，
# 后续源码下载、Node.js 安装、健康检查都依赖它，统一在这里补齐。
###########################################################
ensure_download_tool() {
  if command -v wget >/dev/null 2>&1; then return 0; fi
  if command -v curl >/dev/null 2>&1; then return 0; fi
  if [ "$PKG_MGR" = "none" ] || [ -z "$PKG_INSTALL" ]; then
    echo "!! 系统缺少 wget / curl，且当前环境无法自动安装，请手动安装后重试" >&2
    return 1
  fi
  echo "==> 系统缺少下载工具，安装 curl / ca-certificates ..."
  # 全新系统 / 换源失败时软件包索引可能为空，先刷新索引再装，
  # 否则会报 "E: Unable to locate package wget"
  $PKG_UPDATE >/dev/null 2>&1 || true
  $PKG_INSTALL curl ca-certificates >/dev/null 2>&1 || $PKG_INSTALL wget ca-certificates >/dev/null 2>&1 || true
  if command -v wget >/dev/null 2>&1 || command -v curl >/dev/null 2>&1; then
    echo "==> 下载工具已就绪：$(command -v curl || command -v wget)"
    return 0
  fi
  echo "!! 未能安装 curl/wget，请先手动安装（apt install -y curl ca-certificates）后重试" >&2
  return 1
}

# 下载到文件：dl_file <url> <输出文件> [超时秒]
dl_file() {
  local url="$1" out="$2" tmo="${3:-180}"
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL --max-time "$tmo" -o "$out" "$url"
  elif command -v wget >/dev/null 2>&1; then
    wget -q --timeout="$tmo" --tries=1 -O "$out" "$url"
  else
    return 1
  fi
}

# 下载到标准输出（用于 curl ... | bash 这类需要管道执行的场景）
dl_stdout() {
  local url="$1" tmo="${2:-90}"
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL --max-time "$tmo" "$url"
  elif command -v wget >/dev/null 2>&1; then
    wget -q --timeout="$tmo" --tries=1 -O - "$url"
  else
    return 1
  fi
}

###########################################################
# 函数：inject_android_env_into_systemd —— 将安卓构建环境变量注入 systemd 单元
# 说明：后端服务由 systemd 以 `env -i` 启动，env -i 会清空进程环境（包括
#       EnvironmentFile / Environment 传入的变量），所以必须把这些变量显式
#       写在 ExecStart 的 env -i 参数里才能对服务进程生效。幂等：重复执行
#       install.sh 会先删除旧注入再写新值，不会叠加。
inject_android_env_into_systemd() {
  local sdk_root="$1" java_home="$2"
  local UNIT=/etc/systemd/system/qmlpars.service
  [ -d /etc/systemd/system ] || return 0
  command -v systemctl >/dev/null 2>&1 || return 0
  [ -f "$UNIT" ] || return 0
  if ! grep -q '^ExecStart=.*env -i' "$UNIT"; then
    echo "WARN: systemd 单元未使用 env -i 启动，跳过环境注入"
    return 0
  fi
  # 1) 删除旧注入（幂等）：先逐个清除行内任意顺序/任意次数的 ANDROID_HOME/ANDROID_SDK_ROOT/JAVA_HOME 片段，
  #    避免用户手动改过顺序导致正则匹配不到、叠加产生重复变量（IS-8）
  sed -i -E 's# (ANDROID_HOME|ANDROID_SDK_ROOT|JAVA_HOME)=[^ ]*##g' "$UNIT"
  # 2) 整行重写 ExecStart，在 env -i 的 HOME=... 之后统一插入新变量（不再依赖精确拼接）
  if sed -i -E "s#^(ExecStart=/usr/bin/env -i PATH=[^ ]* HOME=[^ ]*) #\1 ANDROID_HOME=${sdk_root} ANDROID_SDK_ROOT=${sdk_root} JAVA_HOME=${java_home} #" "$UNIT"; then
    systemctl daemon-reload
    if systemctl is-active --quiet qmlpars 2>/dev/null; then
      systemctl restart qmlpars 2>/dev/null || true
      echo "==> 已重启 qmlpars 服务（安卓构建环境变量已注入 systemd 单元）"
    else
      echo "==> 已注入环境变量到 systemd 单元（服务当前未运行，启动时自动生效）"
    fi
  fi
}

###########################################################
# 函数：android_chain_self_check —— 安卓构建链就绪自检
# 说明：逐项检查 SDK / sdkmanager / 平台组件 / JDK17 / Node，输出中文诊断，
#       便于定位后台「APP 打包」提示“构建环境未就绪”的原因。
android_chain_self_check() {
  echo ""
  echo "==> 安卓构建链自检 ..."
  local ok=1
  local sdk_root="${ANDROID_SDK_ROOT:-/opt/android-sdk}"
  local sdkmanager="$sdk_root/cmdline-tools/latest/bin/sdkmanager"
  if [ -d "$sdk_root" ]; then
    echo "  ✓ Android SDK 目录: $sdk_root"
  else
    echo "  ✗ Android SDK 目录不存在: $sdk_root"; ok=0
  fi
  if [ -x "$sdkmanager" ]; then
    echo "  ✓ sdkmanager: $sdkmanager"
  else
    echo "  ✗ sdkmanager 不存在（cmdline-tools 未安装或目录名不是 latest）"; ok=0
  fi
  local comp
  for comp in platform-tools "platforms;android-35" "build-tools;35.0.0"; do
    case "$comp" in
      platform-tools)  [ -d "$sdk_root/platform-tools" ] && echo "  ✓ platform-tools" || { echo "  ✗ 缺少 platform-tools（可执行: sdkmanager \"$comp\"）"; ok=0; } ;;
      'platforms;'*)   [ -d "$sdk_root/$comp" ] && echo "  ✓ $comp" || { echo "  ✗ 缺少 $comp（可执行: sdkmanager \"$comp\"）"; ok=0; } ;;
      'build-tools;'*) [ -d "$sdk_root/$comp" ] && echo "  ✓ $comp" || { echo "  ✗ 缺少 $comp（可执行: sdkmanager \"$comp\"）"; ok=0; } ;;
    esac
  done
  local jh="${JAVA_HOME:-/usr/lib/jvm/default-java}"
  if [ -x "$jh/bin/java" ]; then
    echo "  ✓ JAVA_HOME: $jh"
  else
    echo "  ✗ JAVA_HOME 无效（$jh 下没有 java，可尝试安装 openjdk-17-jdk）"; ok=0
  fi
  if node_version_ok; then
    echo "  ✓ Node.js $(node -v)（≥22.5）"
  else
    echo "  ✗ Node.js 版本过低或未安装（需 ≥22.5）"; ok=0
  fi
  if [ "$ok" -eq 1 ]; then
    echo "  => 构建环境就绪 ✓，可在后台「APP 打包」页面直接打包"
  else
    echo "  => 构建环境未就绪 ✗，请根据上方 ✗ 提示修复后重新执行: bash install.sh --android-only"
  fi
}

###########################################################
# 函数：install_android_chain —— 安卓构建链（Node≥18 + JDK17 + Android SDK）
# 用于管理后台「APP 打包」离线生成 APK。
#   硬性要求：
#     - Node.js ≥ 18（Capacitor 6 要求）
#     - JDK 17（Gradle 8 / Android Gradle Plugin 要求）
#     - Android SDK（cmdline-tools + platform-tools + build-tools + platforms）
# 出错排查：SDK 下载需访问 dl.google.com；系统自带的 JDK 需手动启用
#   构建时所需环境变量 ANDROID_SDK_ROOT / JAVA_HOME 会写入
#   /etc/profile.d/qmlpars-android.sh，并在后端构建时自动注入
###########################################################
install_android_chain() {
  if [ "$SKIP_ANDROID_SDK" = "1" ]; then
    step_start "安装安卓构建链"
    echo "==> 已通过 --no-android-sdk 跳过（本机不用于打包 APP）"
    step_done "安装安卓构建链"
    return 0
  fi
  # Docker 等容器内默认跳过：SDK + JDK 约 2G，首次部署会明显变慢；
  # 确需在容器里打包 APP 时，加 QMLPARS_INSTALL_ANDROID=1 重新执行
  if [ -f /.dockerenv ] && [ "${QMLPARS_INSTALL_ANDROID:-0}" != "1" ] && [ "$ANDROID_ONLY" != "1" ]; then
    step_start "安装安卓构建链"
    echo "==> 检测到容器环境，默认跳过 Android 构建链（服务可正常运行，仅「APP 打包」不可用）"
    echo "   如需在容器内打包 APP：QMLPARS_INSTALL_ANDROID=1 bash install.sh"
    step_done "安装安卓构建链"
    return 0
  fi
  step_start "安装安卓构建链（Node≥18 + JDK17 + Android SDK）"

  # Node.js ≥18 校验（Capacitor 6 要求）
  if command -v node >/dev/null 2>&1; then
    NODE_MAJOR="$(node -v 2>/dev/null | sed 's/v//;s/\..*//' || echo 0)"
    if [ "$NODE_MAJOR" -ge 18 ]; then
      echo "==> Node.js $(node -v) 满足 ≥18 要求 ✓"
    else
      echo "WARN: Node.js $(node -v) 版本过低，APP 打包需 ≥18，请先升级 Node"
    fi
  else
    echo "WARN: 未检测到 node，请先确保阶段 4 安装成功"
  fi

  # JDK 17（Gradle / Android Gradle Plugin 要求）
  NEED_JDK17=1
  if command -v java >/dev/null 2>&1; then
    # IS-13：先处理 "1.8.0_391" 这种 Oracle JDK 旧式输出 → 取主版本 8；
    # 再处理现代 "17.0.4" / "21.0.4" → 取主版本 17/21。避免误把 1.8 判成 1。
    JAVA_VER="$(java -version 2>&1 | head -1 | grep -oE '1\.[0-9]+' | head -1 | sed 's/1\.//')"
    if [ -z "$JAVA_VER" ]; then
      JAVA_VER="$(java -version 2>&1 | head -1 | grep -oE '"[0-9]+' | tr -d '"' | head -1)"
    fi
    if [ "$JAVA_VER" = "17" ]; then
      echo "==> JDK17 已存在（$JAVA_VER），跳过安装"
      NEED_JDK17=0
    else
      echo "==> 检测到 JDK $JAVA_VER，非 17，将安装 JDK17"
    fi
  fi
  if [ "$NEED_JDK17" = "1" ]; then
    echo "==> 安装 JDK（Android Gradle 支持 17/21）..."
    if [ "$PKG_MGR" = "none" ]; then
      echo "WARN: 当前系统没有可用的包管理器，无法自动安装 JDK；请手动安装 JDK 17，并确保 java 在 PATH 中"
    else
    case "$PKG_MGR" in
      apt)
        apt-get update >/dev/null 2>&1 || true
        # 优先 17；较新发行版（如 Debian13）仅有 21，则回退 21
        if $PKG_INSTALL openjdk-17-jdk-headless 2>&1 | tail -5; then
          echo "JDK 安装完成（openjdk-17）"
        elif $PKG_INSTALL openjdk-21-jdk-headless 2>&1 | tail -5; then
          echo "JDK 安装完成（openjdk-21）"
        elif $PKG_INSTALL openjdk-17-jre-headless 2>&1 | tail -5; then
          echo "JRE 安装完成（openjdk-17-jre）"
        else
          echo "WARN: JDK 安装失败，请手动安装： apt-get install -y openjdk-17-jdk-headless"
        fi ;;
      dnf|yum) $PKG_INSTALL java-17-openjdk-devel && echo "JDK 安装完成" || $PKG_INSTALL java-21-openjdk-devel && echo "JDK 安装完成（21）" || echo "WARN: JDK 安装失败，请手动安装" ;;
      zypper) $PKG_INSTALL java-17-openjdk-devel && echo "JDK 安装完成" || echo "WARN: JDK 安装失败，请手动安装" ;;
      *) echo "WARN: 未知包管理器，请手动安装 JDK17" ;;
    esac
    fi
  fi
  if [ -z "$JAVA_HOME" ] && command -v java >/dev/null 2>&1; then
    JAVA_BIN="$(readlink -f "$(command -v java)")"
    export JAVA_HOME="$(dirname "$(dirname "$JAVA_BIN")")"
  fi
  [ -n "$JAVA_HOME" ] && echo "==> JAVA_HOME=$JAVA_HOME"

  # Android SDK 命令行工具（command-line tools，含 sdkmanager）
  ANDROID_SDK_ROOT=/opt/android-sdk
  SDK_ZIP_URL="https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip"
  # 校验 sdkmanager 是否就绪（目录存在且可执行）
  sdkmanager_ready() { [ -d "$ANDROID_SDK_ROOT/cmdline-tools/latest/bin" ] && [ -x "$ANDROID_SDK_ROOT/cmdline-tools/latest/bin/sdkmanager" ]; }
  if sdkmanager_ready; then
    echo "Android SDK command-line tools 已就绪，跳过下载"
  else
    echo "==> 下载 Android SDK command-line tools（约 150MB，网络慢会自动重试）..."
    mkdir -p "$ANDROID_SDK_ROOT/cmdline-tools"
    TMP_SDK=$(mktemp -d)
    OK=0
    for try in 1 2 3; do
      echo "  尝试 $try/3 下载..."
      # 用 --retry 重试；-C - 断点续传；至少 80MB 才算成功（防截断）
      if curl -fL --retry 3 --retry-delay 3 -C - --connect-timeout 30 -o "$TMP_SDK/sdk.zip" "$SDK_ZIP_URL" 2>&1; then
        SZ=$(stat -c%s "$TMP_SDK/sdk.zip" 2>/dev/null || echo 0)
        if [ "$SZ" -ge 83886080 ]; then
          echo "  下载完成，大小 ${SZ} 字节 ✓"
          OK=1; break
        else
          echo "  WARN: 下载文件过小（${SZ} 字节），疑似不完整，重试"
        fi
      else
        echo "  WARN: 第 $try 次下载失败，重试"
      fi
    done
    if [ "$OK" = "1" ]; then
      # 压缩包解压后顶层目录名为 cmdline-tools，需将其内容放到 .../cmdline-tools/latest
      # 下（最终路径为 latest/bin/sdkmanager），避免 latest/cmdline-tools/... 嵌套
      rm -rf "$ANDROID_SDK_ROOT/cmdline-tools/latest"
      mkdir -p "$ANDROID_SDK_ROOT/cmdline-tools/latest"
      if command -v unzip >/dev/null 2>&1; then
        ( cd "$TMP_SDK" && unzip -q -o sdk.zip && mv cmdline-tools/* "$ANDROID_SDK_ROOT/cmdline-tools/latest/" )
      else
        # 无 unzip 时回退到 python3（绝大多数发行版自带）
        python3 - <<PY
import zipfile, os, shutil
src='$TMP_SDK/sdk.zip'
dst=os.path.join('$ANDROID_SDK_ROOT','cmdline-tools','latest')
with zipfile.ZipFile(src) as z:
    z.extractall(dst)
# 去掉多余的一层 cmdline-tools 嵌套
nested=os.path.join(dst,'cmdline-tools')
if os.path.isdir(nested):
    for name in os.listdir(nested):
        shutil.move(os.path.join(nested,name), os.path.join(dst,name))
    os.rmdir(nested)
PY
      fi
      chmod +x "$ANDROID_SDK_ROOT/cmdline-tools/latest/bin/"* 2>/dev/null || true
      if sdkmanager_ready; then
        echo "Android SDK command-line tools 安装完成 ✓"
      else
        echo "WARN: 解压后仍未找到 sdkmanager，安装可能不完整"
      fi
    else
      echo "WARN: Android SDK 下载失败（需访问 dl.google.com），APP 打包功能将不可用"
    fi
    rm -rf "$TMP_SDK"
  fi
  if sdkmanager_ready; then
    export ANDROID_SDK_ROOT
    export ANDROID_HOME=$ANDROID_SDK_ROOT
    # sdkmanager 依赖 java，确保 JAVA_HOME/bin 在 PATH 中
    [ -n "$JAVA_HOME" ] && export PATH="$JAVA_HOME/bin:$PATH"
    yes | "$ANDROID_SDK_ROOT/cmdline-tools/latest/bin/sdkmanager" --licenses >/dev/null 2>&1 || true
    # 注：platforms;android-34 已被 Google 标记过时下架，升级到 android-35（同步 variables.gradle compileSdk）
    if "$ANDROID_SDK_ROOT/cmdline-tools/latest/bin/sdkmanager" "platform-tools" "platforms;android-35" "build-tools;35.0.0" >/dev/null 2>&1; then
      echo "SDK 组件安装完成 ✓"
    else
      echo "WARN: SDK 组件安装失败（APP 打包将不可用，但服务不受影响）"
    fi
  else
    echo "WARN: 未找到 sdkmanager，跳过 SDK 组件安装（APP 打包将不可用）"
  fi

  # 固化构建环境变量（兼容精简系统：/etc/profile.d 可能不存在）
  PROFILE_DIR=/etc/profile.d
  [ -d "$PROFILE_DIR" ] || mkdir -p "$PROFILE_DIR" 2>/dev/null || PROFILE_DIR=""
  if [ -n "$PROFILE_DIR" ]; then
    cat > "$PROFILE_DIR/qmlpars-android.sh" <<EOF
export ANDROID_SDK_ROOT=$ANDROID_SDK_ROOT
export ANDROID_HOME=$ANDROID_SDK_ROOT
export JAVA_HOME=${JAVA_HOME:-/usr/lib/jvm/default-java}
export PATH=\$JAVA_HOME/bin:\$ANDROID_SDK_ROOT/cmdline-tools/latest/bin:\$ANDROID_SDK_ROOT/platform-tools:\$PATH
EOF
    echo "==> 构建环境变量已写入 $PROFILE_DIR/qmlpars-android.sh"
  else
    echo "WARN: 无法写入 $PROFILE_DIR，请在构建前手动 export JAVA_HOME/ANDROID_SDK_ROOT"
  fi

  # 后端由 systemd + env -i 启动：env -i 会清空进程环境（含 EnvironmentFile），
  # 因此必须把变量显式注入 systemd 单元的 ExecStart 参数；同时固化一份
  # /etc/qmlpars-android.env 供人工排查 / 手动启动时 source
  ANDROID_JAVA_HOME="${JAVA_HOME:-/usr/lib/jvm/default-java}"
  cat > /etc/qmlpars-android.env <<EOF
ANDROID_HOME=$ANDROID_SDK_ROOT
ANDROID_SDK_ROOT=$ANDROID_SDK_ROOT
JAVA_HOME=$ANDROID_JAVA_HOME
EOF
  chmod 644 /etc/qmlpars-android.env
  echo "==> 构建环境变量已固化到 /etc/qmlpars-android.env"
  inject_android_env_into_systemd "$ANDROID_SDK_ROOT" "$ANDROID_JAVA_HOME"

  # 构建链就绪自检（输出中文诊断）
  android_chain_self_check

  # 安装 android-app 工程依赖并补全原生工程
  if [ -d "$SRC_DIR/android-app" ]; then
    echo "==> 安装 android-app 工程依赖（Capacitor 6）..."
    ( cd "$SRC_DIR/android-app" && npm install ) \
      && echo "android-app 依赖安装完成" \
      || echo "WARN: android-app 依赖安装失败（APP 打包将不可用）"
    if [ ! -f "$SRC_DIR/android-app/android/gradlew" ]; then
      echo "==> android 原生工程不完整，重新生成（cap add android）..."
      mkdir -p "$SRC_DIR/android-app/www"
      [ ! -f "$SRC_DIR/android-app/www/index.html" ] && echo '<!DOCTYPE html><html><body>placeholder</body></html>' > "$SRC_DIR/android-app/www/index.html"
      rm -rf "$SRC_DIR/android-app/android"
      ( cd "$SRC_DIR/android-app" && ./node_modules/.bin/cap add android ) \
        && echo "android 原生工程生成完成" \
        || echo "WARN: cap add android 失败，APP 打包将不可用"
    fi
    [ -f "$SRC_DIR/android-app/android/gradlew" ] && chmod +x "$SRC_DIR/android-app/android/gradlew"
  else
    echo "WARN: 未找到 android-app 工程目录，APP 打包功能不可用"
  fi

  step_done "安装安卓构建链（Node≥18 + JDK17 + Android SDK）"
}

# 仅安装安卓构建链（不影响现有服务/密码）
if [ "$ANDROID_ONLY" = "1" ]; then
  SRC_DIR="$SCRIPT_DIR"
  TOTAL_STEPS=1
  CUR_STEP=0
  install_android_chain
  echo ""
  echo "==> 安卓构建链安装完成（--android-only）。现有服务未改动。"
  exit 0
fi

if [ -z "$PKG_MGR" ]; then
  echo "!! 未能识别当前系统的包管理器（apt/dnf/yum/zypper/pacman/apk）。"
  echo "   当前系统：${SYSTEM_NAME:-未知}"
  echo "   请在本脚本支持的发行版（Debian/Ubuntu/CentOS/RHEL 等）上运行，或手动安装依赖后重试。"
  exit 1
fi

echo "==> 当前系统：${SYSTEM_NAME:-未知}"
echo "==> 包管理器：$PKG_MGR"

# ---------- 1. 配置国内镜像源（清华 / 阿里云），加速依赖下载 ----------
configure_mirror() {
  if [ "$PKG_MGR" = "none" ]; then
    echo "    （当前系统没有可用的包管理器，跳过换源）"
    return 0
  fi
  echo "==> 配置国内软件源（清华 / 阿里云）..."
  # apt update 兜底：镜像源不可用（路径 404 / 网络受限 / 源文件被历史改坏）时
  # 自动改用官方源重试，避免 set -e 让整轮安装卡在第一步
  apt_update_safe() {
    if $PKG_UPDATE; then return 0; fi
    echo "    !! 镜像源更新失败，改用官方源（deb.debian.org / archive.ubuntu.com）重试..."
    local codename="${VERSION_CODENAME:-bookworm}"
    if [ "$ID" = "ubuntu" ]; then
      if [ -f /etc/apt/sources.list.d/ubuntu.sources ]; then
        cat > /etc/apt/sources.list.d/ubuntu.sources <<EOF
Types: deb
URIs: http://archive.ubuntu.com/ubuntu/
Suites: ${codename} ${codename}-updates ${codename}-backports
Components: main restricted universe multiverse
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg

Types: deb
URIs: http://security.ubuntu.com/ubuntu/
Suites: ${codename}-security
Components: main restricted universe multiverse
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg
EOF
      else
        cat > /etc/apt/sources.list <<EOF
deb http://archive.ubuntu.com/ubuntu/ ${codename} main restricted universe multiverse
deb http://archive.ubuntu.com/ubuntu/ ${codename}-updates main restricted universe multiverse
deb http://archive.ubuntu.com/ubuntu/ ${codename}-backports main restricted universe multiverse
deb http://security.ubuntu.com/ubuntu/ ${codename}-security main restricted universe multiverse
EOF
      fi
    else
      if [ -f /etc/apt/sources.list.d/debian.sources ]; then
        cat > /etc/apt/sources.list.d/debian.sources <<EOF
Types: deb
URIs: http://deb.debian.org/debian/
Suites: ${codename} ${codename}-updates
Components: main contrib non-free non-free-firmware
Signed-By: /usr/share/keyrings/debian-archive-keyring.gpg

Types: deb
URIs: http://deb.debian.org/debian-security/
Suites: ${codename}-security
Components: main contrib non-free non-free-firmware
Signed-By: /usr/share/keyrings/debian-archive-keyring.gpg
EOF
      else
        cat > /etc/apt/sources.list <<EOF
deb http://deb.debian.org/debian/ ${codename} main contrib non-free non-free-firmware
deb http://deb.debian.org/debian/ ${codename}-updates main contrib non-free non-free-firmware
deb http://deb.debian.org/debian-security/ ${codename}-security main contrib non-free non-free-firmware
EOF
      fi
    fi
    $PKG_UPDATE || echo "    !! 官方源同样不可用，继续安装（后续依赖下载可能失败）"
    return 0
  }
  case "$PKG_MGR" in
    apt)
      # 备份原 sources（仅首次）
      if [ ! -f /etc/apt/sources.list.bak ]; then
        cp /etc/apt/sources.list /etc/apt/sources.list.bak 2>/dev/null || true
      fi
      if [ -f /etc/os-release ]; then . /etc/os-release; fi
      # IS-6：Ubuntu 24.04+ / Debian 13 默认使用 DEB822 格式（/etc/apt/sources.list.d/*.sources），
      # 此时传统 /etc/apt/sources.list 为空或不存在，仅改 sources.list 会导致换源不生效。
      if [ -f /etc/apt/sources.list.d/ubuntu.sources ]; then
        cat > /etc/apt/sources.list.d/ubuntu.sources <<EOF
Types: deb
URIs: http://mirrors.tuna.tsinghua.edu.cn/ubuntu/
Suites: ${VERSION_CODENAME:-$(. /etc/os-release; echo $VERSION_CODENAME)} ${VERSION_CODENAME:-$(. /etc/os-release; echo $VERSION_CODENAME)}-updates ${VERSION_CODENAME:-$(. /etc/os-release; echo $VERSION_CODENAME)}-backports
Components: main restricted universe multiverse
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg

Types: deb
URIs: http://mirrors.tuna.tsinghua.edu.cn/ubuntu/
Suites: ${VERSION_CODENAME:-$(. /etc/os-release; echo $VERSION_CODENAME)}-security
Components: main restricted universe multiverse
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg
EOF
        apt_update_safe
        return
      fi
      # Debian 12/13 的 DEB822 格式为 /etc/apt/sources.list.d/debian.sources，
      # 只改传统 sources.list 会被系统忽略；这里同步覆盖
      if [ -f /etc/apt/sources.list.d/debian.sources ]; then
        DEB_VER="${VERSION_CODENAME:-bookworm}"
        # 备份原始文件，供换源失败时回滚
        [ -f /etc/apt/sources.list.d/debian.sources.bak ] || cp /etc/apt/sources.list.d/debian.sources /etc/apt/sources.list.d/debian.sources.bak 2>/dev/null || true
        # 用 http 协议：Debian/Ubuntu 精简镜像常缺 ca-certificates，https 源会整轮失败；
        # 完整性仍由 Release 签名（debian-archive-keyring）保证
        # 安全更新是独立仓库 debian-security，Suites 必须是 <代号>-security；
        # 若把 security 套件挂在 /debian/ 下会 404（Debian 12 实测）
        cat > /etc/apt/sources.list.d/debian.sources <<EOF
Types: deb
URIs: http://mirrors.tuna.tsinghua.edu.cn/debian/
Suites: ${DEB_VER} ${DEB_VER}-updates ${DEB_VER}-backports
Components: main contrib non-free non-free-firmware
Signed-By: /usr/share/keyrings/debian-archive-keyring.gpg

Types: deb
URIs: http://mirrors.tuna.tsinghua.edu.cn/debian-security/
Suites: ${DEB_VER}-security
Components: main contrib non-free non-free-firmware
Signed-By: /usr/share/keyrings/debian-archive-keyring.gpg
EOF
        apt_update_safe
        return
      fi
      # 清华源（Ubuntu/Debian 通用，传统 sources.list 格式）
      case "$ID" in
        ubuntu)
          cat > /etc/apt/sources.list <<EOF
deb http://mirrors.tuna.tsinghua.edu.cn/ubuntu/ ${VERSION_CODENAME:-$(. /etc/os-release; echo $VERSION_CODENAME)} main restricted universe multiverse
deb http://mirrors.tuna.tsinghua.edu.cn/ubuntu/ ${VERSION_CODENAME:-$(. /etc/os-release; echo $VERSION_CODENAME)}-updates main restricted universe multiverse
deb http://mirrors.tuna.tsinghua.edu.cn/ubuntu/ ${VERSION_CODENAME:-$(. /etc/os-release; echo $VERSION_CODENAME)}-backports main restricted universe multiverse
deb http://mirrors.tuna.tsinghua.edu.cn/ubuntu/ ${VERSION_CODENAME:-$(. /etc/os-release; echo $VERSION_CODENAME)}-security main restricted universe multiverse
EOF
          ;;
        *)
          # debian 系列
          DEB_VER="$(. /etc/os-release; echo $VERSION_CODENAME)"
          [ -z "$DEB_VER" ] && DEB_VER="bookworm"
          cat > /etc/apt/sources.list <<EOF
deb http://mirrors.tuna.tsinghua.edu.cn/debian/ ${DEB_VER} main contrib non-free non-free-firmware
deb http://mirrors.tuna.tsinghua.edu.cn/debian/ ${DEB_VER}-updates main contrib non-free non-free-firmware
deb http://mirrors.tuna.tsinghua.edu.cn/debian/ ${DEB_VER}-backports main contrib non-free non-free-firmware
deb http://mirrors.tuna.tsinghua.edu.cn/debian-security/ ${DEB_VER}-security main contrib non-free non-free-firmware
EOF
          ;;
      esac
      apt_update_safe
      ;;
    dnf|yum)
      if [ "$PKG_MGR" = "dnf" ]; then
        dnf config-manager --set-enabled powertools 2>/dev/null || dnf config-manager --set-enabled crb 2>/dev/null || true
        sed -i 's#^baseurl=.*mirrorlist.*#baseurl=https://mirrors.aliyun.com/centos-stream/$stream/BaseOS/$basearch/os/#g' /etc/yum.repos.d/*.repo 2>/dev/null || true
        # 阿里云镜像（CentOS/RHEL 通用写法）
        if [ -f /etc/yum.repos.d/CentOS-Linux-*.repo ] || [ -f /etc/yum.repos.d/centos*.repo ]; then
          for f in /etc/yum.repos.d/CentOS-Linux-*.repo /etc/yum.repos.d/centos*.repo; do
            [ -e "$f" ] || continue
            sed -i 's|^mirrorlist=|#mirrorlist=|g; s|^#baseurl=http://mirror.centos.org|baseurl=https://mirrors.aliyun.com/centos|g' "$f"
          done
        fi
        $PKG_UPDATE
      else
        sed -i 's|^mirrorlist=|#mirrorlist=|g; s|^#baseurl=http://mirror.centos.org|baseurl=https://mirrors.aliyun.com/centos|g' /etc/yum.repos.d/CentOS-*.repo 2>/dev/null || true
        $PKG_UPDATE
      fi
      ;;
    *)
      # zypper/pacman/apk 等：跳过换源，直接用默认
      echo "    （当前发行版使用默认源）"
      ;;
  esac
}
step_start "配置国内软件源（清华 / 阿里云）"
if [ "$SKIP_MIRROR" = "1" ]; then
  echo "==> 已通过 --no-mirror 跳过，保留现有系统软件源"
else
  configure_mirror
fi
step_done "配置国内软件源（清华 / 阿里云）"

###########################################################
# 阶段 1.5：确保 git 可用（后续 git clone 回退依赖 git）
###########################################################
ensure_git() {
  if command -v git >/dev/null 2>&1; then
    echo "git 已就绪: $(git --version 2>/dev/null | head -1)"
    return 0
  fi
  if [ "$PKG_MGR" = "none" ]; then
    echo "WARN: 当前系统没有可用的包管理器，无法自动安装 git；请手动安装 git，或把源码放到脚本同目录"
    return 1
  fi
  echo "==> 未检测到 git，尝试安装..."
  if [ "$PKG_INSTALL" = "apt-get install -y" ] || [ "$PKG_INSTALL" = "apt install -y" ]; then
    apt-get update >/dev/null 2>&1 || true
  fi
  if $PKG_INSTALL git >/dev/null 2>&1; then
    echo "git 安装完成: $(git --version 2>/dev/null | head -1)"
    return 0
  fi
  echo "WARN: git 安装失败，若后续需要 git clone 回退将不可用（可手动安装 git 后重试）"
  return 1
}
step_start "检查 git（源码下载失败时回退用）"
# git 只在“源码包下载失败、需要 git clone 回退”时才真正用到，
# 全新系统上装 git 往往要几分钟，因此这里只检查不安装，避免白等
if command -v git >/dev/null 2>&1; then
  echo "git 已就绪: $(git --version 2>/dev/null | head -1)"
else
  echo "==> 未检测到 git；源码包下载失败需要回退 clone 时会自动安装"
fi
step_done "检查 git（源码下载失败时回退用）"

###########################################################
# 阶段 2/10：交互设置（安装目录 / 端口 / 管理员密码）
# 功能    ：安装前收集本地部署参数，密码以 * 号回显、二次确认；
#           对外域名统一在后台「系统设置」填写，安装脚本不再询问
# 出错排查：输入值会立即校验；密码至少 6 位且两次一致
###########################################################
step_start "交互设置（安装目录 / 端口 / 管理员密码）"

# 迁移模式：从数据包内 .env 读取旧端口作为默认值
OLD_PORT=""
if [ "$DATA_MODE" = "1" ] && [ -f "$SCRIPT_DIR/$PKG_NAME" ]; then
  TMP_ENV="/tmp/qmlpars_env_check"
  rm -rf "$TMP_ENV"; mkdir -p "$TMP_ENV"
  tar xzf "$SCRIPT_DIR/$PKG_NAME" -C "$TMP_ENV" ./.env 2>/dev/null || true
  if [ -f "$TMP_ENV/.env" ]; then
    OLD_PORT="$(grep '^PORT=' "$TMP_ENV/.env" | tail -1 | sed 's/^PORT=//' | tr -d '\r\n ')"
    echo "==> 迁移模式：检测到原配置 端口=${OLD_PORT:-无}"
  fi
  rm -rf "$TMP_ENV"
fi

# 交互终端判断：非 TTY（面板/管道执行）时全部使用默认值，避免卡死
TTY_OUT=/dev/tty
[ -w /dev/tty ] || TTY_OUT=/dev/stderr
NON_INTERACTIVE=0

if [ ! -t 0 ]; then
  NON_INTERACTIVE=1
  echo
  echo "==> 检测到非交互终端，将使用默认配置（如需自定义请用 SSH 终端执行）"
  HOME_DIR="${QMLPARS_HOME:-/wwwroot/qmlpars}"
  PORT="${OLD_PORT:-7081}"
  ADMIN_PWD="admin123456"
  case "${QMLPARS_INSTALL_MODE:-auto}" in
    fresh) MIGRATE_ZIP="" ;;
    migrate)
      if [ -z "$MIGRATE_ZIP" ]; then
        echo "!! 已指定 QMLPARS_INSTALL_MODE=migrate，但未找到迁移包。"
        echo "   请用 QMLPARS_MIGRATE_ZIP=<路径> 指定，或把 qmlpars-migrate-*.zip 放到脚本同目录。"
        exit 1
      fi
      MIGRATE_EXPLICIT=1
      ;;
    auto|"") ;;
    *) echo "!! QMLPARS_INSTALL_MODE 只能是 fresh / migrate / auto"; exit 1 ;;
  esac
  echo "WARN: 非交互模式使用初始密码 admin123456，安装完成后请立即在后台修改"
else
  echo
  DEFAULT_HOME="${QMLPARS_HOME:-/wwwroot/qmlpars}"
  tui_input "请输入安装目录" "$DEFAULT_HOME"
  HOME_DIR="${REPLY:-$DEFAULT_HOME}"
  echo "==> 安装目录：$HOME_DIR"

  PORT_DEF="${OLD_PORT:-7081}"
  PORT=""
  tui_input "请输入内部监听端口" "$PORT_DEF"
  PORT="${REPLY:-$PORT_DEF}"
  while ! [[ "$PORT" =~ ^[0-9]+$ ]] || [ "$PORT" -lt 1 ] || [ "$PORT" -gt 65535 ]; do
    PORT_DEF="${OLD_PORT:-7081}"
    tui_input "端口必须是 1-65535 的数字，请重新输入" "$PORT_DEF"
    PORT="${REPLY:-$PORT_DEF}"
  done
  echo "==> 内部监听端口：$PORT"

  # 安装模式向导：全新使用 / 导入原服务器数据（迁移包）
  case "${QMLPARS_INSTALL_MODE:-auto}" in
    fresh)
      MIGRATE_ZIP=""
      echo "==> QMLPARS_INSTALL_MODE=fresh：按全新安装"
      ;;
    migrate)
      if [ -z "$MIGRATE_ZIP" ]; then
        echo "!! 已指定 QMLPARS_INSTALL_MODE=migrate，但未找到迁移包。"
        echo "   请用 QMLPARS_MIGRATE_ZIP=<路径> 指定，或把 qmlpars-migrate-*.zip 放到脚本同目录。"
        exit 1
      fi
      echo "==> QMLPARS_INSTALL_MODE=migrate：将导入 $MIGRATE_ZIP"
      ;;
    *)
      if [ -n "$MIGRATE_ZIP" ]; then
        if ! tui_yesno "检测到迁移包：$(basename "$MIGRATE_ZIP")

是否导入原服务器的数据（数据库 + 上传图片）？
选择“否”将按全新系统安装。"; then
          MIGRATE_ZIP=""
          echo "==> 已选择全新使用，忽略迁移包"
        else
          MIGRATE_EXPLICIT=1
        fi
      elif tui_yesno "是否导入原服务器数据（迁移包）？

选择“否”将按全新系统安装。" no; then
        while true; do
          tui_input "请输入迁移包路径（qmlpars-migrate-*.zip）" ""
          MIGRATE_ZIP="$REPLY"
          if [ -z "$MIGRATE_ZIP" ]; then
            echo "==> 未输入路径，按全新安装继续"
            break
          fi
          case "$MIGRATE_ZIP" in
            /*) ;;
            *) MIGRATE_ZIP="$(pwd)/$MIGRATE_ZIP" ;;
          esac
          if [ -f "$MIGRATE_ZIP" ]; then
            MIGRATE_EXPLICIT=1
            echo "==> 已选择导入迁移包：$MIGRATE_ZIP"
            break
          fi
          echo "!! 文件不存在：$MIGRATE_ZIP"
          if ! tui_yesno "是否重新输入迁移包路径？"; then
            MIGRATE_ZIP=""
            echo "==> 已取消导入，按全新安装继续"
            break
          fi
        done
      fi
      ;;
  esac

  # 交互式设置管理员初始密码（* 号回显；支持 whiptail/dialog 密码框）
  read_admin_password() {
    local prompt="$1" char pass=""
    while true; do
      pass=""
      if [ -n "$TUI_BIN" ]; then
        tui_password "$prompt"
        pass="$REPLY"
      else
        printf '%s' "$prompt" >"$TTY_OUT"
        while IFS= read -r -s -n1 char; do
          if [ -z "$char" ]; then
            break
          elif [ "$char" = $'\177' ] || [ "$char" = $'\b' ]; then
            if [ -n "$pass" ]; then pass="${pass%?}"; printf '\b \b' >"$TTY_OUT"; fi
          else
            pass+="$char"; printf '*' >"$TTY_OUT"
          fi
        done
      fi
      echo >"$TTY_OUT"
      if [ ${#pass} -lt 6 ]; then
        echo "!! 密码至少 6 位，请重新输入" >"$TTY_OUT"
        continue
      fi
      ADMIN_PWD="$pass"
      return 0
    done
  }
  read_admin_password '请设置管理员登录密码（至少6位，输入以 * 代替）： '
  ADMIN_PWD1="$ADMIN_PWD"
  read_admin_password '再次确认密码： '
  ADMIN_PWD2="$ADMIN_PWD"
  while [ "$ADMIN_PWD1" != "$ADMIN_PWD2" ]; do
    echo "!! 两次输入不一致，请重新输入" >"$TTY_OUT"
    read_admin_password '请设置管理员登录密码（至少6位）： '
    ADMIN_PWD1="$ADMIN_PWD"
    read_admin_password '再次确认密码： '
    ADMIN_PWD2="$ADMIN_PWD"
  done
fi
step_done "交互设置（安装目录 / 端口 / 管理员密码）"

echo "==> 安装目录：$HOME_DIR"
echo "==> 内部监听端口：$PORT"

###########################################################
# 阶段 3/10：解压安装包到安装目录
# 功能    ：优先用同目录 qmlpars.tar.gz（本地），其次同目录源码，最后联网下载
# 出错排查：tar 包缺失/损坏 -> 检查同目录是否有 qmlpars.tar.gz
#           权限不足 -> 用 root 执行本脚本
###########################################################
step_start "解压安装包到 $HOME_DIR"
# 精简镜像（如 debian:12-slim）可能既没有 wget 也没有 curl，导致源码下载全部失败；
# 这里先补齐下载工具，后续 Node.js / 依赖下载也依赖它
ensure_download_tool || exit 1
if [ -f "$SCRIPT_DIR/$PKG_NAME" ]; then
  echo "==> 检测到本地安装包 $PKG_NAME，解压到 $HOME_DIR"
  safe_rm_home
  mkdir -p "$HOME_DIR"
  tar xzf "$SCRIPT_DIR/$PKG_NAME" -C "$HOME_DIR"
  SRC_DIR="$HOME_DIR"
elif [ -f "$SCRIPT_DIR/index.js" ]; then
  echo "==> 本目录已含源码，直接使用"
  SRC_DIR="$SCRIPT_DIR"
else
  # 源码获取顺序：自定义地址 -> Gitee main 源码归档 -> GitHub main 源码归档 -> git clone
  # Release 包此前长期 404，改为直接下载仓库 archive（始终是最新 main 分支），
  # Gitee/GitHub 归档包顶层带 qmlpars-main/，解压后会自动提升一层。
  TMP_PKG="$(mktemp /tmp/qmlpars-src-XXXXXX.tar.gz)"
  DL_OK=0
  DL_URLS=()
  if [ -n "${QMLPARS_PKG_URL:-}" ]; then
    case "$QMLPARS_PKG_URL" in
      *.tar.gz|*.tgz) DL_URLS+=("$QMLPARS_PKG_URL") ;;
      */) DL_URLS+=("${QMLPARS_PKG_URL}${PKG_NAME}") ;;
      *) DL_URLS+=("${QMLPARS_PKG_URL}/${PKG_NAME}") ;;
    esac
  fi
  DL_URLS+=(
    "https://gitee.com/dj_rolin/qmlpars/repository/archive/main.tar.gz"
    "https://github.com/djrolin2023/qmlpars/archive/refs/heads/main.tar.gz"
  )
  for PKG_URL in "${DL_URLS[@]}"; do
    echo "==> 尝试下载源码： $PKG_URL"
    rm -f "$TMP_PKG"
    if ! dl_file "$PKG_URL" "$TMP_PKG" 180; then
      echo "    !! 该源下载失败，尝试下一个源..."
      continue
    fi
    # 校验：必须是可解压的 tar.gz 且包含 index.js，避免把 404 页面当成安装包
    if tar tzf "$TMP_PKG" 2>/dev/null | grep -qE '(^|/)index\.js$'; then
      DL_OK=1
      break
    fi
    echo "    !! 下载内容不是有效源码包，尝试下一个源..."
  done
  if [ "$DL_OK" -eq 1 ]; then
    safe_rm_home
    mkdir -p "$HOME_DIR"
    tar xzf "$TMP_PKG" -C "$HOME_DIR"
    # 归档包带一层目录（如 qmlpars-main/）时，把内容提升到安装根目录
    if [ ! -f "$HOME_DIR/index.js" ]; then
      SRC_INNER="$(find "$HOME_DIR" -maxdepth 2 -name index.js -type f 2>/dev/null | head -n 1 || true)"
      if [ -n "$SRC_INNER" ]; then
        SRC_INNER="$(dirname "$SRC_INNER")"
        if [ "$SRC_INNER" != "$HOME_DIR" ]; then
          echo "==> 检测到归档目录 $(basename "$SRC_INNER")，自动提升到 $HOME_DIR"
          ( shopt -s dotglob; mv "$SRC_INNER"/* "$HOME_DIR"/ )
          rmdir "$SRC_INNER" 2>/dev/null || true
        fi
      fi
    fi
    if [ ! -f "$HOME_DIR/index.js" ]; then
      echo "!! 源码包结构异常：未找到 index.js，安装中止"
      rm -f "$TMP_PKG"
      exit 1
    fi
    SRC_DIR="$HOME_DIR"
    rm -f "$TMP_PKG"
    echo "==> 源码下载并解压完成"
  else
    echo "!! 源码包下载失败，自动回退到 git clone 源码..."
    # 回退：直接从 Gitee / GitHub 克隆源码到安装目录（无需预打包 tar）
    ensure_git || true
    GIT_OK=0
    safe_rm_home
    mkdir -p "$HOME_DIR"
    # 依次尝试：gitee（国内快） -> github 直连 -> github 镜像（gitclone.com）
    for GIT_URL in "https://gitee.com/dj_rolin/qmlpars.git" "https://github.com/djrolin2023/qmlpars.git" "https://gitclone.com/github.com/djrolin2023/qmlpars.git"; do
      echo "==> 尝试 git clone 源码： $GIT_URL"
      if command -v git >/dev/null 2>&1; then
        if git clone --depth 1 "$GIT_URL" "$HOME_DIR" 2>/dev/null; then
          GIT_OK=1
          # 把 clone 下来的仓库内容作为源码根（仓库根即项目根）
          SRC_DIR="$HOME_DIR"
          break
        fi
      else
        echo "    !! 未检测到 git 命令，无法 clone 源码"
      fi
      echo "    !! 该源克隆失败，尝试下一个源..."
    done
    if [ "$GIT_OK" -ne 1 ]; then
      echo "!! 源码包下载与 git clone 均失败（gitee / github 均不可达），请检查网络后重试。"
      echo "   也可手动 clone 后进入目录执行： bash install.sh"
      exit 1
    fi
    echo "==> 已从源码仓库克隆成功，跳过 tar 解压"
  fi
fi
step_done "解压安装包到 $HOME_DIR"

# 修正权限
chmod 755 "$SRC_DIR" 2>/dev/null || true
chmod 644 "$SRC_DIR/.env.example" 2>/dev/null || true
# 确保运行时目录存在（git clone 的仓库不含 data/ uploads/）
mkdir -p "$SRC_DIR/data" "$SRC_DIR/uploads/assets" 2>/dev/null || true
chmod -R u+rwX,g+rX "$SRC_DIR/data" "$SRC_DIR/uploads" "$SRC_DIR/uploads/assets" 2>/dev/null || true
chmod -R u+rwX,g+rX,o+rX "$SRC_DIR"/*.js "$SRC_DIR"/*.json "$SRC_DIR"/start.sh "$SRC_DIR"/install.sh "$SRC_DIR"/qm 2>/dev/null || true

# 生成 .env（若不存在则用 .env.example 复制）
if [ ! -f "$SRC_DIR/.env" ]; then
  if [ -f "$SRC_DIR/.env.example" ]; then
    cp "$SRC_DIR/.env.example" "$SRC_DIR/.env"
  else
    touch "$SRC_DIR/.env"
  fi
fi
chmod 600 "$SRC_DIR/.env" 2>/dev/null || true

# 把端口写入 .env；BASE_URL 不在安装时写死，统一由后台「系统设置」填写
set_env() {
  local key="$1" val="$2"
  # 用 | 作 sed 分隔符：避免用户输入含 # 时 sed 命令 garbled
  if grep -q "^${key}=" "$SRC_DIR/.env" 2>/dev/null; then
    sed -i "s|^${key}=.*|${key}=${val}|" "$SRC_DIR/.env"
  else
    echo "${key}=${val}" >> "$SRC_DIR/.env"
  fi
}
set_env PORT "$PORT"
set_env ADMIN_USERNAME "admin"

###########################################################
# 阶段 4/10：安装 Node.js（≥ 18，脚本内置 22）
# 功能    ：系统无 node 或版本 <22.5 时自动安装（nodesource 官方源）
# 项目硬性要求：Node.js ≥ 22.5（db.js 使用内置 node:sqlite）
# 出错排查：安装失败 -> 检查网络是否能访问 nodesource.com
###########################################################
step_start "安装 Node.js（≥ 22.5，脚本内置 22.x 最新版）"
# 优先用 NodeSource 官方源安装；NodeSource 不可达（网络被墙 / 发行版过旧）时，
# 回退直接下载 Node 22 官方二进制包，保证全新系统一定能装上可用版本。
install_node_nodesource() {
  case "$PKG_MGR" in
    apt)
      export DEBIAN_FRONTEND=noninteractive
      $PKG_INSTALL curl ca-certificates gnupg >/dev/null 2>&1 || true
      dl_stdout https://deb.nodesource.com/setup_22.x 90 | bash - >/dev/null 2>&1 || true
      $PKG_INSTALL nodejs >/dev/null 2>&1 || true
      ;;
    dnf|yum)
      dl_stdout https://rpm.nodesource.com/setup_22.x 90 | bash - >/dev/null 2>&1 || true
      $PKG_INSTALL nodejs >/dev/null 2>&1 || true
      ;;
    zypper)
      $PKG_INSTALL nodejs22 npm22 >/dev/null 2>&1 || $PKG_INSTALL nodejs npm >/dev/null 2>&1 || true
      ;;
    pacman)
      $PKG_INSTALL nodejs npm >/dev/null 2>&1 || true
      ;;
    apk)
      $PKG_INSTALL nodejs npm >/dev/null 2>&1 || $PKG_INSTALL nodejs-current npm >/dev/null 2>&1 || true
      ;;
  esac
}

install_node_tarball() {
  local arch="" dir="" base="" sums="" file="" src=""
  case "$(uname -m)" in
    x86_64|amd64) arch="linux-x64" ;;
    aarch64|arm64) arch="linux-arm64" ;;
    armv7l|armv8l) arch="linux-armv7l" ;;
    ppc64le) arch="linux-ppc64le" ;;
    s390x) arch="linux-s390x" ;;
    *) echo "!! 暂不支持的 CPU 架构：$(uname -m)"; return 1 ;;
  esac
  dir="$(mktemp -d /tmp/qmlpars-node-XXXXXX)"
  # 依次尝试：npmmirror 二进制镜像（国内快）-> Node 官方站
  for base in "https://registry.npmmirror.com/-/binary/node" "https://nodejs.org/dist"; do
    sums="$dir/SHASUMS256.txt"
    rm -f "$sums"
    if ! dl_file "$base/latest-v22.x/SHASUMS256.txt" "$sums" 60; then
      echo "    !! $base 索引下载失败，换下一个源..."
      continue
    fi
    file="$(awk -v a="$arch" '$2 ~ ("^node-v22\\.[0-9.]+-" a "\\.tar\\.gz$") {print $2}' "$sums" | head -n 1)"
    if [ -z "$file" ]; then
      echo "    !! $base 未找到 $arch 的 Node 22 安装包，换下一个源..."
      continue
    fi
    echo "==> 下载 Node 22 二进制包：$base/latest-v22.x/$file"
    if ! dl_file "$base/latest-v22.x/$file" "$dir/$file" 600; then
      echo "    !! 下载失败，换下一个源..."
      continue
    fi
    if command -v sha256sum >/dev/null 2>&1; then
      if ! ( cd "$dir" && awk -v f="$file" '$2==f' SHASUMS256.txt | sha256sum -c - >/dev/null 2>&1 ); then
        echo "    !! 安装包校验失败，换下一个源..."
        continue
      fi
    fi
    if ! tar xzf "$dir/$file" -C "$dir" >/dev/null 2>&1; then
      echo "    !! 解压失败，换下一个源..."
      continue
    fi
    src="$dir/${file%.tar.gz}"
    if [ ! -x "$src/bin/node" ]; then
      echo "    !! 安装包结构异常，换下一个源..."
      continue
    fi
    mkdir -p /usr/local/bin /usr/local/lib/node_modules
    install -m 755 "$src/bin/node" /usr/local/bin/node
    rm -rf /usr/local/lib/node_modules/npm
    cp -R "$src/lib/node_modules/npm" /usr/local/lib/node_modules/npm
    ln -sf ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm
    ln -sf ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx
    rm -rf "$dir" 2>/dev/null || true
    echo "==> Node 22 二进制包已安装到 /usr/local/bin"
    return 0
  done
  rm -rf "$dir" 2>/dev/null || true
  return 1
}

need_node=0
node_version_ok || need_node=1
if [ "$need_node" -eq 1 ]; then
  if [ "$PKG_MGR" = "none" ]; then
    echo "!! 未检测到 Node.js ≥ 22.5，且当前系统没有可用的包管理器，脚本无法自动安装。"
    echo "   请手动安装 Node.js（必须是 22.5 及以上，"
    echo "   项目使用内置 node:sqlite）；安装后执行 node -v 确认，再重新运行本脚本。"
    exit 1
  fi
  ensure_download_tool || exit 1
  echo "==> 安装 Node.js 22（NodeSource 源）..."
  install_node_nodesource
  if ! node_version_ok; then
    echo "==> NodeSource 安装未成功（当前 $(node -v 2>/dev/null || echo 未安装)），改用官方二进制包 ..."
    install_node_tarball || true
    hash -r 2>/dev/null || true
  fi
  if ! node_version_ok; then
    echo "!! Node.js 安装失败或版本过低（项目要求 ≥ 22.5，当前：$(node -v 2>/dev/null || echo 未安装)）"
    echo "   可手动处理后重新执行本脚本，例如："
    echo "     curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y nodejs"
    echo "   或从 https://nodejs.org/dist/latest-v22.x/ 下载对应架构包解压到 /usr/local"
    exit 1
  fi
fi
echo "==> Node 版本: $(node -v)，npm $(npm -v)"
step_done "安装 Node.js 22"

# 探测 node 绝对路径（供 systemd ExecStart 使用，兼容 /usr/bin 与 /usr/local/bin）
NODE_BIN="$(command -v node)"
[ -z "$NODE_BIN" ] && NODE_BIN="/usr/local/bin/node"

###########################################################
# 阶段 5/10：安装 npm 依赖（务必在生成密码哈希之前）
# 功能    ：先装编译工具（better-sqlite3 需本地编译），再 npm install
# 出错排查：npm install 失败 -> 看上方错误，检查网络 / 编译环境（g++/make/python3）
###########################################################
step_start "安装 npm 依赖"
# 依赖以纯 JS + sharp（自带预编译 libvips 二进制）为主，通常不需要本地编译；
# 若一开始就装 build-essential / libvips-dev，在低配机/容器上会白等十几分钟，
# 因此改为失败后再补装编译工具重试。
install_build_deps() {
  echo "==> npm 安装失败，补装编译依赖后重试（python3 / make / g++ / libvips）..."
  case "$PKG_MGR" in
    # 注意：Debian/Ubuntu 无 libvips 虚包，正确包名为 libvips42（运行时）+ libvips-dev（头文件）
    apt) $PKG_INSTALL python3 make g++ build-essential libvips42 libvips-dev >/dev/null 2>&1 || true ;;
    dnf|yum) $PKG_INSTALL python3 make gcc-c++ vips vips-devel >/dev/null 2>&1 || true ;;
    zypper) $PKG_INSTALL python3 make gcc-c++ libvips-devel >/dev/null 2>&1 || true ;;
    pacman) $PKG_INSTALL python3 make gcc libvips >/dev/null 2>&1 || true ;;
    apk) $PKG_INSTALL python3 make g++ vips-dev >/dev/null 2>&1 || true ;;
  esac
}

echo "==> 安装 npm 依赖（项目运行所需全部依赖，自动下载并部署）..."
cd "$SRC_DIR"
# 使用国内 npm 镜像（npmmirror），加速下载并避免官方源超时
NPM_REGISTRY="https://registry.npmmirror.com"
npm config set registry "$NPM_REGISTRY" >/dev/null 2>&1 || true
echo "   npm registry -> $NPM_REGISTRY"
# sharp 等原生模块预编译二进制走 npmmirror 二进制镜像，避免访问 github 超时
export npm_config_registry="$NPM_REGISTRY"
export npm_config_sharp_binary_host="https://registry.npmmirror.com/-/binary/sharp"
export npm_config_sharp_libvips_binary_host="https://registry.npmmirror.com/-/binary/sharp-libvips"
# 失败自动重试（最多 3 次），--no-audit/--no-fund 减少噪音；用 --omit=dev 仅装生产依赖
NPM_TRIES=3
for i in $(seq 1 $NPM_TRIES); do
  echo "   [npm] 第 $i/$NPM_TRIES 次尝试..."
  if npm install --omit=dev --no-audit --no-fund --registry="$NPM_REGISTRY"; then
    echo "   [npm] 安装成功"
    break
  fi
  if [ "$i" = "$NPM_TRIES" ]; then
    echo "!! npm install 多次失败，请检查网络或编译环境（g++/make/python3/libvips）"
    exit 1
  fi
  install_build_deps
  sleep 2
done

# 校验关键依赖是否就位（缺一个就报错退出，避免部署后功能缺失）
# 注：本项目用内置 crypto 做密码哈希，不依赖 bcryptjs
echo "==> 校验关键运行依赖..."
# 注：本项目已迁移到 Node ≥22.5 内置的 node:sqlite（见 db.js），不依赖 better-sqlite3
for dep in sharp qr-image express; do
  if [ ! -d "node_modules/$dep" ]; then
    echo "!! 依赖缺失：$dep 未安装成功，项目将无法正常运行"
    exit 1
  fi
done
echo "   关键依赖均已就位：sharp / qr-image / express"

echo "==> 安装 PM2（非 systemd 环境的启动/守护依赖）..."
if ! command -v pm2 >/dev/null 2>&1; then
  npm install -g pm2 --registry="$NPM_REGISTRY" >/dev/null 2>&1 || npm install -g pm2 >/dev/null 2>&1 || true
fi
if command -v pm2 >/dev/null 2>&1; then
  echo "   PM2 已就绪：$(pm2 -v)"
else
  echo "   WARN: PM2 安装失败；非 systemd 环境将无法使用 start.sh 启动"
fi
step_done "安装编译依赖与 npm 依赖"

# 迁移包导入：全新安装自动导入；已有数据库时仅允许“显式选择导入”或 QMLPARS_MIGRATE_ZIP，避免误覆盖
if [ -n "$MIGRATE_ZIP" ]; then
  if [ -f "$SRC_DIR/data/vehicles.db" ] && [ -z "${QMLPARS_MIGRATE_ZIP:-}" ] && [ "${QMLPARS_INSTALL_MODE:-auto}" != "migrate" ] && [ "$MIGRATE_EXPLICIT" != "1" ]; then
    echo "!! 检测到迁移包 $(basename "$MIGRATE_ZIP")，但安装目录已有数据库，已跳过自动导入。"
    echo "   如确需用它覆盖数据，请显式指定：QMLPARS_MIGRATE_ZIP=$MIGRATE_ZIP bash install.sh"
    MIGRATE_ZIP=""
  fi
fi
if [ -n "$MIGRATE_ZIP" ]; then
  echo "==> 检测到迁移包：$(basename "$MIGRATE_ZIP")"
  if ! import_migration_package "$MIGRATE_ZIP"; then
    echo "!! 迁移包导入失败，安装中止（服务尚未启动，避免以空数据运行）。"
    echo "   请检查密码/文件完整性；加密包可用 QMLPARS_BACKUP_PASSWORD=<密码> 传入。"
    echo "   或移走迁移包后重试全新安装。"
    exit 1
  fi
  echo "==> 迁移数据已就位，首次启动后生效（管理员密码仍以本次设置为准）"
else
  echo "==> 未检测到迁移包，按全新安装继续"
fi

###########################################################
# 阶段 6/10：设置管理员密码（生成哈希写入 .env）
# 功能    ：用 auth.js 的 hashPassword 生成哈希，防空校验 + 最多重试 3 次
# 出错排查：提示"无法生成密码哈希" -> 检查 node 可执行、auth.js 存在
###########################################################
step_start "设置管理员密码"
echo "==> 生成管理员密码哈希并写入 .env ..."
for i in 1 2 3; do
  ADMIN_HASH="$($NODE_BIN -e "const {hashPassword}=require('./auth'); process.stdout.write(hashPassword(process.argv[1]))" "$ADMIN_PWD" 2>/dev/null || true)"
  if [ -n "$ADMIN_HASH" ] && echo "$ADMIN_HASH" | grep -q ':'; then break; fi
  echo "!! 第 $i 次生成哈希失败，重试..."
  sleep 1
done
if [ -z "$ADMIN_HASH" ] || ! echo "$ADMIN_HASH" | grep -q ':'; then
  echo "!! 无法生成密码哈希（auth 模块异常），安装中止。"
  exit 1
fi
# 清空明文（若有），写入哈希
sed -i '/^ADMIN_PASSWORD=/d' "$SRC_DIR/.env" 2>/dev/null || true
set_env ADMIN_PASSWORD_HASH "$ADMIN_HASH"
echo "==> 管理员密码已设置（登录 /admin 使用你刚才输入的密码）"
step_done "设置管理员密码"

###########################################################
# 阶段 7/10：安装 qm 命令行控制面板
# 功能    ：把 qm 脚本装到 /usr/local/bin/qm，注入安装目录
# 出错排查：提示"未找到 qm 脚本" -> 检查 tar 包内是否含 qm 文件
###########################################################
step_start "安装 qm 命令行控制面板"
echo "==> 安装 qm 命令行控制面板 ..."
# IS-11：管道 bash <(curl) 执行时 $SRC_DIR/qm 可能尚未就位，需回退到脚本同目录或 HOME_DIR
QM_SRC="$SRC_DIR/qm"
if [ ! -f "$QM_SRC" ] && [ -f "$SCRIPT_DIR/qm" ]; then QM_SRC="$SCRIPT_DIR/qm"; fi
if [ ! -f "$QM_SRC" ] && [ -f "$HOME_DIR/qm" ]; then QM_SRC="$HOME_DIR/qm"; fi
if [ -f "$QM_SRC" ]; then
  install -m 755 "$QM_SRC" /usr/local/bin/qm
  # 让 qm 知道安装目录
  sed -i "s#^QMLPARS_HOME=.*#QMLPARS_HOME=\"$SRC_DIR\"#" /usr/local/bin/qm 2>/dev/null || true
  echo "==> qm 命令已安装，终端输入 qm 即可管理本系统"
else
  echo "!! 未找到 qm 脚本，跳过（不影响服务运行）"
fi
step_done "安装 qm 命令行控制面板"

###########################################################
# 阶段 8/10：注册 systemd 服务并启动后端
# 功能    ：写入 qmlpars.service，设置开机自启，用 env -i 隔离环境启动
# 出错排查：启动失败 -> journalctl -u qmlpars -n 50 查看日志
#           确认 node 路径正确、node_modules 已装
###########################################################
step_start "注册系统服务并启动后端"
SERVICE_NAME="qmlpars"

if [ ! -d /run/systemd/system ] || ! command -v systemctl >/dev/null 2>&1; then
  echo "==> 未检测到可用的 systemd，使用 PM2 启动后端"
  if command -v pm2 >/dev/null 2>&1; then
    bash "$SRC_DIR/start.sh" || echo "   WARN: start.sh 启动失败，请稍后手动执行 bash $SRC_DIR/start.sh"
  else
    echo "   WARN: PM2 未安装，请手动安装后执行 bash $SRC_DIR/start.sh"
  fi
else
  echo "==> 写入 /etc/systemd/system/${SERVICE_NAME}.service"
  cat > /etc/systemd/system/${SERVICE_NAME}.service <<EOF
[Unit]
Description=QianMing License Plate Automatic Recognition System
After=network.target

[Service]
Type=simple
User=root
WorkingDirectory=${SRC_DIR}
# HOME 不硬编码 /root：非 root 用户安装时，env -i 隔离环境下 HOME 必须是运行用户的 home，
# 否则 node:sqlite / gradle 等写入 $HOME/.cache 会 EPERM
ExecStart=/usr/bin/env -i PATH=/usr/local/bin:/usr/bin:/bin HOME=${HOME:-/root} ${NODE_BIN} ${SRC_DIR}/index.js
Restart=always
RestartSec=3
Environment=NODE_ENV=production
# IS-15：兜底加载 Android 构建链环境变量（文件不存在也不报错）
EnvironmentFile=-/etc/qmlpars-android.env

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
  systemctl enable ${SERVICE_NAME}
  systemctl restart ${SERVICE_NAME}
  sleep 3
  if ! systemctl is-active --quiet ${SERVICE_NAME}; then
    echo "!! 后端服务启动失败，查看： journalctl -u ${SERVICE_NAME} -n 50"
    exit 1
  fi
  echo "==> 后端服务已启动 ✓"
fi

# 启动后健康检查：确认端口真的能响应，避免“脚本跑完但页面打不开”的假成功
echo "==> 检查后端是否可访问（http://127.0.0.1:${PORT}/）..."
HEALTH_OK=0
for i in $(seq 1 20); do
  if command -v curl >/dev/null 2>&1; then
    curl -fsS -m 3 -o /dev/null "http://127.0.0.1:${PORT}/" 2>/dev/null && { HEALTH_OK=1; break; }
  elif command -v wget >/dev/null 2>&1; then
    wget -q -T 3 -O /dev/null "http://127.0.0.1:${PORT}/" 2>/dev/null && { HEALTH_OK=1; break; }
  else
    HEALTH_OK=1; break
  fi
  sleep 2
done
if [ "$HEALTH_OK" != "1" ]; then
  echo "!! 后端未能在 http://127.0.0.1:${PORT}/ 响应，安装未成功"
  echo "   请查看日志定位原因："
  if command -v systemctl >/dev/null 2>&1 && [ -f /etc/systemd/system/${SERVICE_NAME}.service ]; then
    echo "     journalctl -u ${SERVICE_NAME} -n 50"
  else
    echo "     pm2 logs qmlpars --lines 50"
    echo "     cat ${SRC_DIR}/logs/*.log 2>/dev/null | tail -n 50"
  fi
  echo "   常见原因：端口被占用（改端口重装）、依赖安装不完整（cd ${SRC_DIR} && npm install）"
  exit 1
fi
echo "==> 后端已响应 ✓"
step_done "注册系统服务并启动后端"

# 阶段 8.5/10：安卓构建链（函数定义见下方「install_android_chain」）
install_android_chain

# 域名、反向代理与 HTTPS 证书不在安装脚本内处理：
# - 对外访问地址：安装后到后台「系统设置」填写 BASE_URL
# - 反向代理/HTTPS：用后台「域名证书」面板或外部反向代理配置
# 安装脚本只保证服务本体在任何系统上都装好、能启动。

###########################################################
# 阶段 9/10：生成安装信息中文面板
# 功能    ：汇总显示访问地址 / 账号 / 端口 / 目录等关键信息
###########################################################
step_start "生成安装信息面板"

detect_server_ip() {
  local ip=""
  if command -v hostname >/dev/null 2>&1; then
    ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
  fi
  if [ -z "$ip" ] && command -v ip >/dev/null 2>&1; then
    ip="$(ip -4 addr show scope global 2>/dev/null | awk '/inet / {split($2,a,"/"); print a[1]; exit}')"
  fi
  [ -z "$ip" ] && ip="127.0.0.1"
  echo "$ip"
}
SERVER_IP="$(detect_server_ip)"
BASE_HINT="http://${SERVER_IP}:${PORT}"

echo ""
echo "============================================================"
echo "  QianMing 车牌识别系统 安装完成"
if [ "$DATA_MODE" = "1" ]; then
  echo "  （迁移模式：原有数据与配置已导入）"
fi
echo "============================================================"
echo "  引导页     : ${BASE_HINT}/"
echo "  前台识别页 : ${BASE_HINT}/cpsb"
echo "  后台管理   : ${BASE_HINT}/admin"
echo "  管理员账号 : admin"
if [ "$NON_INTERACTIVE" = "1" ]; then
  echo "  管理员密码 : ${ADMIN_PWD}（非交互安装默认值，请登录后立即修改）"
else
  echo "  管理员密码 : (你安装时设置的密码，本处不显示)"
fi
echo "  监听端口   : ${PORT}"
echo "  安装目录   : ${SRC_DIR}"
echo "  数据目录   : ${SRC_DIR}/data"
echo ""
echo "  对外域名   : 请在后台「系统设置」填写 BASE_URL"
echo "  反向代理   : 如需域名/HTTPS，请在后台「域名证书」或外部反向代理中配置"
echo "  后端日志   : systemd 环境用 journalctl -u ${SERVICE_NAME} -f"
echo "  管理命令   : 终端输入 qm 打开控制面板"
echo "              （改密码 / 改端口 / 重启服务等）"
echo "============================================================"
echo " 提示：请先登录后台填写系统域名与百度/腾讯 OCR 密钥，车牌识别方可使用。"
echo ""
step_done "生成安装信息面板"
step_finish
echo "所有步骤已完成，系统可正常使用。"
