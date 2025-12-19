# MAGI Brain API

MAGI System の中核となる Brain API サーバー。3つの異なる人格を持つAI（MELCHIOR, BALTHASAR, CASPER）を統合し、RESTful API として提供します。

## 概要

| MAGI | 人格 | AI Model | Host |
|------|------|----------|------|
| **MELCHIOR-1** | 科学者・論理的 | qwen2.5-corder-14b | 192.168.2.84 |
| **BALTHASAR-2** | 母性・保護者的 | llama-3-8b | 192.168.2.24 |
| **CASPER-3** | 感情的・直感的 | Phi-3-medium-128k-instruct | 192.168.2.89 |

## セットアップ

```bash
# 依存関係のインストール
npm install

# 環境変数の設定
cp .env.example .env
# .env を編集して各MAGIのURLを設定

# サーバー起動
npm start

# 開発モード（ホットリロード）
npm run dev
```

## API エンドポイント

### ヘルスチェック

```bash
GET /health
```

### MAGI 情報取得

```bash
GET /api/magi/info
```

### 単体クエリ（個別MAGI）

```bash
# MELCHIOR のみに質問
POST /api/magi/melchior
Content-Type: application/json
{
  "topic": "AIの倫理的使用について"
}

# BALTHASAR のみに質問
POST /api/magi/balthasar

# CASPER のみに質問
POST /api/magi/casper
```

### 相談無しモード（Broadcast）

3つのMAGIに独立して質問し、それぞれの回答を返します。MAGI同士は互いの回答を知りません。

```bash
POST /api/magi/broadcast
Content-Type: application/json
{
  "topic": "新しいプロジェクトを始めるべきか"
}
```

**レスポンス例:**
```json
{
  "mode": "broadcast",
  "results": [
    { "name": "MELCHIOR-1", "decision": "可決", "reason": "期待値が高く..." },
    { "name": "BALTHASAR-2", "decision": "条件付き可決", "reason": "リスク管理を..." },
    { "name": "CASPER-3", "decision": "可決", "reason": "直感的に..." }
  ]
}
```

### 相談ありモード（Consultation）

3つのMAGIが互いに討論し、最終判断を下します。

```bash
POST /api/magi/discuss
Content-Type: application/json
{
  "topic": "AIが人間の仕事を代替することについて"
}
```

**レスポンス例:**
```json
{
  "mode": "consultation",
  "final_decision": "条件付き可決",
  "vote_breakdown": {
    "MELCHIOR-1": "可決",
    "BALTHASAR-2": "条件付き可決",
    "CASPER-3": "否決"
  },
  "votes": [...],
  "transcript": [
    { "speaker": "MELCHIOR-1", "text": "...", "step": 0, "type": "initial_stance" },
    { "speaker": "BALTHASAR-2", "text": "...", "step": 1, "type": "rebuttal" }
  ]
}
```

### システム利用状況

```bash
GET /api/system/usage
```

## 決定の種類

MAGIは以下の5種類の決定を下すことができます：

- **可決**: 賛成
- **否決**: 反対
- **判断保留**: 情報不足のため判断を保留
- **条件付き可決**: 条件を満たせば賛成
- **条件付き否決**: 条件を満たさなければ反対

## 認証（オプション）

`.env` で `API_KEY` を設定すると、すべての `/api/*` エンドポイントで認証が必要になります：

```bash
curl -H "X-API-Key: your_api_key" http://localhost:3000/api/magi/info
```

## 旧システムからの移行

以前のDiscord Bot版のコードは `reference/` フォルダに移動されています。

## ライセンス

MIT
