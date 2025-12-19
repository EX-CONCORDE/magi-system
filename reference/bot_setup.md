# Discord Bot 設定手順書

MAGI Discord Bot を稼働させるために、Discord Developer Portal で行う設定手順をまとめています。  
手順に沿ってボットを作成し、トークン・チャンネル ID を `.env` に設定してください。

---

## 1. アプリケーションの作成

1. [Discord Developer Portal](https://discord.com/developers/applications) にアクセスし、ログインします。  
2. 「New Application」をクリックし、任意の名前（例: `MAGI Forum Bot`）でアプリケーションを作成します。

## 2. Bot ユーザーの作成とトークン取得

1. 作成したアプリケーションを開き、左メニューの **Bot** を選択します。  
2. 「Add Bot」 → 「Yes, do it!」で Bot ユーザーを追加します。  
3. `Token` セクションで「Reset Token」をクリックし、表示されたトークンを `.env` の `DISCORD_TOKEN` に設定します。
   - トークンは一度しか表示されません。必ず安全な場所に保存してください。

## 3. Privileged Gateway Intents の有効化

1. 同じ **Bot** ページ内で `Privileged Gateway Intents` を確認します。  
2. 以下を **すべて ON** にします。
   - `PRESENCE INTENT`（任意ですが、監視用途があれば ON 推奨）
   - `SERVER MEMBERS INTENT`（必須ではありませんが、ギルド情報を扱う場合に有用）
   - `MESSAGE CONTENT INTENT`（**必須**: スレッド内の発言内容を取得するため）
3. 最下部で「Save Changes」を押して保存します。

## 4. Bot の権限設定

### Bot ページでの既定権限

`Bot Permissions` で以下の権限を付与しておくと、サーバーに招待する際に同じ権限が反映されます。

- `Send Messages`
- `Send Messages in Threads`
- `Create Public Threads`
- `Create Private Threads`（必要なら）
- `Read Message History`
- `View Channels` / `Read Messages/View Channels`
- `Manage Threads`（必要に応じて。フォーラム運用方針に合わせて権限を調整してください）

### OAuth2 URL の生成

1. 左メニューの **OAuth2 → URL Generator** を開きます。  
2. `Scopes` で `bot` を選択。必要であれば `applications.commands`（スラッシュコマンド用）も選択できます。  
3. `Bot Permissions` に上記で設定した権限が表示されていることを確認します。  
4. 下部に生成された URL をコピーし、ブラウザで開いて対象サーバーに Bot を追加します。

## 5. Forum チャンネル ID の確認

1. Discord クライアントの「ユーザー設定 → 詳細設定」で **開発者モード** を ON にします。  
2. Bot を動かしたいフォーラムチャンネルを右クリックし、「ID をコピー」を選択します。  
3. コピーした ID を `.env` の `DISCORD_FORUM_CHANNEL_ID` に設定します。

## 6. `.env` の設定

`.env.example` をコピーして `.env` を作成し、以下を設定します。

```env
DISCORD_TOKEN=コピーした Bot トークン
DISCORD_FORUM_CHANNEL_ID=コピーしたフォーラムチャンネル ID

AI_HOST=localhost
AI_PORT=1234
AI_MODEL=local-model
```

AI 接続先やその他のパラメータは環境に合わせて調整してください。

## 7. Bot の起動

1. LM Studio などの推論サーバーを指定ポートで起動しておきます。  
2. プロジェクトディレクトリで依存関係をインストールします。
   ```bash
   npm install
   ```
3. Bot を起動します。
   ```bash
   npm start
   ```
4. Discord フォーラムに新しいスレッドが作成されると、UUID が自動返信され、以降スレッド内の会話を元に MAGI が討論結果を返します。

---

## トラブルシューティング

- **Bot がメッセージを取得しない**  
  - `MESSAGE CONTENT INTENT` が有効になっているか確認してください。
  - Bot がフォーラムチャンネルを閲覧できるロールまたは権限を持っているか確認してください。

- **スレッドに返信できない**  
  - Bot に `Send Messages` / `Send Messages in Threads` 権限が付与されているか確認してください。
  - ギルド側で Bot を制限するロール設定やチャンネル権限が無いかを確認してください。

- **AI へ接続できない**  
  - `.env` の `AI_HOST`, `AI_PORT`, `AI_MODEL` が LM Studio の設定と一致していることを確認してください。
  - ネットワーク経路（ファイアウォールなど）を確認してください。

これで Discord Developer Portal 側の準備は完了です。 Bot を起動し、フォーラムでの運用を開始できます。
