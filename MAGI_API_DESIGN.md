# MAGIシステム - BrainコンポーネントAPI設計仕様書

本文書は、更新されたMAGIシステム・コア「Brain」APIの設計および実装手順を概説するものです。目的は、MAGIのロジックを現在のDiscordボットから分離し、他の開発者が利用できるRESTfulサービスとして公開することです。

## 1. システム概要

**MAGI Brain API**は、3つの異なるLLM人格（メルキオール、バルタザール、カスパー）を調整するインテリジェントなコントローラー/ゲートウェイとして機能します。単一モデルの意見を要求する機能、対話なしで全モデルにトピックを一斉送信する機能、そしてモデル同士が議論を行う複雑な「合議（Consultation）」モードのエンドポイントを提供します。

### コアコンポーネント
- **API Server**: Express.jsベースのREST API。
- **Brain Engine**: LLMとの対話、プロンプト、議論管理、状態追跡を処理するロジックモジュール。
- **Resource Monitor**: システム統計（CPU/GPU/RAM）を追跡するためのモジュール。

## 2. 環境と前提条件

### 依存関係
以下のNode.jsパッケージが必要です：
- `express`: APIリクエスト処理用。
- `cors`: 他のツールからのクロスオリジンリクエストを許可するため。
- `dotenv`: 環境変数管理用。
- `systeminformation`: CPU/GPU/RAM使用率の取得用。
- `node-fetch` (またはNode 18+のネイティブglobal `fetch`): LLMバックエンドの呼び出し用。

### 環境変数
`.env`に以下を設定します：
```env
# Server Configuration
PORT=3000
API_KEY=your_secure_api_key_here  # アクセス制御のために推奨（任意）

# LLM Backends (LM Studio / OpenAI Compatible)
MELCHIOR_URL=http://192.168.2.84:1234/v1/chat/completions
BALTHASAR_URL=http://192.168.2.24:1234/v1/chat/completions
CASPER_URL=http://192.168.2.89:1234/v1/chat/completions

# Deliberation Settings
MAX_DISCUSSION_LOOPS=6
DISCUSSION_TEMPERATURE=0.7
DECISION_TEMPERATURE=0.5
```

## 3. アーキテクチャとファイル構成

専用のサーバーファイルを作成し、既存のエンジンをフレームワークに依存しない形にリファクタリングすることを推奨します。

```text
/
├── api_server.js       # [新規] メインのExpressエントリーポイント、ルート設定
├── brain_core.js       # [新規/改修] コアMAGIロジック（magiEngine.jsからリファクタリング）
├── resource_monitor.js # [新規] システム使用率ロジック
├── db.js               # [既存] 永続化が必要な場合は保持（純粋なAPIとしては任意）
└── .env
```

## 4. APIエンドポイント仕様

すべてのAPIレスポンスは基本的にJSONを返します。

### 4.1. 単一MAGIクエリ
特定のMAGIモデルに対して、ユーザーのトピックについて直接問い合わせます。

- **エンドポイント**:
    - `POST /api/magi/melchior`
    - `POST /api/magi/balthasar`
    - `POST /api/magi/casper`
- **リクエストボディ**:
  ```json
  {
    "topic": "ここにユーザーの質問やトピックを入力"
  }
  ```
- **プロセス**:
  1. 対象MAGI用の特定のシステムプロンプトを構築します（`magiEngine.js`の`personalities`を再利用）。
  2. 対応する `_URL` にリクエストを送信します。
  3. テキスト応答を返します。
- **レスポンス**:
  ```json
  {
    "model": "MELCHIOR-1",
    "result": "Approved: 論理的に妥当であり...",
    "raw_response": "..."
  }
  ```

### 4.2. MAGI（非合議）
トピックを3つのMAGIモデルすべてに独立して一斉送信します。各モデルは互いの回答を見ることはありません。

- **エンドポイント**: `POST /api/magi/broadcast`
- **リクエストボディ**:
  ```json
  {
    "topic": "議題トピック"
  }
  ```
- **プロセス**:
  1. MELCHIOR、BALTHASAR、CASPERへ並列リクエストを送信します。
  2. それぞれの特定の「決定」プロンプトを使用して、即座にスタンスを取得します。
  3. 結果を集約します。
- **レスポンス**:
  ```json
  {
    "mode": "broadcast",
    "results": [
      { "name": "MELCHIOR-1", "decision": "可決", "reason": "..." },
      { "name": "BALTHAZAR-2", "decision": "否決", "reason": "..." },
      { "name": "CASPER-3", "decision": "条件付き可決", "reason": "..." }
    ]
  }
  ```

### 4.3. MAGI（合議）
コア機能です。MAGIモデル間でマルチターンの議論を開始します。

