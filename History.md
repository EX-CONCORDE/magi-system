# MAGI System 変更履歴

## Version 2.1.0-alpha (2026-01-09)

**動作モード切り替え機能の追加**

### 追加機能
- `MAGI_MODE` 環境変数による動作モード切り替え
  - `1` = 合議モード (discuss) - 三位一体の合議制で決議を行う（デフォルト）
  - `2` = 一斉送信モード (broadcast) - 全MAGIに同時送信し個別回答を取得
- 起動時にコンソールとログに動作モードを表示

### バグ修正
- ElectronがPORT環境変数を無視してlocalhost:3000に接続しようとする問題を修正
- main.jsでdotenvを読み込み、PORT環境変数と連動するように修正

### 変更されたファイル
| ファイル | 変更内容 |
|---|---|
| `.env.example` | `MAGI_MODE` 環境変数を追加 |
| `server.js` | MAGI_MODE読み取り、/configエンドポイントにmagiMode追加、動作モード表示 |
| `renderer.js` | 動作モードに応じた処理分岐を実装 |
| `main.js` | dotenv読み込み追加、PORT環境変数との連動、バージョン更新 |

### 注意事項
- `/broadcast [議題]` コマンドは引き続き強制的に一斉送信モードで動作します
- 環境変数MAGI_MODEが未設定の場合、デフォルトで合議モード(1)が使用されます

---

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
