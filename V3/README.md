# MAGI System V3

V3 は、散っていた Brain / MAGI-API / MAGI Frontend / Cockpit を整理し直した構成です。

## 構成

```text
V3/
├── MAGI-API/        # Brain API + Cockpit。localhost:3000 で起動
└── MAGI-Frontend/   # MAGI 表示フロント。localhost:8080 で起動
```

## 重要な変更

- MAGI-API は 3 台の個別 LLM ではなく、1 台の LM Studio にだけ問い合わせます。
- MELCHIOR-1 / BALTHASAR-2 / CASPER-3 は同じ LM Studio backend を使い、system prompt の人格だけを分けます。
- 人格は劇中と同じ役割に寄せています。
  - MELCHIOR-1: 科学者
  - BALTHASAR-2: 母
  - CASPER-3: 女
- Brain API 自体が Cockpit を配信します。`http://localhost:3000/` を開くと Cockpit が見えます。
- MAGI Frontend は API とは別プロセスです。デフォルトでは `http://localhost:8080/` で起動します。

## 起動順

1. LM Studio を起動し、OpenAI compatible server を有効にします。
   - 既定 endpoint: `http://localhost:1234/v1/chat/completions`

2. Brain API + Cockpit を起動します。

   ```sh
   cd V3/MAGI-API
   cp .env.example .env
   npm install
   npm start
   ```

   Cockpit: `http://localhost:3000/`

3. MAGI Frontend を起動します。

   ```sh
   cd V3/MAGI-Frontend
   cp .env.example .env
   npm install
   npm start
   ```

   Frontend: `http://localhost:8080/`

## API

すべて JSON です。

```sh
curl http://localhost:3000/health
curl http://localhost:3000/api/magi/info
curl -X POST http://localhost:3000/api/magi/discuss \
  -H "Content-Type: application/json" \
  -d '{"topic":"この作戦を実行すべきか"}'
```

主要 endpoint:

| Endpoint | 用途 |
|---|---|
| `GET /health` | API/Cockpit/LM Studio 設定の確認 |
| `GET /api/magi/info` | MAGI 人格と shared LM Studio backend の確認 |
| `POST /api/magi/melchior` | MELCHIOR-1 だけに問い合わせ |
| `POST /api/magi/balthasar` | BALTHASAR-2 だけに問い合わせ |
| `POST /api/magi/casper` | CASPER-3 だけに問い合わせ |
| `POST /api/magi/broadcast` | 3 人格へ一斉問い合わせ |
| `POST /api/magi/discuss` | 合議モード |
| `GET /api/magi/status` | 思考状態 |
| `GET /api/magi/usage` | API/LM Studio ホスト使用状況 |
| `GET /api/history` | トークン・議題・API 履歴 |

## ポート

| Component | Default |
|---|---|
| LM Studio | `localhost:1234` |
| MAGI-API + Cockpit | `localhost:3000` |
| MAGI Frontend | `localhost:8080` |

API と Frontend は別々のままです。Pocket-magi / Discord 側は Brain API の `{ topic }` 形式 endpoint を叩けば V3 と同じ経路を使えます。
