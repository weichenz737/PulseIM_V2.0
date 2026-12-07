#!/bin/bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
snapshot="$root/.local/snapshot"
cache="${ECHOIM_CACHE_ROOT:-$HOME/Library/Caches/EchoIM}"
compose=(docker compose --project-name echoim --env-file "$root/.local/echoim.env" -f "$root/deploy/echoim.compose.yml")

require_docker() {
  if ! docker info >/dev/null 2>&1; then
    echo '请先启动 Docker Desktop，再重新运行此命令。' >&2
    exit 1
  fi
}

tools() {
  mkdir -p "$cache/tools" "$cache/m2"
  if [ ! -x "$cache/tools/node-v22.23.5-darwin-arm64/bin/node" ]; then
    tar -xzf "$root/.local/runtime/node-22.23.5-macos-arm64.tar.gz" -C "$cache/tools"
  fi
  if [ ! -x "$cache/tools/pulseim-jdk21/Contents/Home/bin/java" ]; then
    tar -xzf "$root/.local/runtime/jdk-21-macos-arm64.tar.gz" -C "$cache/tools"
  fi
  if [ ! -x "$cache/tools/apache-maven-3.9.16/bin/mvn" ]; then
    tar -xzf "$root/.local/runtime/maven-3.9.16.tar.gz" -C "$cache/tools"
  fi
  if [ ! -d "$cache/m2/repository" ]; then
    tar -xzf "$root/.local/runtime/maven-repository.tar.gz" -C "$cache/m2"
  fi
  export JAVA_HOME="$cache/tools/pulseim-jdk21/Contents/Home"
  export PATH="$cache/tools/node-v22.23.5-darwin-arm64/bin:$JAVA_HOME/bin:$cache/tools/apache-maven-3.9.16/bin:$PATH"
  export PULSE_LOCAL_API_TARGET=http://127.0.0.1:28080
  export PULSE_LOCAL_IM_TARGET=ws://127.0.0.1:29001
}

dependencies() {
  local frontend
  for frontend in mobile admin desktop; do
    if [ ! -d "$root/frontend/$frontend/node_modules" ]; then
      tar -xzf "$root/.local/runtime/dependencies/$frontend-node_modules.tar.gz" -C "$root/frontend/$frontend"
    fi
  done
}

load_images() {
  require_docker
  tools
  local images=() image
  while IFS= read -r image; do images+=("$image"); done < <("${compose[@]}" config --images)
  if [ -f "$root/.local/data/.images-loaded" ] && docker image inspect "${images[@]}" >/dev/null 2>&1; then return; fi
  node "$root/tools/zstd-stream.mjs" "$snapshot/docker-base-images.tar.zst" | docker load
  node "$root/tools/import-api-image.mjs" "$snapshot/api-rootfs.tar.zst" "$snapshot/api-image-config.json"
  touch "$root/.local/data/.images-loaded"
}

media() {
  if [ -f "$root/.local/data/.media-restored" ]; then return; fi
  if [ -e "$root/.local/data/uploads" ] || [ -e "$root/.local/data/minio" ]; then
    echo '媒体目录已存在，未覆盖。请检查后手动处理。' >&2
    exit 1
  fi
  tar -xzf "$snapshot/uploads.tar.gz" -C "$root/.local/data"
  tools
  node "$root/tools/zstd-stream.mjs" "$snapshot/minio.tar.zst" | tar -xf - -C "$root/.local/data"
  touch "$root/.local/data/.media-restored"
}

restore_database() {
  require_docker
  "${compose[@]}" up -d postgres
  local ready=false
  for ((attempt=0;attempt<60;attempt++)); do
    if "${compose[@]}" exec -T postgres pg_isready -U echoim -d echoim >/dev/null 2>&1; then ready=true;break;fi
    sleep 1
  done
  "$ready"
  local count
  count=$("${compose[@]}" exec -T postgres psql -U echoim -d echoim -Atc "select count(*) from pg_tables where schemaname='public'")
  if [ "$count" != 0 ]; then
    if [ -f "$root/.local/data/.postgres-restored" ]; then return; fi
    echo 'EchoIM 数据库已有数据，未覆盖。请检查后手动处理。' >&2
    exit 1
  fi
  "${compose[@]}" exec -T postgres pg_restore -U echoim -d echoim --no-owner --no-acl --exit-on-error < "$snapshot/postgres.dump"
  touch "$root/.local/data/.postgres-restored"
}

