# MAGI Brain API 利用ガイド (Brain-usage.md)

MAGI Systemの「Brain」コンポーネントが提供するAPIの利用マニュアルです。
本APIを使用することで、3つのMAGI人格（メルキオール、バルタザール、カスパー）との対話、議論のシミュレーション、およびシステム状態の監視を行うことができます。

## 1. 基本設定

### ベースURL
デフォルトでは以下のURLで動作します。
```
http://localhost:3000
```

### 認証
環境変数 `API_KEY` が設定されている場合、全てのリクエストに対してAPIキーが必要です。
ヘッダーまたはクエリパラメータで指定してください。

- **Header**: `x-api-key: YOUR_API_KEY`
- **Query Param**: `?api_key=YOUR_API_KEY`

---

## 2. APIエンドポイント詳細

すべてのリクエストとレスポンスは **JSON形式** です。

### 2.1. 個別MAGIへの問い合わせ
特定のMAGI人格に対して、単一のトピックについて意見を求めます。

**エンドポイント:**
- **MELCHIOR (科学):** `POST /api/magi/melchior`
- **BALTHASAR (母性):** `POST /api/magi/balthasar`
- **CASPER (女性):** `POST /api/magi/casper`

**リクエスト:**
```json
{
  "topic": "人類補完計画の是非について"
}
```

**レスポンス:**
```json
{
  "model": "MELCHIOR-1",
  "decision": "条件付き可決",
  "reason": "MELCHIOR-1: 条件付き可決: 科学的進歩として興味深いが、リスク評価が不十分。",
  "raw_response": "..."
}
```

### 2.2. 一斉ブロードキャスト (非議論モード)
トピックを3体のMAGIへ同時に送信し、それぞれの独立した見解を取得します。モデル間の対話はありません。

**エンドポイント:** `POST /api/magi/broadcast`

**リクエスト:**
```json
{
  "topic": "使徒の侵入に対する迎撃策"
}
```

**レスポンス:**
```json
{
  "mode": "broadcast",
  "results": [
    {
      "name": "MELCHIOR-1",
      "decision": "可決",
      "reason": "MELCHIOR-1: 可決: 最短時間での殲滅が可能。"
    },
    {
      "name": "BALTHASAR-2",
      "decision": "否決",
      "reason": "BALTHASAR-2: 否決: 市街地への被害甚大のため却下。"
    },
    {
      "name": "CASPER-3",
      "decision": "判断保留",
      "reason": "CASPER-3: 判断保留: パイロットの精神状態が懸念される。"
    }
  ]
}
```

### 2.3. 合議モード (MAGI Discussion)
MAGIシステムの中核機能です。3体のMAGIが相互に議論（反論・質問・主張）を行い、最終的な合意形成を試みます。

**エンドポイント:** `POST /api/magi/discuss`

**プロセス:**
1. **初期スタンス**: 各MAGIが第一印象を表明。
2. **議論ループ**: 互いの発言に対して反論や質問を行う（最大6ターン）。
3. **最終投票**: 議論を踏まえて最終決断を下す。

**リクエスト:**
```json
{
  "topic": "シンジ君をエヴァ初号機に乗せるべきか"
}
```

**レスポンス:**
```json
{
  "mode": "consultation",
  "final_decision": "条件付き可決",
  "vote_breakdown": {
    "MELCHIOR-1": "可決",
    "BALTHASAR-2": "否決",
    "CASPER-3": "条件付き可決"
  },
  "votes": [
    { "name": "MELCHIOR-1", "decision": "可決", "reason": "..." },
    { "name": "BALTHASAR-2", "decision": "否決", "reason": "..." },
    { "name": "CASPER-3", "decision": "条件付き可決", "reason": "..." }
  ],
  "transcript": [
    {
      "speaker": "MELCHIOR-1",
      "text": "彼のシンクロ率は最高値であり、合理的選択だ。",
      "step": 0,
      "type": "initial_stance",
      "timestamp": "2024-12-20T10:00:00.000Z"
    },
    {
      "speaker": "BALTHASAR-2",
      "text": "MELCHIOR-1に反論する。彼はまだ子供であり、精神的負荷が高すぎる。",
      "step": 1,
      "type": "rebuttal",
      "timestamp": "2024-12-20T10:00:10.000Z"
    }
    // ... 議論ログが続く
  ]
}
```

### 2.4. システム情報・ユーティリティ

#### ヘルスチェック
APIサーバーの稼働状況を確認します。
- **GET** `/health`

#### 利用可能モデル情報
各MAGIの人格設定やエンドポイント情報を取得します。
- **GET** `/api/magi/info`

#### システムリソース使用状況
ホストマシンのCPU、メモリ、GPU使用率を取得します。
- **GET** `/api/system/usage` (全ホスト情報を構造化して返す)
- **GET** `/api/system/local` (APIサーバー稼働ホストの生データ)

> 注意: 現在、リモートのLLMホスト（MELCHIOR/BALTHASAR/CASPER）のリソース監視は未実装（スタブ）であり、APIサーバー自身のローカル情報のみが正確に取得されます。

