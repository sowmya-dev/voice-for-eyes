# Design: cloud-deploy

## Context
`docker compose` runs two containers: nginx (port 3000) serving the web app and forwarding `/api/` and `/ws/`, and the backend (not published). A merge to `main` pushes both images to GitHub's registry and publishes `docker-compose.release.yml`. The backend refuses another website's `Origin`, which does not stop a client that is not a browser. The backend logs heard speech and label text.

## Design decisions

### D1. One Compute Engine VM running docker compose (Agreed)
`vm(asia-south1) { compose(release.yml, cloud.yml) }`
The same files that run locally. Cloud Run was considered and not chosen.

### D2. Caddy in front, as a third container (Agreed)
`internet -443-> caddy --> web:3000 --> backend:8000`
Caddy gets and renews the certificate itself. nginx and the backend do not change, and the page's security headers pass through.

### D3. The gate is in Caddy (Agreed)
`allow <=> header(Authorization) == "Bearer " + APP_TOKEN or cookie(voai_gate) == GATE_COOKIE or basic_auth(password)`
`basic_auth ok -> Set-Cookie voai_gate (HttpOnly, Secure, SameSite=Strict, 30 days)`
No backend code. The cookie is needed because browsers do not send a password on a WebSocket.

### D4. The speech stream treats a missing Origin as the POST routes do (Agreed)
`refuse <=> origin and origin.host != host`
A native app sends no `Origin`. Browsers always send one, so other websites are still refused.

### D5. Updates by hand (Agreed)
`on release: copy release.yml -> docker compose pull && up -d`
No automatic deployment to keep secure.

### D6. Administration through Google's tunnel (Agreed)
`firewall: allow tcp 80,443 from anywhere; tcp 22 only from Google's IAP range`
No SSH port open to the internet.

### D7. A fixed address, with a name from sslip.io unless a domain is given (Agreed)
`host = DOMAIN or "<ip>.sslip.io"`
Works with no domain to buy. A domain can replace it later by changing one value; installed apps would then need the new address.

### D8. Log limit (Agreed)
`logging: json-file, max-size 10m, max-file 5, per container`

## High-level architecture flow
```
phone app --HTTPS/WSS, Bearer token----\
                                        caddy --> nginx --> backend --> Sarvam, Google, Roboflow, OpenRouter
browser   --HTTPS/WSS, password/cookie-/
```

## Low-level component design
- `Caddyfile`: one site at `{$SITE_HOST}`; the token and cookie matchers proxy to `web:3000`; everything else goes through `basic_auth` first.
- `docker-compose.cloud.yml`, laid over the release file: adds `caddy` with ports 80 and 443 and a volume for certificates, removes the published port of `web`, and sets the log limit and `restart: unless-stopped` on all three.
- `backend/app/speech.py`: the one condition in D4.
- `docs/api/contract.md`: the speech stream no longer needs `Origin`.

## Data contracts
Server `.env`, beside the service keys: `SITE_HOST`, `APP_TOKEN`, `GATE_PASSWORD_HASH` (made with `caddy hash-password`), `GATE_COOKIE` (random).

## Tool schemas
None.

## Agent flow
None.

## Open decisions
- Machine size and its monthly price: to be shown and confirmed before the VM is created. If the images cannot be pulled, building the web image on the VM may need a larger one.
- The Google Cloud project, and a domain if there is one.

## Risks
- A token inside an app can be taken out of it, and the rate limits are shared by everyone. Enough for testing, not for a public launch.
- Nothing slows down password guessing, so the password and token must be long and random.
- `sslip.io` is a third-party name service; if it is down, the address does not resolve.
- Registry packages may be private by default; if so they are made public or the VM builds from the public repository.
