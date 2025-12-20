# MAGI Host Agent (Client)

MAGIホスト（LLMサーバー）上で動作するエージェントです。  
CPU/GPU/RAM使用状況と思考状態をBrain APIに報告します。

## セットアップ

### 1. このフォルダをMAGIホストにコピー

```
Client/
├── .env.example
├── magi_host_agent.js
├── package.json
└── README.md
```

### 2. 依存関係をインストール

```bash
cd Client
npm install
```

### 3. 環境設定

`.env.example` を `.env` にコピーして編集：

```bash
copy .env.example .env
```

`.env` ファイルを編集：
```ini
# Brain APIサーバーのURL
BRAIN_API_URL=http://192.168.2.83:3000

# このMAGIの名前（MELCHIOR-1, BALTHASAR-2, CASPER-3から選択）
MAGI_NAME=MELCHIOR-1

# 認証キー（任意）
BRAIN_API_KEY=

# 報告間隔（ミリ秒）
REPORT_INTERVAL=5000

# ローカルHTTPサーバーポート
AGENT_PORT=3001
```

### 4. 起動

```bash
npm start
```

## ローカルAPI

エージェントはポート3001でHTTPサーバーを起動します。  
LLMサーバーから以下のエンドポイントを呼び出せます：

| エンドポイント | メソッド | 用途 |
| :--- | :--- | :--- |
| `/thinking` | POST | 思考開始通知 |
| `/idle` | POST | 思考終了通知 |
| `/status` | GET | 現在のステータス |
| `/health` | GET | ヘルスチェック |

### 使用例

```javascript
// LLMサーバー側で処理開始時
fetch('http://localhost:3001/thinking', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ topic: 'Processing prompt...' })
});

// 処理終了時
fetch('http://localhost:3001/idle', { method: 'POST' });
```
