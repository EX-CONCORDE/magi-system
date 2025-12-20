# MAGI Admin

NERV風コックピットデザインのMAGI System管理ダッシュボード。

## セットアップ

```bash
cd MAGI-Admin
npm start
```

ブラウザで `http://localhost:3000` にアクセス。

## 設定

右下の⚙️ボタンから：
- **Brain API URL:** Brain APIサーバーのアドレス（例: `http://192.168.2.83:3000`）
- **Refresh Interval:** データ更新間隔（ミリ秒）

## Cloudflared で公開

```bash
cloudflared tunnel --url http://localhost:3000
```

## 機能

- MAGI STATUS MONITOR - 3体の思考状態・CPU/GPU/RAM
- TOKEN USAGE HISTORY - トークン使用量グラフ
- TOTAL TOKENS - 累計トークン数
- API CALL HISTORY - API呼び出し履歴（クリックで詳細展開）
- API SERVER USAGE - サーバー使用状況ゲージ
