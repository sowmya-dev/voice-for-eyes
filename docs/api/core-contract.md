# Contract with VoAI-core

[VoAI-core](https://github.com/Saketh-77/VoAI-core) holds the product logic for the web, iOS and Android apps. This is what this repository relies on. The core's own documents are the full description. For where to build a new feature, see [where-to-work.md](../where-to-work.md).

## What this repository takes from it
| | |
|---|---|
| Release | the `voai-core` address in [`web/package.json`](../../web/package.json). Raising it is the only way core changes reach the web app |
| Behaviour | safety, expiry, label reading rules, conversation, reply text, screen text, pill-count agreement: [specs](https://github.com/Saketh-77/VoAI-core/tree/main/openspec) |
| Interface | `createAssistant(ports)` and the View: [host contract](https://github.com/Saketh-77/VoAI-core/blob/main/docs/host-ports.md) |

## What the web app must supply
The host functions of that contract, in `web/js/io/ports.js`: camera, speech, timers, dialling, screens and calls to the backend.

## Where the core and the backend meet
The core's `agent` and `cloud` requests are the bodies of `POST /api/agent` and `POST /api/cloud` in the [backend contract](contract.md). Languages, actions, topics and medical words must match; `web/test/shared.test.js` fails when the pinned release and the backend differ.

## Changing behaviour
1. Behaviour the core decides: propose and release it in `VoAI-core`, then raise the version here.
2. Backend, camera, speech or screens: propose it here.
3. Both: a change in each, the core released first.
