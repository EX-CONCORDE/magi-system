# MAGI-API V3

MAGI-API V3 は Brain API と Cockpit を同じ Express server で提供します。

## 概要

- API/Cockpit port: `3000`
- LLM backend: 1 台の LM Studio
- LM Studio endpoint: `LM_STUDIO_URL` または `AI_HOST` + `AI_PORT`
- Cockpit: `http://localhost:3000/`

V3 では MELCHIOR-1 / BALTHASAR-2 / CASPER-3 が別々のマシンや別々のモデルを持つ構成ではありません。3 人格は同じ LM Studio の Chat Completions endpoint に送られ、system prompt だけで役割を分けます。

## 人格

| MAGI | 役割 | 判断軸 |
|---|---|---|
| MELCHIOR-1 | 科学者 | 論理、数値、実証性、実現可能性 |
| BALTHASAR-2 | 母 | 人命、安全、保護、弱者への影響 |
| CASPER-3 | 女 | 感情、関係性、直感、社会的受容性 |

## Setup

```sh
cp .env.example .env
npm install
npm start
```

`.env` の最小構成:

```ini
PORT=3000
LM_STUDIO_URL=http://localhost:1234/v1/chat/completions
AI_MODEL=local-model
```

## Endpoints

| Endpoint | Method | 説明 |
|---|---|---|
| `/` | GET | Cockpit |
| `/health` | GET | API と LM Studio 設定の確認 |
| `/api/magi/info` | GET | MAGI 人格・backend 情報 |
| `/api/magi/melchior` | POST | MELCHIOR-1 個別問い合わせ |
| `/api/magi/balthasar` | POST | BALTHASAR-2 個別問い合わせ |
| `/api/magi/casper` | POST | CASPER-3 個別問い合わせ |
| `/api/magi/broadcast` | POST | 3 人格へ一斉送信 |
| `/api/magi/discuss` | POST | 合議 |
| `/api/magi/status` | GET | 思考状態 |
| `/api/magi/usage` | GET | API/LM Studio ホスト使用状況 |
| `/api/history` | GET | 履歴 |

POST body:

```json
{
  "topic": "審議する議題"
}
```

## 動作確認

```sh
curl http://localhost:3000/health
curl -X POST http://localhost:3000/api/magi/broadcast \
  -H "Content-Type: application/json" \
  -d '{"topic":"MAGI V3 は正常に動作しているか"}'
```

## Notes

- `MELCHIOR_URL` / `BALTHASAR_URL` / `CASPER_URL` は V3 では使いません。
- Cockpit は API 本体から配信されるため、通常は `Cockpit/server.js` を単独起動する必要はありません。
- `history.db` は API 利用履歴とトークン履歴を保存する SQLite database です。
