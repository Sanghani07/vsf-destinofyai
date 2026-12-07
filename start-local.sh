#!/bin/zsh
# Starts (or stops) the whole app on this Mac, detached from any terminal, so
# it keeps running after the window that started it is closed.
#
#   ./start-local.sh          start MongoDB + API + both web clients
#   ./start-local.sh live     the same, plus rebuild the websites and open a
#                             public https address for the VISITOR website, so
#                             people can use it from any network (mobile data,
#                             other Wi-Fi). Uses ngrok if installed (needs
#                             `ngrok config add-authtoken …` once), else a
#                             Cloudflare quick tunnel. QR images for the public
#                             address are written to qr-public/.
#   ./start-local.sh stop     stop everything (including the public address)
#   ./start-local.sh status   show what is running
#
# The API (port 4000) also serves the built website, so http://localhost:4000
# is the production-style site; 5173 / 5174 are the live-editing dev servers.
#
# Logs: logs/mongo.log, logs/app.log, logs/tunnel.log
#
# Why the two settings below:
#   MONGOMS_VERSION=7.0.14  .mongo-data was created by MongoDB 7.0; the
#                           default 6.0 refuses to open it (exit code 62).
#   LOG_PRETTY=false        pino-pretty crashes the API on Node 24.
cd "${0:A:h}"
mkdir -p logs

up() { nc -z localhost "$1" >/dev/null 2>&1; }
# The public https address of the visitor website, if a tunnel is running.
public_url() {
  if pgrep -f "ngrok http 4100" >/dev/null; then
    curl -s http://127.0.0.1:4040/api/tunnels | grep -o '"public_url":"https://[^"]*' | head -1 | cut -d'"' -f4
  elif pgrep -f "cloudflared tunnel --url http://localhost:4100" >/dev/null; then
    grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' logs/tunnel.log | tail -1
  else
    return 1
  fi
}
# Runs a command in its own session, so closing the terminal (or the tool
# that started this script) does not take the app down with it.
detach() { nohup perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV' "$@" < /dev/null & }

case "${1:-start}" in
  stop)
    pkill -f "npm-run-all --parallel dev:server dev:client" 2>/dev/null
    pkill -f "node --watch src/server.js" 2>/dev/null
    pkill -f "destinofyai-main/node_modules/.bin/../vite/bin/vite.js" 2>/dev/null
    pkill -f "cloudflared tunnel --url http://localhost:4100" 2>/dev/null
    pkill -f "ngrok http 4100" 2>/dev/null
    pkill -f "node start_mongo.js" 2>/dev/null   # clean shutdown flushes data to disk
    sleep 2
    echo "Stopped."
    exit 0 ;;
  status)
    for p in 27017 4000 4100 5173 5174 5175; do up $p && echo "port $p: running" || echo "port $p: stopped"; done
    echo "public address: $(public_url || echo off)"
    exit 0 ;;
esac

if [ "${1:-}" = "live" ] || [ ! -f client/dist/index.html ]; then
  echo "Building the website…"
  # --mode lan: API calls go to the page's own address, not localhost:4000.
  (cd client && npx vite build --mode lan > ../logs/build.log 2>&1) || { echo "Build failed — see logs/build.log"; exit 1; }
fi
if [ "${1:-}" = "live" ] || [ ! -f client/dist-visitor/visitor.html ]; then
  echo "Building the visitor website…"
  (cd client && npx vite build --mode visitor > ../logs/build-visitor.log 2>&1) || { echo "Visitor build failed — see logs/build-visitor.log"; exit 1; }
fi

if ! up 27017; then
  echo "Starting MongoDB…"
  MONGOMS_VERSION=7.0.14 detach node start_mongo.js >> logs/mongo.log 2>&1
  for i in {1..90}; do up 27017 && break; sleep 1; done
  up 27017 || { echo "MongoDB did not start — see logs/mongo.log"; exit 1; }
fi

if ! up 4000 || ! up 5173 || ! up 5174 || ! up 5175; then
  # Clear any half-running copy first (a leftover web client holding its port
  # makes the whole `npm run dev` exit).
  pkill -f "npm-run-all --parallel dev:server dev:client" 2>/dev/null
  pkill -f "node --watch src/server.js" 2>/dev/null
  pkill -f "destinofyai-main/node_modules/.bin/../vite/bin/vite.js" 2>/dev/null
  sleep 1
  echo "Starting API and web clients…"
  SERVE_CLIENT=true LOG_PRETTY=false detach npm run dev >> logs/app.log 2>&1
  for i in {1..60}; do up 4000 && up 5173 && up 5174 && up 5175 && break; sleep 1; done
  up 4000 && up 5173 || { echo "The app did not start — see logs/app.log"; exit 1; }
fi

if [ "${1:-}" = "live" ]; then
  # Public address for the VISITOR website (port 4100): works from any network.
  NG=$(command -v ngrok || ls "$HOME/.local/bin/ngrok" 2>/dev/null)
  CF=$(command -v cloudflared || ls "$HOME/.local/bin/cloudflared" 2>/dev/null)
  : > logs/tunnel.log
  if [ -n "$NG" ]; then
    pkill -f "ngrok http 4100" 2>/dev/null
    detach "$NG" http 4100 --log stdout >> logs/tunnel.log 2>&1
    for i in {1..30}; do url=$(public_url) && [ -n "$url" ] && break; sleep 1; done
  elif [ -n "$CF" ]; then
    pkill -f "cloudflared tunnel --url http://localhost:4100" 2>/dev/null
    detach "$CF" tunnel --no-autoupdate --url http://localhost:4100 >> logs/tunnel.log 2>&1
    for i in {1..30}; do url=$(public_url) && [ -n "$url" ] && break; sleep 1; done
  else
    echo "Public address not started: install ngrok first (https://ngrok.com/download),"
    echo "then run once:  ngrok config add-authtoken <your token from dashboard.ngrok.com>"
  fi
  if [ -n "$NG$CF" ]; then
    if [ -n "${url:-}" ]; then
      echo "PUBLIC visitor website: $url"
      (cd server && node scripts/visitorQrImages.mjs "$url" ../qr-public 2>>../logs/tunnel.log) && echo "QR images for it:       qr-public/"
    else
      echo "Public address did not come up — see logs/tunnel.log"
      grep -q "authtoken\|ERR_NGROK_4018" logs/tunnel.log && echo "ngrok needs your token once:  ngrok config add-authtoken <token from dashboard.ngrok.com>"
    fi
  fi
fi

ip=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null)
echo
echo "Website (this Mac): http://localhost:4000"
echo "Admin (this Mac):  http://localhost:5173/login"
[ -n "$ip" ] && echo "Phones (same Wi-Fi/hotspot): https://$ip:5174"
echo "Visitor website (no login): http://localhost:4100"
[ -n "$ip" ] && echo "Visitor website for phones:  http://$ip:4100  (secure, for camera/GPS: https://$ip:5175)"
echo "Stop with: ./start-local.sh stop"