build_android() {
  tools
  dependencies
  (cd "$root/frontend/mobile" && npm run cap:sync:android)
  # Keep Gradle intermediates off the removable drive (ExFAT file operations
  # can fail during resource packaging). The source of truth stays in the repo.
  local android_cache="$cache/android-dev" relative gradle_bin="${ECHOIM_GRADLE_BIN:-}"
  mkdir -p "$android_cache/android"
  rsync -a --delete --exclude build --exclude .gradle --exclude '._*' \
    "$root/frontend/mobile/android/" "$android_cache/android/"
  while IFS= read -r relative; do
    mkdir -p "$android_cache/$relative"
    rsync -a --delete --exclude build --exclude '._*' \
      "$root/frontend/mobile/$relative/" "$android_cache/$relative/"
  done < <(node -e 'const fs=require("node:fs"); const text=fs.readFileSync(process.argv[1],"utf8"); for(const m of text.matchAll(/new File\('\''\.\.\/(node_modules\/[^'\'']+)'\''\)/g)) console.log(m[1])' "$root/frontend/mobile/android/capacitor.settings.gradle")
  if [ -z "$gradle_bin" ]; then
    for relative in "$HOME"/.gradle/wrapper/dists/gradle-8.14.3-all/*/gradle-8.14.3/bin/gradle; do
      if [ -x "$relative" ]; then gradle_bin="$relative"; break; fi
    done
  fi
  if [ ! -x "$gradle_bin" ]; then
    echo '未找到 Gradle 8.14.3，请通过 ECHOIM_GRADLE_BIN 指定可执行文件。' >&2
    return 1
  fi
  export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
  "$gradle_bin" -p "$android_cache/android" --console=plain :app:assembleDebug
  mkdir -p "$root/.local/packages"
  cp "$android_cache/android/app/build/outputs/apk/debug/app-debug.apk" "$root/.local/packages/Echo-debug.apk"
  echo "回声测试包：$root/.local/packages/Echo-debug.apk"
}

case "${1:-help}" in
  setup)
    tools
    dependencies
    echo 'EchoIM 开发工具和依赖已准备。'
    ;;
  prepare)
    load_images
    media
    restore_database
    echo 'EchoIM 数据和运行环境已恢复，Redis 使用独立空缓存。'
    ;;
  start)
    load_images
    media
    restore_database
    "${compose[@]}" up -d
    echo 'EchoIM: http://127.0.0.1:28082/pulseim/'
    ;;
  stop) require_docker; "${compose[@]}" stop ;;
  status) require_docker; "${compose[@]}" ps ;;
  logs) require_docker; "${compose[@]}" logs --tail 80 "${2:-api}" ;;
  restart-backend) require_docker; "${compose[@]}" restart api im ;;
  build-android) build_android ;;
  install-android)
    adb="${ANDROID_HOME:-$HOME/Library/Android/sdk}/platform-tools/adb"
    if [ ! -f "$root/.local/packages/Echo-debug.apk" ]; then build_android; fi
    devices=$("$adb" devices | awk 'NR>1 && $2=="device" {print $1}')
    if [ -z "$devices" ]; then echo '未找到已授权的 Android 手机。' >&2; exit 1; fi
    for device in $devices; do
      "$adb" -s "$device" reverse tcp:28082 tcp:28082
      "$adb" -s "$device" install -r "$root/.local/packages/Echo-debug.apk"
      "$adb" -s "$device" shell am start -n com.echo.im.debug/com.echo.im.MainActivity
    done
    ;;
  build-backend)
    tools
    mkdir -p "$cache/backend"
    rsync -a --delete --exclude target --exclude uploads --exclude '._*' "$root/backend/" "$cache/backend/"
    cd "$cache/backend"
    mvn -B -Dmaven.repo.local="$cache/m2/repository" clean verify
    for module in pulse-api pulse-im-server; do
      mkdir -p "$root/backend/$module/target"
      cp "$cache/backend/$module/target/$module-1.0.0-SNAPSHOT.jar" "$root/backend/$module/target/"
    done
    ;;
  dev-mobile|dev-admin|dev-desktop)
    frontend=${1#dev-}
    case "$frontend" in mobile) port=25173;;admin) port=25174;;desktop) port=25175;;esac
    tools
    dependencies
    cd "$root/frontend/$frontend"
    vite="$root/frontend/$frontend/node_modules/vite/bin/vite.js"
    if [ "$frontend" = desktop ]; then vite="$root/frontend/mobile/node_modules/vite/bin/vite.js"; fi
    exec node "$vite" --host 127.0.0.1 --port "$port" --strictPort
    ;;
  *)
    echo 'bash tools/echoim.sh {setup|prepare|start|stop|status|logs [service]|build-backend|restart-backend|build-android|install-android|dev-mobile|dev-admin|dev-desktop}'
    ;;
esac
