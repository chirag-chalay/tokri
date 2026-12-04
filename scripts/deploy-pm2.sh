#!/usr/bin/env bash
set -euo pipefail
umask 077

usage() {
  cat <<'EOF'
Usage: scripts/deploy-pm2.sh --check | --build-only | --deploy

  --check       Validate the configured ports and probe running web services.
  --build-only  Install locked dependencies and build a private release from Git HEAD.
  --deploy      Build a release, switch the API and storefront,
                and start either Telegram worker if it is offline or missing.

Run as the account that owns the PM2 processes. Set frontend settings in
the project-root .env and backend settings in server/.env. The Telegram
worker files and credentials must already be configured.
EOF
}

fail() { printf '%s\n' "$*" >&2; exit 1; }

mode=${1:---help}
case "$mode" in
  --help|-h) usage; exit 0 ;;
  --check|--build-only|--deploy) ;;
  *) usage >&2; exit 2 ;;
esac
[[ $# == 1 ]] || fail 'Use one mode per invocation.'

for tool in git node npm pm2 curl tar flock realpath; do
  command -v "$tool" >/dev/null || fail "Required command unavailable: $tool"
done

repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
cd "$repo"
commit=$(git rev-parse --verify HEAD)
node_bin=$(command -v node)
telegram_dir=$(realpath -e -- "${TOKRIII_TELEGRAM_DIR:-$HOME/private-services/tokri-order-alerts}")
state_dir=${TOKRIII_RELEASES_DIR:-$HOME/.local/state/tokri-pm2-releases}

pm2_status() {
  pm2 jlist | node -e '
    const apps = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
    const app = apps.find((entry) => entry.name === process.argv[1])
    console.log(app?.pm2_env.status || "missing")
  ' "$1"
}

# Start the PM2 daemon if needed before reading its machine-readable output.
pm2 ping >/dev/null
live_server=$(pm2 jlist | node -e '
  const apps = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
  const app = apps.find((entry) => entry.name === "tokri-server")
  console.log(app?.pm2_env.pm_cwd || process.argv[1])
' "$repo/server")
server_env=$(realpath -e -- "$repo/server/.env")
frontend_env="$repo/.env"
uploads=$(realpath -e -- "$live_server/uploads")
logs=$(realpath -m -- "$live_server/logs")

[[ -s "$server_env" && -r "$server_env" ]] || fail "Server configuration is missing or unreadable: $server_env"
[[ -s "$frontend_env" && -r "$frontend_env" ]] || fail "Frontend configuration is missing or unreadable: $frontend_env"
[[ -d "$uploads" && -w "$uploads" ]] || fail "Uploads directory is unavailable: $uploads"
network_config=$(node - "$server_env" "$frontend_env" <<'JS'
const { readFileSync } = require('node:fs')
const { parseEnv } = require('node:util')
const { isIP } = require('node:net')
const [backend, frontend] = process.argv.slice(2).map(file => parseEnv(readFileSync(file, 'utf8')))

function port(value, key) {
  const digits = value?.trim() || ''
  const number = Number(digits)
  if (!/^\d+$/.test(digits) || number < 1 || number > 65535) throw Error(`${key} must be a decimal port from 1 to 65535`)
  return number
}

function listenerUrl(host, port) {
  if (host === '0.0.0.0') host = '127.0.0.1'
  if (host === '::') host = '::1'
  if (!isIP(host) && !/^[a-z\d.-]+$/i.test(host)) throw Error('An invalid listener hostname was configured')
  if (isIP(host) === 6) host = `[${host}]`
  return new URL(`http://${host}:${port}`).origin
}

function origin(value, key) {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) throw Error(`${key} must be an HTTP(S) origin`)
  return url.origin
}

try {
  const backendPort = port(backend.PORT, 'server/.env PORT')
  const frontendPort = port(frontend.FRONTEND_PORT, '.env FRONTEND_PORT')
  if (backendPort === frontendPort) throw Error('PORT and FRONTEND_PORT must be different')
  const frontendHost = frontend.FRONTEND_HOST?.trim() || '127.0.0.1'
  const backendHost = backend.TOKRIII_LISTEN_HOST?.trim() || backend.HOST?.trim() || '127.0.0.1'
  const backendUrl = listenerUrl(backendHost, backendPort)
  const frontendUrl = listenerUrl(frontendHost, frontendPort)
  const apiUpstream = origin(frontend.TOKRIII_API_PROXY_TARGET || backendUrl, '.env TOKRIII_API_PROXY_TARGET')
  const serverApiOrigin = origin(frontend.TOKRIII_SERVER_API_ORIGIN || apiUpstream, '.env TOKRIII_SERVER_API_ORIGIN')
  const publicApi = origin(backend.API_URL, 'server/.env API_URL')
  const browserApi = frontend.TOKRIII_BROWSER_API_BASE_URL?.trim() || '/api/v1'
  if (!/^(\/[^/]|https?:\/\/)/i.test(browserApi) || /[\s\\]/.test(browserApi)) {
    throw Error('.env TOKRIII_BROWSER_API_BASE_URL must be a site-relative path or an HTTP(S) URL')
  }
  const browserUrl = new URL(browserApi, 'http://localhost')
  if (browserUrl.username || browserUrl.password || browserUrl.search || browserUrl.hash) {
    throw Error('.env TOKRIII_BROWSER_API_BASE_URL must use a plain API base path')
  }
  const indexing = frontend.TOKRIII_INDEXING_ENABLED || 'true'
  if (!['true', 'false'].includes(indexing)) throw Error('TOKRIII_INDEXING_ENABLED must be true or false')
  console.log([frontendHost, frontendPort, backendUrl, frontendUrl, apiUpstream, publicApi, indexing, serverApiOrigin, browserApi].join('\n'))
} catch (error) {
  console.error(`Invalid deployment network configuration: ${error.message}`)
  process.exitCode = 1
}
JS
)
mapfile -t network <<< "$network_config"
frontend_host=${network[0]}
frontend_port=${network[1]}
backend_url=${network[2]}
frontend_url=${network[3]}
api_upstream=${network[4]}
public_api=${network[5]}
indexing=${network[6]}
server_api_origin=${network[7]}
browser_api=${network[8]}

# Keep shell overrides out of application networking and URLs.
unset PORT HOST API_URL APP_URL CLIENT_URL PUBLIC_ASSET_URL CORS_ORIGINS TOKRIII_LISTEN_HOST
for filename in worker.cjs commands.cjs bot.token chat.id; do
  [[ -s "$telegram_dir/$filename" && -r "$telegram_dir/$filename" ]] || fail "Telegram file is missing or unreadable: $telegram_dir/$filename"
done
node --check "$telegram_dir/worker.cjs"
node --check "$telegram_dir/commands.cjs"
printf 'Git commit %s\nBackend %s\nStorefront %s\nBackoffice API %s/api/v1\nBrowser API %s\nNext.js API upstream %s\nServer-rendered API origin %s\nTelegram %s\n' \
  "$commit" "$backend_url" "$frontend_url" "$public_api" "$browser_api" "$api_upstream" "$server_api_origin" "$telegram_dir"

http_responds() {
  curl -fsS --max-time 3 "$1" >/dev/null 2>&1
}

if [[ "$mode" == --check ]]; then
  check_failed=0
  for name in tokri-server tokri-frontend tokri-order-alerts tokri-order-commands; do
    status=$(pm2_status "$name")
    printf '%s: %s\n' "$name" "$status"
    [[ "$status" == online ]] || continue
    case "$name" in
      tokri-server) health_url="$backend_url/api/v1/health" ;;
      tokri-frontend) health_url="$frontend_url/api/v1/health" ;;
      *) continue ;;
    esac
    if http_responds "$health_url"; then
      printf '  HTTP check passed at %s\n' "$health_url"
    else
      printf '  HTTP check failed at %s\n' "$health_url" >&2
      check_failed=1
    fi
  done
  exit "$check_failed"
