# MAGI-SYSTEM

**Version: 2.0.0-alpha (MAGI-DEV.md準拠フロントエンド版)**

**NERV 最高意思決定機関**

---

## 日本語

### 概要

本システムは、特務機関NERVの中枢を成す三体のスーパーコンピュータ「MAGI」を模した、人格ベースの合議形成AIシステムのフロントエンドである。

**v2.0.0-alpha以降**では、バックエンドのMAGI Brain API（MAGI-DEV.md準拠）と連携し、GUIのみを提供する構成に変更された。

- **MELCHIOR-1**: 科学者としての人格。論理とデータに基づき、純粋に科学的な視点から結論を追求する。
- **BALTHASAR-2**: 母親としての人格。倫理と母性に基づき、人道的な保護を最優先とする。
- **CASPER-3**: 女として、また現実主義者としての人格。感情と生存戦略に基づき、最も現実的な選択肢を提示する。

### アーキテクチャ

```
┌─────────────────────┐     REST API      ┌─────────────────────┐
│   MAGI Frontend     │ ←───────────────→ │   MAGI Brain API    │
│   (このシステム)     │                   │   (192.168.2.83:3000) │
│   - Electron GUI    │                   │   - LLM処理          │
│   - 静的ファイル     │                   │   - 合議ロジック     │
└─────────────────────┘                   └─────────────────────┘
          ↓
  ポーリング: GET /api/magi/status
  合議要求: POST /api/magi/discuss
  一斉送信: POST /api/magi/broadcast
```

### 特徴

- **MAGI-DEV.md準拠**: MAGI Brain APIの仕様に完全準拠
- **REST APIベース**: WebSocketを廃止し、ポーリング方式でリアルタイム更新
- **シンプルなフロントエンド**: LLM処理を外部APIに委譲し、UIに特化

### 運用手順

1. **依存関係導入**:
   ```sh
   npm install
   ```

2. **環境変数設定**:
   `.env.example` を参考に `.env` ファイルを作成:
   ```sh
   cp .env.example .env
   ```
   
   主要な設定:
   - `MAGI_API_URL`: MAGI Brain APIのURL（デフォルト: `http://192.168.2.83:3000`）
   - `PORT`: ローカルサーバーポート（デフォルト: `8080`）
   - `SCREENSAVER_TIMEOUT`: スクリーンセーバー起動までの秒数

3. **システム起動**:
   ```sh
   node server.js
   ```
   これにより、静的ファイルサーバーが起動し、Electron製のGUIが表示される。

4. **議題提出**:
   インターフェースに議題を入力し、「承認プロセス開始」ボタンを押下する。

5. **特殊コマンド**:
   - `/maintenance_on`: システムを保守モードへ移行させる
   - `/maintenance_off`: 保守モードを終了し、通常運用モードへ復帰する
   - `/broadcast [議題]`: 一斉送信モードで議題を送信

### API連携

本システムは以下のMAGI Brain APIエンドポイントを使用します（詳細は`MAGI-DEV.md`を参照）:

| エンドポイント | メソッド | 説明 |
|---|---|---|
| `/api/magi/discuss` | POST | 合議モード - 3体のMAGIによる討論を開始 |
| `/api/magi/broadcast` | POST | 一斉送信モード - 3体のMAGIに同時に問い合わせ |
| `/api/magi/status` | GET | 思考ステータス - 各MAGIの思考状態を取得 |

### 技術構成

- **表示 (Frontend)**: Electron, HTML/CSS/JavaScript
  - **`main.js`**: Electronのメインプロセス
  - **`preload.js`**: セキュアなプリロードスクリプト
  - **`renderer.js`**: レンダラープロセス（API呼び出し、UI描画）
  - **`server.js`**: 静的ファイルサーバー（Express）
  - **`index.html` / `style.css`**: UIの骨格と外観

- **通信**: REST API（ポーリング方式）
  - `GET /api/magi/status` を500msでポーリングして思考状態を取得
  - WebSocketは廃止

---

## English

### Overview

This is the frontend for a personality-based consensus-building AI system modeled after the MAGI supercomputers of NERV.

**Since v2.0.0-alpha**, this system has been restructured to work with the MAGI Brain API (MAGI-DEV.md compliant) and provides only the GUI.

### Architecture

The frontend communicates with the external MAGI Brain API:
- `POST /api/magi/discuss` - Start a discussion
- `POST /api/magi/broadcast` - Broadcast a query
- `GET /api/magi/status` - Poll thinking status

### Operating Procedures

1. **Install Dependencies**: `npm install`
2. **Configure**: Copy `.env.example` to `.env` and set `MAGI_API_URL`
3. **Start**: `node server.js`

### **WARNING**

**FOR NERV EYES ONLY**

Released under the MIT License.
