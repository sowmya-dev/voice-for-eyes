# Proposal: path-objects

## Why
The owner chose Google Cloud Vision as the first way to find obstacles on the walking path (13 December 2026), so that a chair in the way is found without models on the phone. The phones cannot hold the Cloud Vision key; the server already does, for label reading.

## What Changes
Everything is added. **Existing flows are never affected**: `/api/ocr`, label reading, every other route and the model's actions behave exactly as today.
- A new route, `POST /api/path`: one photo in, the objects Cloud Vision finds in it out, each with its name, score and box.
- Its own call limit, a daily cap and an off switch, so walking checks cannot run up the Cloud Vision bill.
- Each call is logged and costed like other service calls. The photo is never stored or logged, only its size.

How far away each object is and whether it is in the user's way are worked out on the phone (VoAI-iOS and VoAI-Android `obstacle-alerts`). What is said is decided in VoAI-core `obstacle-alerts`.

## Capabilities

### New Capabilities
- `path-objects`: The server route that finds objects in a photo of the path ahead with Cloud Vision.

### Modified Capabilities
None.

## Impact
- New `backend/app/path.py`, registered next to the other routers. It reuses the shared Cloud Vision client from `ocr.py` without changing it.
- Additions: `docs/api/contract.md` (one route), `backend/app/rates.json` (one rate), `.env.example` (`PATH_CHECK`, `PATH_CALLS_PER_DAY`), and new tests.
- Cost: $2.25 per 1,000 photos after the first 1,000 a month. One "What's ahead?" check is one photo. Walking mode sends at most about 40 a minute while a hazard is in view.