fi

# Build away from the running releases. The checkout and its local changes are untouched.
mkdir -p -- "$state_dir" "$logs"
state_dir=$(realpath -e -- "$state_dir")
exec 9>"$state_dir/deploy.lock"
flock -n 9 || fail 'Another PM2 release is already running.'
release=$(mktemp -d "$state_dir/${commit:0:12}.XXXXXX")
printf 'Release directory: %s\n' "$release"
git archive "$commit" | tar -x -C "$release" --exclude=server/uploads --exclude=server/logs
ln -s -- "$server_env" "$release/server/.env"
ln -s -- "$uploads" "$release/server/uploads"
ln -s -- "$logs" "$release/server/logs"
# Next reads local overrides in the release directory through these private links.
for filename in .env .env.local .env.production.local; do
  if [[ -f "$repo/$filename" && ! -e "$release/$filename" ]]; then
    ln -s -- "$repo/$filename" "$release/$filename"
  fi
done

npm --prefix "$release/server" ci --include=dev --no-audit --no-fund
npm --prefix "$release/server" run build
npm --prefix "$release" ci --include=dev --no-audit --no-fund
env NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 TOKRIII_NEXT_DIST_DIR=.next \
  TOKRIII_INDEXING_ENABLED="$indexing" TOKRIII_SERVER_API_ORIGIN="$server_api_origin" TOKRIII_API_PROXY_TARGET="$api_upstream" \
  TOKRIII_BROWSER_API_BASE_URL="$browser_api" \
  npm --prefix "$release" run build:next
[[ -s "$release/.next/BUILD_ID" ]] || fail 'Next.js build did not produce a BUILD_ID.'
printf 'Build complete: %s\n' "$release"
[[ "$mode" == --deploy ]] || exit 0

