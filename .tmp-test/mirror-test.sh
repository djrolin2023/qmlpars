#!/bin/bash
set -e
PKG_MGR=apt
PKG_INSTALL="apt-get install -y"
PKG_UPDATE="apt-get update"
. /etc/os-release
configure_mirror() {
  if [ "$PKG_MGR" = "synology" ]; then
    echo "    （Synology DSM 不使用系统包管理器，跳过换源）"
    return 0
  fi
  echo "==> 配置国内软件源（清华 / 阿里云）..."
  # apt update 兜底：镜像源不可用（如套件路径 404 / 网络受限）时自动回滚安装前的源，
  # 避免 set -e 让整轮安装卡在第一步
  apt_update_safe() {
    if $PKG_UPDATE; then return 0; fi
    echo "    !! 镜像源更新失败，回滚为系统默认源后重试..."
    if [ -f /etc/apt/sources.list.bak ]; then
      cp /etc/apt/sources.list.bak /etc/apt/sources.list 2>/dev/null || true
    fi
    if [ -f /etc/apt/sources.list.d/debian.sources.bak ]; then
      cp /etc/apt/sources.list.d/debian.sources.bak /etc/apt/sources.list.d/debian.sources 2>/dev/null || true
    fi
    $PKG_UPDATE || echo "    !! 默认源同样不可用，继续安装（后续依赖下载可能失败）"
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
configure_mirror
echo "=== sources ==="; cat /etc/apt/sources.list.d/debian.sources 2>/dev/null || cat /etc/apt/sources.list
apt-get install -y curl >/dev/null 2>&1 && echo APT_INSTALL_OK
