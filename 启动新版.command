#!/bin/sh
set -eu
cd "$(dirname "$0")"
PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export PATH
if ! command -v node >/dev/null 2>&1; then
  printf '%s\n' 'EasyCut 需要 Node.js 22 或更新版本。安装后再打开。'
  printf '%s' '按回车关闭窗口。'
  read -r unused
  exit 1
fi
PORT="${PORT:-8794}"
export PORT
exec node server.mjs --subscription
