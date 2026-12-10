#!/bin/sh
# Runs the cloud setup on this machine (needs Docker and free ports 80 and 443) and checks who gets in.
set -eu
cd "$(dirname "$0")/.."

compose() { docker compose -p voai-gate-test -f docker-compose.yml -f docker-compose.cloud.yml "$@"; }
export SITE_HOST=localhost APP_TOKEN=test-token GATE_COOKIE=test-cookie GATE_PASSWORD_HASH=unused

failed=0
check() { # name, expected, got
  if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "FAIL  $1: expected '$2', got '$3'"; failed=1; fi
}

# Secrets missing: compose refuses before anything starts.
for name in SITE_HOST APP_TOKEN GATE_PASSWORD_HASH GATE_COOKIE; do
  if env "$name=" docker compose -p voai-gate-test -f docker-compose.yml -f docker-compose.cloud.yml config -q 2>/dev/null; then got=starts; else got=refused; fi
  check "without $name" refused "$got"
done

GATE_PASSWORD_HASH=$(docker run --rm caddy:2.11-alpine caddy hash-password --plaintext test-password)
export GATE_PASSWORD_HASH
trap 'compose down -v >/dev/null 2>&1' EXIT
compose up -d --build
for _ in $(seq 60); do curl -ks -o /dev/null https://localhost/ && break; sleep 1; done

code() { curl -ks -o /dev/null --max-time 5 -w '%{http_code}' "$@" || true; }
ws() { code --http1.1 -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' \
  -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' "$@" 'https://localhost/ws/stt?language_code=auto'; }
token='Authorization: Bearer test-token'

for path in / /api/status /sw.js; do check "nothing: $path" 401 "$(code "https://localhost$path")"; done
check "nothing: speech stream" 401 "$(ws)"
check "wrong token" 401 "$(code -H 'Authorization: Bearer nope' https://localhost/api/status)"
check "wrong cookie" 401 "$(code -b voai_gate=nope https://localhost/api/status)"
check "wrong password" 401 "$(code -u voai:nope https://localhost/api/status)"
check "refusal sets no cookie" 0 "$(curl -ksi -u voai:nope https://localhost/ | grep -ci '^set-cookie' || true)"

check "token: API" 200 "$(code -H "$token" https://localhost/api/status)"
check "token: speech stream, no Origin" 101 "$(ws -H "$token")"
check "token: speech stream, other website" 403 "$(ws -H "$token" -H 'Origin: https://evil.example')"

jar=$(mktemp)
check "password: page" 200 "$(code -c "$jar" -u voai:test-password https://localhost/)"
check "cookie: API" 200 "$(code -b "$jar" https://localhost/api/status)"
check "cookie: speech stream from the page" 101 "$(ws -b "$jar" -H 'Origin: https://localhost')"
rm -f "$jar"

check "plain HTTP redirects" 308 "$(code http://localhost/)"
check "web port not published" 000 "$(code http://localhost:3000/)"
for service in caddy web backend; do
  check "log limit: $service" "map[max-file:5 max-size:10m]" "$(docker inspect -f '{{.HostConfig.LogConfig.Config}}' "voai-gate-test-$service-1")"
done

exit $failed