# Keep a private snapshot of only the services that will be switched.
pm2 jlist | node -e '
  const fs = require("node:fs")
  const path = require("node:path")
  const { parseEnv } = require("node:util")
  const [release, telegramDir, nodeBin, frontendHost, frontendPort, apiUrl, indexing, serverApiOrigin, browserApi] = process.argv.slice(1)
  const running = JSON.parse(fs.readFileSync(0, "utf8"))
  const appNames = ["tokri-server", "tokri-frontend"]
  const previous = running.filter(app => appNames.includes(app.name)).map(({name, pm2_env: env}) => ({
    name, script: env.pm_exec_path, cwd: env.pm_cwd, args: env.args, interpreter: env.exec_interpreter,
    node_args: env.node_args, env: env.env, out_file: env.pm_out_log_path, error_file: env.pm_err_log_path,
  }))
  const oldBackendEnv = previous.find(app => app.name === "tokri-server")?.env || {}
  const fileEnv = parseEnv(fs.readFileSync(path.join(release, "server", ".env"), "utf8"))
  const networking = new Set(["PORT", "HOST", "API_URL", "APP_URL", "CLIENT_URL", "PUBLIC_ASSET_URL", "CORS_ORIGINS", "TOKRIII_LISTEN_HOST"])
  const backendEnv = Object.fromEntries(Object.entries(oldBackendEnv).filter(([key]) =>
    !networking.has(key) && !Object.hasOwn(fileEnv, key)))
  const apps = [
    {name: "tokri-server", script: "src/server.js", cwd: path.join(release, "server"), interpreter: nodeBin,
      env: {...backendEnv, ADMIN_JS_TMP_DIR: path.join(release, "server", ".adminjs")}},
    {name: "tokri-frontend", script: "node_modules/next/dist/bin/next", cwd: release, interpreter: nodeBin,
      args: ["start", "--hostname", frontendHost, "--port", frontendPort],
      env: {NODE_ENV: "production", TOKRIII_NEXT_DIST_DIR: ".next", TOKRIII_INDEXING_ENABLED: indexing,
        TOKRIII_SERVER_API_ORIGIN: serverApiOrigin, TOKRIII_API_PROXY_TARGET: apiUrl, TOKRIII_BROWSER_API_BASE_URL: browserApi}},
    ...[["tokri-order-alerts", "worker.cjs"], ["tokri-order-commands", "commands.cjs"]].map(([name, script]) =>
      ({name, script, cwd: telegramDir, interpreter: nodeBin})),
  ]
  for (const [name, config] of [["previous.config.json", previous], ["ecosystem.config.json", apps]]) {
    fs.writeFileSync(path.join(release, name), JSON.stringify({apps: config}, null, 2) + "\n", {mode: 0o600})
  }
' "$release" "$telegram_dir" "$node_bin" "$frontend_host" "$frontend_port" "$api_upstream" "$indexing" "$server_api_origin" "$browser_api"

wait_for_http() {
  local url=$1 attempt
  for ((attempt=1; attempt<=30; attempt++)); do
    http_responds "$url" && return 0
    sleep 2
  done
  printf 'Health check failed: %s\n' "$url" >&2
  return 1
}

switched=()
rollback_on_failure() {
  local exit_code=$? name index
  ((exit_code != 0)) || return 0
  set +e
  for ((index=${#switched[@]}-1; index>=0; index--)); do
    name=${switched[index]}
    pm2 delete "$name" >/dev/null 2>&1
    if node -e 'process.exit(require(process.argv[1]).apps.some(app => app.name === process.argv[2]) ? 0 : 1)' \
      "$release/previous.config.json" "$name"; then
      pm2 start "$release/previous.config.json" --only "$name" || printf 'Could not restore %s\n' "$name" >&2
    fi
  done
  printf 'Release failed. Previous process definitions: %s/previous.config.json\n' "$release" >&2
}

switch_app() {
  local name=$1 status
  status=$(pm2_status "$name")
  switched+=("$name")
  if [[ "$status" != missing ]]; then pm2 delete "$name"; fi
  pm2 start "$release/ecosystem.config.json" --only "$name"
}

trap rollback_on_failure EXIT
switch_app tokri-server
wait_for_http "$backend_url/api/v1/health"
switch_app tokri-frontend
wait_for_http "$frontend_url/"
wait_for_http "$frontend_url/api/v1/health"
trap - EXIT

for name in tokri-order-alerts tokri-order-commands; do
  status=$(pm2_status "$name")
  case "$status" in
    online) printf '%s is already online.\n' "$name" ;;
    missing) pm2 start "$release/ecosystem.config.json" --only "$name" ;;
    *) pm2 restart "$name" ;;
  esac
done
for name in tokri-server tokri-frontend tokri-order-alerts tokri-order-commands; do
  status=$(pm2_status "$name")
  [[ "$status" == online ]] || fail "$name failed to stay online: $status"
done
pm2 save
pm2 list
