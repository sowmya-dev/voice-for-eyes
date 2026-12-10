# Proposal: cloud-deploy

## Why
The iOS and Android apps need a server they can reach. Today the app runs only on the developer's machine, and the backend must not be put on the internet as it is: it has no login, and anyone who reached it could spend the service keys.

## What Changes
- The web app and backend run on a server in Google Cloud, from the released images.
- The server is reached only over HTTPS.
- A gate in front of everything: apps send a token, browsers enter a password.
- An app that is not a browser can open the speech stream.
- Server logs are limited in size.

Not in this change: user accounts, per-user limits, automatic deployment, more than one server.

## Capabilities

### New Capabilities
- `cloud-deploy`: how the app is run on a public server and who can reach it.

### Modified Capabilities
None.

## Impact
New `docker-compose.cloud.yml` and `Caddyfile`; two new values in the server's `.env`; one check in `backend/app/speech.py`; `docs/api/contract.md`. A Google Cloud project with billing, which costs money each month.
