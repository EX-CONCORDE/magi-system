# MAGI System 開発者ドキュメント

**MAGI System Brain API** の開発者向けドキュメントへようこそ。
このドキュメントでは、サードパーティの開発者がMAGIの意思決定エンジンを利用したアプリケーション（ダッシュボード、チャットインターフェース、分析ツールなど）を構築するためのAPIエンドポイント仕様について説明します。

## 1. 概要

MAGI Brain APIは、3つのMAGIスーパーコンピュータ（MELCHIOR, BALTHASAR, CASPER）を統括する中央ディレクターとして機能します。複数のLLMを協調させ、統一されたインターフェースを通じて合議や意思決定を行う機能を提供します。

### ベースURL
すべてのAPIリクエストは以下のURLに対して行います：
```
http://<MAGI_BRAIN_IP>:3000
```
*（デフォルトポートは 3000 です）*

### 認証
サーバー設定によってはAPIキーが必要です。
- **HTTPヘッダー**: `x-api-key: <YOUR_API_KEY>`
- **クエリパラメータ**: `?api_key=<YOUR_API_KEY>`

---

## 2. コア意思決定 API

MAGIから回答を得るための主要なインターフェースです。

### 2.1 Discuss (合議モード)
3体のMAGIによる完全な議論を開始します。MAGIたちは議題について議論し、互いに反論を行い、最終的に多数決または合意によって決定（可決/否決/条件付き可決など）を下します。

- **エンドポイント**: `POST /api/magi/discuss`
- **リクエストボディ**:
  ```json
  {
    "topic": "人類補完計画を承認すべきか？"
  }
  ```
- **レスポンス**:
  ```json
  {
    "mode": "consultation",
    "final_decision": "Denis (否決)", // Approve, Denis, Pending など
    "vote_breakdown": {
      "MELCHIOR-1": "Deny",
      "BALTHASAR-2": "Approve",
      "CASPER-3": "Deny"
    },
    "transcript": [
      {
        "name": "MELCHIOR-1",
        "content": "人類の存続を前提とすれば...",
        "type": "initial_stance"
      },
      ...
    ],
    "formatted_transcript": "MELCHIOR-1: ...",
    "tokens_used": 15420
  }
  ```

### 2.2 Broadcast (一斉送信モード)
3体のMAGIに対して同時に同じプロンプトを送信します。MAGI間の相談（議論）は行われません。偏りのない独立した意見を収集するのに適しています。

- **エンドポイント**: `POST /api/magi/broadcast`
- **リクエストボディ**:
  ```json
  {
    "topic": "使徒の攻撃パターンを分析せよ。"
  }
  ```
- **レスポンス**:
  ```json
  {
    "MELCHIOR-1": { "response": "..." },
    "BALTHASAR-2": { "response": "..." },
    "CASPER-3": { "response": "..." },
    "tokens_used": 4500
  }
  ```

### 2.3 Individual Query (個別モード)
特定のMAGIを個別に指定して問い合わせを行います。

- **エンドポイント**:
  - `POST /api/magi/melchior`
  - `POST /api/magi/balthasar`
  - `POST /api/magi/casper`
- **リクエストボディ**:
  ```json
  {
    "topic": "対象の科学的分析を求む。"
  }
  ```
- **レスポンス**:
  ```json
  {
    "response": "分析完了。確率は 99.9% です。",
    "tokens_used": 1200
  }
  ```

---

## 3. システム・ステータス API

MAGIネットワークの状態を監視するためのエンドポイントです。

### 3.1 システム情報の取得
利用可能なMAGIモデルとAPIエンドポイント情報を返します。

- **エンドポイント**: `GET /api/magi/info`
- **レスポンス**:
  ```json
  {
    "available_models": [
      { "name": "MELCHIOR-1", "personality_summary": "科学者としての..." },
      ...
    ],
    "endpoints": { ... }
  }
  ```

### 3.2 思考ステータスの取得
現在リクエストを処理中（思考中）のMAGIを確認します。

- **エンドポイント**: `GET /api/magi/status`
- **レスポンス**:
  ```json
  {
    "any_thinking": true,
    "magi": {
      "MELCHIOR-1": { "thinking": true, "topic": "パターン青を解析中..." },
      "BALTHASAR-2": { "thinking": false, "topic": null },
      "CASPER-3": { "thinking": false, "topic": null }
    }
  }
  ```

### 3.3 リソース使用状況の取得
各MAGIユニットをホストしているマシンのリアルタイムCPU/GPU/RAM使用率を取得します。

- **エンドポイント**: `GET /api/system/usage`
- **レスポンス**:
  ```json
  {
    "api_server": { "cpu": 12, "memory": 40 },
    "hosts": {
      "MELCHIOR-1": { "cpu_load": 45, "gpu_load": 80, ... },
      ...
    }
  }
  ```

### 3.4 履歴の取得
過去のAPIコール、議論、リソース使用状況などの履歴を取得します。

- **エンドポイント**: `GET /api/history`
- **レスポンス**: タイムスタンプ、トピック、結果を含むトランザクションの配列。

---

## 4. エラーハンドリング

APIは標準的なHTTPステータスコードを使用します：

- `200 OK`: リクエスト成功。
- `400 Bad Request`: 必須パラメータの欠落（例：`topic`）。
- `401 Unauthorized`: APIキーが無効、または指定されていない。
- `404 Not Found`: エンドポイントが存在しない。
- `500 Internal Server Error`: サーバー内部エラー、またはLLMの呼び出し失敗。
- `502 Bad Gateway`: プロキシまたはアップストリーム接続の失敗。

## 5. 実装例 (Python)

```python
import requests

MAGI_URL = "http://localhost:3000"

def consult_magi(topic):
    url = f"{MAGI_URL}/api/magi/discuss"
    payload = {"topic": topic}
    
    try:
        response = requests.post(url, json=payload)
        response.raise_for_status()
        
        result = response.json()
        print(f"決定: {result['final_decision']}")
        
        for vote_name, decision in result['vote_breakdown'].items():
            print(f"  - {vote_name}: {decision}")
            
    except requests.exceptions.RequestException as e:
        print(f"MAGI Error: {e}")

consult_magi("エヴァンゲリオン初号機、出撃させて良いか？")
```
