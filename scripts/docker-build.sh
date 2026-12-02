#!/usr/bin/env bash
# 构建/推送 qmlpars Docker 镜像
# 用法：
#   bash scripts/docker-build.sh runtime build
#   bash scripts/docker-build.sh runtime push
#   IMAGE_REPO=jy.wl.gd.cn/qm/qmlpars APP_TAG=latest bash scripts/docker-build.sh runtime push
#   RUNTIME_IMAGE=jy.wl.gd.cn/qm/qmlpars:latest bash scripts/docker-build.sh runtime push
set -euo pipefail
cd "$(dirname "$0")/.."

TARGET="${1:-runtime}"
ACTION="${2:-build}"
case "$TARGET" in
  runtime|builder) ;;
  *) echo "用法: bash scripts/docker-build.sh [runtime|builder] [build|push]"; exit 1 ;;
esac
case "$ACTION" in
  build|push) ;;
  *) echo "用法: bash scripts/docker-build.sh [runtime|builder] [build|push]"; exit 1 ;;
esac

IMAGE_REPO="${IMAGE_REPO:-djrolin/qmlpars}"
APP_TAG="${APP_TAG:-v1.1.38}"
if [ "$TARGET" = "builder" ]; then
  IMAGE="${BUILDER_IMAGE:-${IMAGE_REPO}:${APP_TAG}-builder}"
else
  IMAGE="${RUNTIME_IMAGE:-${IMAGE_REPO}:${APP_TAG}-runtime}"
fi

MIRROR_HOST="${DOCKER_MIRROR#http://}"; MIRROR_HOST="${MIRROR_HOST#https://}"; MIRROR_HOST="${MIRROR_HOST%/}"
MIRROR_PREFIX="${MIRROR_HOST:+${MIRROR_HOST}/}"
NODE_IMAGE="${NODE_IMAGE:-${MIRROR_PREFIX}node:22-alpine3.20}"
JDK_IMAGE="${JDK_IMAGE:-${MIRROR_PREFIX}eclipse-temurin:17-jdk-jammy}"

echo "[docker-build] target=${TARGET} image=${IMAGE}"
docker build \
  --target "$TARGET" \
  --build-arg NODE_IMAGE="$NODE_IMAGE" \
  --build-arg JDK_IMAGE="$JDK_IMAGE" \
  --build-arg NPM_REGISTRY="${NPM_REGISTRY:-https://registry.npmmirror.com}" \
  -t "$IMAGE" .

if [ "$ACTION" = "push" ]; then
  echo "[docker-build] push ${IMAGE}"
  docker push "$IMAGE"
fi

echo "[docker-build] 完成: ${IMAGE}"
