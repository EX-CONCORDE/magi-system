# MAGI System – Discord Forum Bot

人格ベースの合議形成AI「MAGI」を、Discord フォーラムのスレッドに対して稼働させるためのボットです。フォーラムに投稿された議題を検知し、各スレッドに UUID を割り振り、会話履歴と判定結果を `conversation.db` に蓄積しながら LM Studio 上の LLM と連携して討論・最終判断を返答します。

## 機能概要

- フォーラムに新しいスレッドが作成されると、UUID を生成してスレッドに返信します。
- 大量の依頼が来ても UUID を即時通知し、FIFO キューで順番に処理します。
- スレッド内のメッセージ（質問・追記事項）を検知し、MAGI（MELCHIOR-1 / BALTHAZAR-2 / CASPER-3）が討論を実施します。
- MAGI の最終判断は「可決」「否決」「判断保留」「条件付き可決」「条件付き否決」の 5 種類に対応します。
- 各メッセージ・MAGI の発言・最終判断・総括は `conversation.db` に保存され、UUID で検索できます。
- スレッドには最終結果のみを返信します（討論途中のログは返信しません）。
- 同一議題を検知した場合は過去スレッドへのリンクを提示し、不要な再審議を防ぎます。

## セットアップ

1. **依存パッケージの導入**
   ```bash
   npm install
   ```

2. **環境変数の設定**
   - `.env.example` をコピーして `.env` を作成します。
   - 少なくとも以下を設定してください。
     - `DISCORD_TOKEN`: Discord ボットトークン
     - `DISCORD_FORUM_CHANNEL_ID`: 監視対象のフォーラムチャンネル ID
     - `AI_HOST`, `AI_PORT`, `AI_MODEL`: LM Studio などローカル推論サーバーへの接続先
   - 各 MAGI を異なる LM Studio に接続する場合は、`MELCHIOR_URL` / `BALTHASAR_URL` / `CASPER_URL` に Chat Completion エンドポイントを設定します（未設定の場合は `AI_HOST`/`AI_PORT` にフォールバックします）。

3. **LM Studio の起動**
   - 指定したホスト・ポートで Chat Completion API を公開しておきます。

4. **ボットの起動**
   ```bash
   npm start
   ```

## データベース

- `conversation.db`
  - `conversations`: スレッド ID・UUID・初回質問などを保持します。
- `messages`: ユーザー投稿、システム通知、MAGI 出力を時系列で保存します（MAGI の発言は JSON 形式で格納され、過去の議論を完全に復元できます）。
  - `decisions`: MAGI 三体それぞれの最終判断と理由を保持します。
  - `final_summaries`: 直近の最終判断結果と総括を保存します。
  - 同時に、各審議ごとに `transcripts/` 以下へテキストファイルを自動書き出しし、Discord返信時に添付します。

## 動作フロー

1. フォーラムにスレッドが作成されると、UUID を発行してスレッドに投稿します。
2. スレッド内にユーザーが投稿すると、投稿内容を `conversation.db` に保存します。
3. MAGI が討論を実施し、結果・理由・総括を生成します。
4. 生成された内容はデータベースに蓄積され、スレッドには最終結果のみ返信します。

## 環境変数（主要項目）

| 変数名                     | 説明                                           |
| -------------------------- | ---------------------------------------------- |
| `DISCORD_TOKEN`            | Discord ボットトークン                         |
| `DISCORD_FORUM_CHANNEL_ID` | 監視対象のフォーラムチャンネル ID              |
| `AI_HOST` / `AI_PORT`      | LM Studio など推論サーバーのホストとポート     |
| `AI_URL`                   | 単一の Chat Completion URL（個別 URL が無い場合に使用） |
| `MELCHIOR_URL` / `BALTHASAR_URL` / `CASPER_URL` | 各 MAGI が参照する LM Studio の Chat Completion URL |
| `AI_MODEL`                 | Chat Completion API に渡すモデル名             |
| `TRANSCRIPTS_DIR`          | 途中経過テキストを保存するディレクトリ（未設定時は `./transcripts`） |
| `MAGI_DEBUG`               | `1` を指定すると詳細ログを出力                |
| `CONVERSATION_DB_PATH`     | `conversation.db` の保存パスを変更する場合に設定 |

細かな討論パラメータ（ループ回数、タイムアウト、温度など）は `.env.example` を参照してください。

## 開発メモ

- ボットはフォーラム内の各スレッドを独立した議題とみなします。UUID をキーに履歴を検索できます。
- LM Studio の Chat Completion API に依存しており、ネットワーク上でアクセス可能である必要があります。
- 討論に必要なデバッグログは `MAGI_DEBUG=1` を設定することで標準出力に表示されます。

## ライセンス

MIT License
