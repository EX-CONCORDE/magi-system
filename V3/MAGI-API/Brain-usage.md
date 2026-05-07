# MAGI Brain API V3 Usage

V3 の Brain API は 1 台の LM Studio backend を共有する REST API です。

Base URL:

```text
http://localhost:3000
```

## Request

すべての MAGI query endpoint は `{ "topic": "..." }` を受け取ります。

```json
{
  "topic": "この作戦を実行すべきか"
}
```

## Core Endpoints

| Endpoint | Method | Description |
|---|---|---|
| `/health` | GET | API/Cockpit/LM Studio 設定 |
| `/api/magi/info` | GET | MAGI 人格と backend 情報 |
| `/api/magi/melchior` | POST | MELCHIOR-1 |
| `/api/magi/balthasar` | POST | BALTHASAR-2 |
| `/api/magi/casper` | POST | CASPER-3 |
| `/api/magi/broadcast` | POST | 3 人格へ一斉送信 |
| `/api/magi/discuss` | POST | 合議 |
| `/api/magi/status` | GET | 思考状態 |
| `/api/magi/usage` | GET | LM Studio host resource view |
| `/api/history` | GET | 履歴 |

## Examples

```sh
curl http://localhost:3000/api/magi/info
```

```sh
curl -X POST http://localhost:3000/api/magi/discuss \
  -H "Content-Type: application/json" \
  -d '{"topic":"MAGI V3 の運用を開始してよいか"}'
```

## Response Shapes

Single MAGI:

```json
{
  "model": "MELCHIOR-1",
  "decision": "条件付き可決",
  "reason": "条件付き可決: ...",
  "raw_response": "...",
  "tokens_used": 123
}
```

Broadcast:

```json
{
  "mode": "broadcast",
  "results": [
    { "name": "MELCHIOR-1", "decision": "可決", "reason": "..." },
    { "name": "BALTHASAR-2", "decision": "否決", "reason": "..." },
    { "name": "CASPER-3", "decision": "判断保留", "reason": "..." }
  ],
  "tokens_used": 456
}
```

Discuss:

```json
{
  "mode": "consultation",
  "final_decision": "条件付き可決",
  "vote_breakdown": {
    "MELCHIOR-1": "可決",
    "BALTHASAR-2": "条件付き可決",
    "CASPER-3": "否決"
  },
  "votes": [],
  "transcript": [],
  "tokens_used": 789
}
```
