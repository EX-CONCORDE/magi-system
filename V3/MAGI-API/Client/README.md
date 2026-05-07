# MAGI Host Agent (Optional)

V3 normally does not need this agent. MAGI-API and all three MAGI personalities use one local LM Studio backend, and Cockpit reads local resource usage from the API server host.

Use this client only if you intentionally want an external process to report thinking/usage state to Brain API.

## Setup

```sh
cp .env.example .env
npm install
npm start
```

Default `.env`:

```ini
BRAIN_API_URL=http://localhost:3000
MAGI_NAME=MELCHIOR-1
BRAIN_API_KEY=
REPORT_INTERVAL=5000
AGENT_PORT=3001
LLM_SERVER_URL=http://localhost:1234
```
