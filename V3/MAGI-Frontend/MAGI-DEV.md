# MAGI Frontend V3 Developer Notes

The frontend is a display/client layer only. It does not call LM Studio directly.

## Environment

```ini
MAGI_API_URL=http://localhost:3000
PORT=8080
MAGI_MODE=1
```

## API Usage

- `MAGI_MODE=1`: `POST /api/magi/discuss`
- `MAGI_MODE=2`: `POST /api/magi/broadcast`
- polling: `GET /api/magi/status`

## Local Checks

```sh
node --check server.js
node --check main.js
node --check renderer.js
```
