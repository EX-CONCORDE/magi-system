# MAGI API V3 Design

## Goal

V3 keeps MAGI-API and the MAGI frontend separate, but removes the old three-host LLM topology. Brain API now acts as an orchestrator that sends all requests to one LM Studio OpenAI-compatible endpoint.

```text
MAGI Frontend  --->  MAGI-API / Brain  --->  LM Studio
                         |
                         +-- Cockpit
```

## Components

| Component | Responsibility |
|---|---|
| `api_server.js` | Express API, Cockpit static hosting, history recording |
| `brain_core.js` | MAGI prompts, LM Studio calls, broadcast/discuss orchestration |
| `thinking_flags.js` | in-memory thinking state for UI polling |
| `resource_monitor.js` | local CPU/GPU/RAM telemetry |
| `history_db.js` | SQLite token/history storage |
| `Cockpit/` | browser dashboard served at `/` |

## Backend Model

One endpoint is used for every MAGI:

```ini
LM_STUDIO_URL=http://localhost:1234/v1/chat/completions
AI_MODEL=local-model
```

The three MAGI differ by system prompt:

- MELCHIOR-1: scientist
- BALTHASAR-2: mother
- CASPER-3: woman

## Deliberation Flow

1. Collect initial stance from all MAGI.
2. Run a bounded debate loop.
3. Ask each MAGI for a final vote.
4. Aggregate votes into `final_decision`.
5. Store token usage, topic, and response history.

## Compatibility

External clients, including Discord-oriented clients such as Pocket-magi, should call:

- `POST /api/magi/broadcast`
- `POST /api/magi/discuss`

with body:

```json
{ "topic": "..." }
```
