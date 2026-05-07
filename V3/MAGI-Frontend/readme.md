# MAGI Frontend V3

MAGI Frontend V3 は、MAGI 風の表示 UI です。LLM には直接接続せず、`V3/MAGI-API` の REST API を呼び出します。

## 既定の接続

| 項目 | 既定値 |
|---|---|
| Frontend port | `8080` |
| MAGI API URL | `http://localhost:3000` |
| Mode | `1` 合議モード |

## Setup

```sh
cp .env.example .env
npm install
npm start
```

ブラウザで見る場合:

```text
http://localhost:8080/
```

Electron window も同時に起動します。

## `.env`

```ini
MAGI_API_URL=http://localhost:3000
PORT=8080
MAGI_MODE=1
SCREENSAVER_TIMEOUT=600
```

`MAGI_MODE`:

| 値 | 動作 |
|---|---|
| `1` | `/api/magi/discuss` を使う合議モード |
| `2` | `/api/magi/broadcast` を使う一斉送信モード |

入力欄で `/broadcast 議題` と書くと、一時的に一斉送信モードで実行できます。

## UI と API の関係

- 審議開始: `POST /api/magi/discuss` または `POST /api/magi/broadcast`
- 思考表示: `GET /api/magi/status` を polling
- 投票色: API の `vote_breakdown` / `results` を反映
- 緊急停止: フロント側で実行中 request を abort し、UI を待機に戻します

MAGI-API と Frontend は別プロセスのままです。API と同じ port を使う場合は、どちらかの `PORT` を変えてください。