- **エンドポイント**: `POST /api/magi/discuss`
- **リクエストボディ**:
  ```json
  {
    "topic": "複雑な倫理的ジレンマのトピック"
  }
  ```
- **プロセス（Brainロジック）**:
  `Consultation` ロジック（`brain_core.js`に実装予定）は以下のループに従います：
  1.  **初期スタンス**: 各MAGIが初期スタンスを策定します（並列）。
  2.  **議論ループ** (`MAX_DISCUSSION_LOOPS`回、または合意/投票要求まで繰り返し):
      - **計画フェーズ**: 各MAGIに「次の行動はどうするか？」を問います（声明、Xへの質問、Yへの反論）。
        - *プロンプト*: "履歴を踏まえて、誰に対して発言したいですか？ 出力形式: `ACTION,TARGET`"。
      - **実行フェーズ**: システムが最も意味のある行動を選択します（例：直接的な反論 > 一般的な声明）。
      - **行動**: 選択されたMAGIがターゲットの以前の主張に対する応答を生成します。
      - **履歴更新**: 議事録が更新され、次のターンのために全MAGIと共有されます。
  3.  **最終決定**: ループ終了後、全3体のMAGIに「最終投票」を要求します。
  4.  **要約**: 統合された決定結果を生成します。

- **レスポンス**:
  ```json
  {
    "mode": "consultation",
    "final_decision": "条件付き可決",
    "vote_breakdown": {
      "MELCHIOR-1": "可決",
      "BALTHAZAR-2": "条件付き可決",
      "CASPER-3": "否決"
    },
    "transcript": [
      { "speaker": "MELCHIOR-1", "text": "...", "step": 1 },
      { "speaker": "BALTHAZAR-2", "text": "...", "step": 2 }
    ]
  }
  ```

### 4.4. システム使用状況
ホストマシンのステータスを返します。

- **エンドポイント**: `GET /api/system/usage`
- **プロセス**:
  - `systeminformation` ライブラリを使用します。
  - CPUには `si.currentLoad()`。
  - RAMには `si.mem()`。
  - GPUには `si.graphics()`（利用可能/検出可能な場合。それ以外はnullまたは必要に応じてシミュレーションデータ）。
- **レスポンス**:
  ```json
  {
    "cpu_load": 45.2,
    "memory_used_gb": 12.4,
    "memory_total_gb": 32.0,
    "gpu_load": 20.0
  }
  ```

## 5. Claude Opus 4.5向けの実装手順

1.  **依存関係のインストール**:
    `npm install express cors systeminformation body-parser`
2.  **`brain_core.js`の作成**:
    - `magiEngine.js`から`personalities`と`MagiDeliberation`クラスを抽出します。
    - `MagiDeliberation`を修正します：
        - `getMagiNextMove`が有効化され、対話ループで使用されるようにします。
        - 4.3で記述された「初期 -> ループ -> 最終」フローを実行する`runConsultation()`メソッドを実装します。
        - URLフェッチが新しい環境設定を使用するようにします。
3.  **`resource_monitor.js`の作成**:
    - `systeminformation`のラッパーとして、クリーンなJSONオブジェクトを返すようにします。
4.  **`api_server.js`の作成**:
    - Expressアプリをセットアップします。
    - 6つのルートを実装します。
    - ルートを`brain_core.js`のメソッドおよび`resource_monitor.js`に接続します。
5.  **実行と検証**:
    - サーバーを起動します。
    - curlまたはPostmanですべてのエンドポイントをテストします。

## 6. 「合議（Consultation）」のロジック詳細（重要）
「MAGIに誰と議論するかを決定させる」ためには、**Next Move**プロンプトが不可欠です。

**Next Move用のプロンプトパターン:**
> "あなたは[NAME]です。現在のトピック: [TOPIC]。議事録: [LOG]。
> 利用可能なアクション: [REBUTTAL（反論）, QUESTION（質問）, STATEMENT（声明）]。
> ターゲット: [MELCHIOR-1, BALTHAZAR-2, CASPER-3]。
> 議論を進めるための次の行動を決定してください。
> 出力は以下の形式のみ: Action, Target"

**オーケストレーション:**
- ループの各ステップで、3つのモデルすべてに希望する行動を問い合わせます。
- **選択ヒューリスティック**:
    - 誰かが`REBUTTAL`を希望する場合、それを優先します。
    - 複数の反論がある場合、ランダムまたはラウンドロビンで1つ選びます。
    - 反論がない場合、`QUESTION`を探します。
    - `STATEMENT`しかない場合、1つ選びます。
- 選択された行動を、その特定のMAGIにプロンプトして実行させます：「あなたは[TARGET]に対して[ACTION]することを選択しました。相手の以前の主張は『[TEXT]』でした。応答を生成してください。」