### 2.5. 履歴管理 (History API)
APIの利用履歴、トークン消費量、システム使用状況を追跡・取得する機能です。

**エンドポイント:** `GET /api/history`

**機能概要:**
本APIは以下の情報を取得します：

1. **合計トークン数**: 累計で消費されたLLMトークン数
2. **Topic別トークン履歴**: 直近3件のtopicとそれぞれの消費トークン数（循環バッファ方式で古いものから上書き削除）
3. **システム使用状況履歴**: 直近5分間のCPU/メモリ/GPU使用率（`/api/system/usage` または `/api/system/local` 呼び出し時に自動記録）
4. **API呼び出し履歴**: 直近10件のAPIリクエストとレスポンス（`/api/magi/discuss` の場合は議論ログ全体も含む）

**レスポンス:**
```json
{
  "total_tokens": 12345,
  "tokens_updated_at": "2024-12-20 10:30:00",
  "recent_topics": [
    {
      "topic": "人類補完計画について",
      "tokens_used": 580,
      "created_at": "2024-12-20 10:25:00"
    },
    {
      "topic": "使徒迎撃プラン",
      "tokens_used": 420,
      "created_at": "2024-12-20 10:20:00"
    },
    {
      "topic": "シンジ君の搭乗可否",
      "tokens_used": 1250,
      "created_at": "2024-12-20 10:15:00"
    }
  ],
  "recent_usage": [
    {
      "cpu_load": 45.2,
      "memory_used_gb": 12.4,
      "memory_total_gb": 32.0,
      "memory_usage_percent": 38.75,
      "gpu_load": 20.0,
      "gpu_memory_used_gb": 4.2,
      "gpu_memory_total_gb": 8.0,
      "recorded_at": "2024-12-20 10:29:00"
    }
  ],
  "api_history": [
    {
      "endpoint": "/api/magi/discuss",
      "method": "POST",
      "request_body": { "topic": "人類補完計画について" },
      "response_body": {
        "mode": "consultation",
        "final_decision": "条件付き可決",
        "vote_breakdown": { "...": "..." },
        "transcript": [ "... 全議論ログ ..." ]
      },
      "tokens_used": 580,
      "created_at": "2024-12-20 10:25:00"
    },
    {
      "endpoint": "/api/magi/melchior",
      "method": "POST",
      "request_body": { "topic": "テスト質問" },
      "response_body": { "model": "MELCHIOR-1", "decision": "可決", "..." },
      "tokens_used": 150,
      "created_at": "2024-12-20 10:22:00"
    }
  ]
}
```

**データ保持ポリシー:**

| データ種別 | 保持件数/期間 | 動作 |
| :--- | :--- | :--- |
| 合計トークン数 | 永続 | 累積加算されるのみ |
| Topic別トークン | 最新3件 | 4件目以降は古いものから自動削除 |
| システム使用状況 | 直近5分間 | 5分超過したデータは自動削除 |
| API履歴 | 最新10件 | 11件目以降は古いものから自動削除 |

**ストレージ:**
履歴データはプロジェクトルートの `history.db` (SQLite) に保存されます。環境変数 `HISTORY_DB_PATH` で保存先を変更可能です。

### 2.6. MAGI思考状態 (Thinking Status API)
各MAGIの現在の処理状態（思考中か否か）を取得・更新する機能です。外部アプリがMAGIの表示ステータスを変更するためにポーリングできます。

#### 状態取得

**エンドポイント:** `GET /api/magi/status`

**機能概要:**
全MAGIの現在の思考状態を取得します。外部アプリケーションがこのAPIをポーリングして、MAGIの処理状態をリアルタイムに表示できます。

**レスポンス:**
```json
{
  "any_thinking": true,
  "magi": {
    "MELCHIOR-1": {
      "thinking": true,
      "topic": "人類補完計画について",
      "started_at": "2024-12-20T10:30:00.000Z"
    },
    "BALTHASAR-2": {
      "thinking": false,
      "topic": null,
      "started_at": null
    },
    "CASPER-3": {
      "thinking": false,
      "topic": null,
      "started_at": null
    }
  }
}
```

| フィールド | 型 | 説明 |
| :--- | :--- | :--- |
| `any_thinking` | boolean | いずれかのMAGIが思考中であれば `true` |
| `magi` | object | 各MAGIの詳細状態 |
| `magi[名前].thinking` | boolean | 思考中であれば `true` |
| `magi[名前].topic` | string\|null | 処理中のトピック（最大100文字） |
| `magi[名前].started_at` | string\|null | 思考開始時刻（ISO 8601形式） |

#### 状態更新（MAGIホスト用）

**エンドポイント:** `POST /api/magi/status/update`

**機能概要:**
MAGIホスト（LLMサーバー）が自身の処理状態をBrain APIに通知するためのエンドポイントです。

**リクエスト:**
```json
{
  "name": "MELCHIOR-1",
  "thinking": true,
  "topic": "処理中のトピック"
}
```

| フィールド | 型 | 必須 | 説明 |
| :--- | :--- | :--- | :--- |
| `name` | string | ✓ | MAGI名 (MELCHIOR-1, BALTHASAR-2, CASPER-3) |
| `thinking` | boolean | ✓ | `true` で思考開始、`false` で思考終了 |
| `topic` | string | - | 処理中のトピック（任意） |

