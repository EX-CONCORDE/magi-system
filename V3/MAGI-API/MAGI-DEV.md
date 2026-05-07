# MAGI V3 Developer Notes

## Ports

| Service | Default |
|---|---|
| LM Studio | `localhost:1234` |
| MAGI-API + Cockpit | `localhost:3000` |
| MAGI Frontend | `localhost:8080` |

## Environment

```ini
PORT=3000
LM_STUDIO_URL=http://localhost:1234/v1/chat/completions
AI_MODEL=local-model
MAX_DISCUSSION_LOOPS=6
```

`MELCHIOR_URL`, `BALTHASAR_URL`, and `CASPER_URL` are intentionally not used in V3.

## Local Checks

```sh
node --check api_server.js
node --check brain_core.js
node --check Cockpit/app.js
```

## Manual Smoke Test

```sh
npm start
curl http://localhost:3000/health
curl -X POST http://localhost:3000/api/magi/broadcast \
  -H "Content-Type: application/json" \
  -d '{"topic":"smoke test"}'
```
