# MAGI System 変更履歴

## Version 2.0.0-alpha (2026-01-09)

**MAGI-DEV.md準拠フロントエンド版への大規模リファクタリング**

### 破壊的変更
- **アーキテクチャ変更**: LLM処理を外部のMAGI Brain API（192.168.2.83:3000）に委譲
- **WebSocket廃止**: REST APIベースのポーリング方式に変更
- server.jsを1253行→56行に大幅簡素化

### 追加機能
- `POST /api/magi/discuss` (合議モード) 対応
- `POST /api/magi/broadcast` (一斉送信モード) 対応
- `GET /api/magi/status` ポーリングによる思考状態取得
- `/broadcast [議題]` コマンドで一斉送信モード実行

### 変更されたファイル
| ファイル | 変更内容 |
|---|---|
| `server.js` | LLM呼び出しロジック削除、静的ファイルサービングのみに簡素化 |
| `renderer.js` | WebSocket処理削除、REST API呼び出しに変更 |
| `.env.example` | `MAGI_API_URL` 追加、LLM関連設定削除 |
| `readme.md` | v2.0.0-alpha向けに全面書き換え |

### 環境変数の変更
**削除された環境変数:**
- `AI_HOST`, `AI_PORT`, `AI_URL`
- `MELCHIOR_AI_URL`, `BALTHAZAR_AI_URL`, `CASPER_AI_URL`
- `DELIBERATION_TIMEOUT`, `MAX_DISCUSSION_LOOPS`, `MIN_VOTE_CALLERS`
- `DECISION_TEMPERATURE`, `DECISION_MAX_TOKENS`, 他多数

**追加された環境変数:**
- `MAGI_API_URL`: MAGI Brain APIのURL

---

## Version 1.x (旧バージョン)

旧バージョンは直接LLM（LM Studio等）に接続してLLM処理を行う自己完結型システムでした。

### 主な機能
- WebSocketによるリアルタイム通信
- 三位一体の合議制
- 多角的討論プロセス
- 最終投票シーケンス
- 保守モード (`AKAGI_CHK`)
- スクリーンセーバー機能