**レスポンス:**
```json
{
  "success": true,
  "status": {
    "thinking": true,
    "topic": "処理中のトピック",
    "started_at": "2024-12-20T10:30:00.000Z"
  }
}
```

#### MAGIホスト用クライアント

MAGIホスト上で動作するNode.jsクライアント `magi_notify_client.js` が提供されています。

**使用例:**
```javascript
const notifier = require('./magi_notify_client');

// 設定（環境変数でも可）
notifier.configure({
  brainApiUrl: 'http://brain-api:3000',
  magiName: 'MELCHIOR-1',
  apiKey: 'your-api-key'  // 任意
});

// 処理開始時
await notifier.notifyThinking('処理中のトピック');

// 処理終了時
await notifier.notifyIdle();
```

**環境変数:**
| 変数名 | デフォルト | 説明 |
| :--- | :--- | :--- |
| `BRAIN_API_URL` | `http://localhost:3000` | Brain APIサーバーのURL |
| `MAGI_NAME` | `MELCHIOR-1` | このMAGIインスタンスの名前 |
| `BRAIN_API_KEY` | (なし) | Brain API認証キー（任意） |

### 2.7. MAGIホストリソース使用状況 (Host Usage API)
MAGIホスト（LLMサーバー）のCPU/GPU/RAM使用状況を取得・報告する機能です。

#### ホストエージェント

`Client/` フォルダにMAGIホスト用エージェントが用意されています。

**セットアップ:**
1. `Client/` フォルダをMAGIホストにコピー
2. `npm install` で依存関係インストール
3. `.env.example` を `.env` にコピーして設定

**`.env` 設定例:**
```ini
BRAIN_API_URL=http://192.168.2.83:3000
MAGI_NAME=MELCHIOR-1
REPORT_INTERVAL=5000
AGENT_PORT=3001
```

**起動:**
```bash
cd Client
npm start
```

**エージェントのローカルAPI:**
| エンドポイント | メソッド | 用途 |
| :--- | :--- | :--- |
| `/thinking` | POST | 思考開始通知（LLMサーバーから呼び出し） |
| `/idle` | POST | 思考終了通知 |
| `/status` | GET | 現在のステータス取得 |
| `/health` | GET | ヘルスチェック |

#### 使用状況取得

**エンドポイント:** `GET /api/magi/usage`

**レスポンス:**
```json
{
  "magi": {
    "MELCHIOR-1": {
      "cpu_load": 45.2,
      "memory_used_gb": 12.4,
      "memory_total_gb": 32.0,
      "memory_usage_percent": 38.75,
      "gpu_load": 85.0,
      "gpu_memory_used_gb": 20.5,
      "gpu_memory_total_gb": 24.0,
      "reported_at": "2024-12-20T10:30:00.000Z",
      "received_at": "2024-12-20T10:30:01.000Z"
    },
    "BALTHASAR-2": null,
    "CASPER-3": null
  },
  "timestamp": "2024-12-20T10:30:05.000Z"
}
```

#### 使用状況報告（MAGIホスト用）

**エンドポイント:** `POST /api/magi/usage/report`

**リクエスト:**
```json
{
  "magi_name": "MELCHIOR-1",
  "cpu_load": 45.2,
  "memory_used_gb": 12.4,
  "memory_total_gb": 32.0,
  "memory_usage_percent": 38.75,
  "gpu_load": 85.0,
  "gpu_memory_used_gb": 20.5,
  "gpu_memory_total_gb": 24.0,
  "timestamp": "2024-12-20T10:30:00.000Z"
}
```

---

## 3. データ定義

### 決定ステータス (Decision)
MAGIが下す判断は以下のいずれかです。

| ステータス | 意味 |
| :--- | :--- |
| `可決` | 提案に全面的に賛成 |
| `否決` | 提案に反対 |
| `判断保留` | 情報不足や決め手に欠けるため判断を先送り |
| `条件付き可決` | 概ね賛成だが、いくつかの懸念や条件がある |
| `条件付き否決` | 概ね反対だが、特定の条件下なら再考の余地あり |

### MAGI人格設定

| ID | 人格名 | 特徴 | 役割 |
| :--- | :--- | :--- | :--- |
| **MELCHIOR-1** | メルキオール | 科学者 | 論理、効率、確率論を最優先し、感情を排除する。 |
| **BALTHASAR-2** | バルタザール | 母 | 安全、人命保護、現状維持を優先し、リスクを回避する。 |
| **CASPER-3** | カスパー | 女性 | 個人の感情、直感、倫理観、美学を優先する。 |

---

## 4. エラーハンドリング

APIは標準的なHTTPステータスコードを返します。

- **200 OK**: 成功
- **400 Bad Request**: リクエスト不正（必須パラメータ `topic` の欠落など）
- **401 Unauthorized**: APIキーが無効または不足
- **500 Internal Server Error**: LLM接続エラーや予期せぬサーバーエラー

**エラーレスポンス例:**
```json
{
  "error": "Missing required field: topic"
}
```
