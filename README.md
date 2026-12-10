# Voice for Eyes (VoAI)

A voice-first medicine label reader for blind and low-vision people. Ask "What is this tablet?", hold up the strip, and hear a short answer with any danger first. Expiry and dosage come only from the printed label, checked by fixed rules, never by a language model.

## Run

    docker compose up --build

Open http://localhost:3000 and allow the camera and microphone. No keys are needed to start. The first build takes a few minutes. The camera and microphone work only on `localhost` or HTTPS.

## Keys (all optional)

Copy `.env.example` to `.env`, fill in what you have, then run `docker compose up -d`. Keys stay in the backend and never reach the browser. Never commit `.env`.

| Key | Turns on | Without it |
|---|---|---|
| `SARVAM_API_KEY` | Speech in for 22 Indian languages and English, speech out in 10 Indian languages and English, and Sarvam's conversation model | Tap to read a label; the device's own voice; fixed sentences |
| `GOOGLE_CLOUD_VISION_API_KEY` | Label reading in the cloud | Labels are read in the browser with PaddleOCR |
| `ROBOFLOW_PRIVATE_API_KEY` + `ROBOFLOW_MODEL_ID` | Tablet counting with `POCKET_DETECTOR=roboflow` (the default) | The app says it cannot count the tablets |
| `OPENROUTER_API_KEY` | Surroundings and general questions (also switch it on in Settings), and tablet counting with `POCKET_DETECTOR=vlm` (Gemini 3 Flash, counted pocket by pocket, no label read first) | "I can't describe surroundings offline." |

Every other setting (engines, health checks, Roboflow workspace and class names) is explained in `.env.example`. Service health is in `docker compose logs backend` and in Settings.

**Privacy:** while the microphone is on, audio streams to Sarvam, and every spoken reply's text is sent to be voiced. Label photos go to Google only when its key is set. A local run has no sign-in, so use it only on a network you trust; a [server](#deploy-to-a-server) adds one.

## Deploy to a server

Any Linux server (Intel or AMD) with Docker and a recent Docker Compose, with ports 80 and 443 open. [Caddy](Caddyfile) adds HTTPS and lets in only the app token or the browser password.

1. On the server, fetch the files of one [release](https://github.com/sowmya-dev/voice-for-eyes/releases):

       v=v11   # the release to run
       curl -fLO https://github.com/sowmya-dev/voice-for-eyes/releases/download/$v/docker-compose.release.yml
       for f in docker-compose.cloud.yml Caddyfile; do curl -fLO https://raw.githubusercontent.com/sowmya-dev/voice-for-eyes/$v/$f; done

2. Beside them, make `.env` with your keys and the four server settings in `.env.example`: `SITE_HOST`, `APP_TOKEN`, `GATE_COOKIE`, `GATE_PASSWORD_HASH`.
3. Start it, then open `https://<SITE_HOST>` and sign in as `voai`:

       docker compose -f docker-compose.release.yml -f docker-compose.cloud.yml up -d

**Updating is by hand:** a merge makes a new release but does not change any server. Fetch the newer files, run the same command with `pull`, then with `up -d`. The paid services are checked once each time the backend starts.

**Mobile apps** take the server's address and `APP_TOKEN` as configuration. The owner of the server gives them out; neither belongs in this repository.

## What to say

"What is this tablet?" · "When does it expire?" · "What is the dosage?" · "How many are left?" · "Is this safe for me?" · "What's around me?" · "back" · "start over" · "speak in Telugu"

## How it works

New feature? [docs/where-to-work.md](docs/where-to-work.md) says whether to build it here or in [VoAI-core](https://github.com/Saketh-77/VoAI-core). See also the [architecture diagrams](docs/architecture/c4.md) and the [API contract](docs/api/contract.md).

```text
mic    -> /ws/stt -> Sarvam speech-to-text -> conversation -> fixed safety rules
camera -> sharpest frames -> Google Cloud Vision or PaddleOCR -> label rules
       -> spoken reply (Sarvam voice, else the device's voice)
```

- [`voai-core`](https://github.com/Saketh-77/VoAI-core): conversation, safety, expiry and label logic, shared with the mobile apps. `web/package.json` pins one release
- `web/js/io/`, `web/js/ui/`: camera, speech, OCR and screens
- `backend/app/`: one file per flow (`speech.py`, `tts.py`, `agent.py`, `ocr.py`, `strips.py`, `pocket_reader.py`, `strip_prep.py`, `cloud.py`, `health.py`, `logs.py`)
- `openspec/`: specs, designs and tasks; `LEDGER.md`: build status

## Tests

    cd web && npm ci && npm test
    cd backend && pip install -r requirements-dev.txt && python -m pytest -q
    node openspec/check-rules.js && openspec validate --all --strict

## Known limits

- **Not a medical device.** Tested in desktop Chrome only: not on a real phone or with blind users.
- Reading a label takes about 10 to 20 seconds; each spoken reply waits 1 to 4 seconds for its audio.
- Tablet counting with Roboflow is not reliable yet. The `vlm` detector (Gemini 3 Flash) is opt-in until it passes the accuracy trial in `openspec/changes/vision-model-pill-count`.
- The wording in every language except English is not reviewed by native speakers. Languages Sarvam cannot voice are answered in Hindi.
