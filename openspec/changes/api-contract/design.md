# Design: api-contract

## Context
The backend has 8 HTTP routes and 1 WebSocket (`backend/app/`). FastAPI's own schema pages are switched off and routes return plain dictionaries, so no response models exist to generate a document from. The draft contract is `docs/api/contract.md`.

## Design decisions

### D1. The contract lives with the backend (Agreed)
`docs/api/contract.md in voice-for-eyes`
One pull request changes the code and the contract. Mobile repositories link to it and keep no copy.

### D2. Written by hand (Agreed)
`contract := overview table + short typed models + one example request per route`
Generating it would need response models on every route, which is a backend rewrite for no change in behaviour.

### D3. The test reads the document (Agreed)
`test: routes(app) == routes(contract.md); for example in contract.md: post(example) -> 200|204, keys(reply) in documented`
The examples are the test data, so they cannot go stale unnoticed. Services are not called: with no keys, replies are the error forms.

### D4. Grow only, else a new path (Agreed)
`change(v1) in {new route, new optional field, new reply field} else /api/v2`
Installed apps cannot be updated at once, so what they send must keep working.

### D5. The token is in the contract before it is required (Agreed)
`app: if token configured -> Authorization: Bearer token`
Apps built now will work unchanged when the cloud server starts requiring it.

## High-level architecture flow
```
web / iOS / Android --HTTPS, WSS--> backend --> Sarvam, Google, OpenRouter, Roboflow
        \________ both follow docs/api/contract.md ________/
```

## Low-level component design
`backend/tests/test_contract.py` takes the `## APIs` section of the document: each `### METHOD /path` heading is a route, and the `json` block under it is that route's example request. It compares the headings with `app.routes` and posts the examples through FastAPI's test client with no keys set.

## Data contracts
`docs/api/contract.md` is the data contract.

## Tool schemas
The actions `/api/agent` may return are listed in the contract and defined in `backend/app/agent.py`. None change.

## Agent flow
None. The conversation flow does not change.

## Open decisions
- Should the WebSocket accept a native app without an `Origin` header? Today it does not. The cloud deploy change is where this is planned to change; until then apps send the header.

## Risks
- Reply shapes that appear only with real services (audio, pages, pill pockets) are written from the code, and the test cannot check them without keys.
- Which pill detector runs changes the shape of `full` and `empty`.
- Rate limits are shared, so a few busy devices can use them up.
