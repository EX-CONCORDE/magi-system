# MAGI Admin

NERV風コックピットデザインのMAGI System管理ダッシュボード。

## セットアップ

```bash
cd MAGI-Admin
npm install
```

## 設定

`.env.example` を `.env` にコピーして編集:

```bash
copy .env.example .env
```

```ini
# Brain APIの内部ネットワークアドレス
BRAIN_API_URL=http://192.168.2.83:3000

# ダッシュボードサーバーのポート
PORT=3000
```

## 起動

```bash
npm start
```

ブラウザで `http://localhost:3000` にアクセス。

## Cloudflaredで公開

```bash
cloudflared tunnel --url http://localhost:3000
```

**重要:** このサーバーはAPIプロキシ機能を持っているため、ダッシュボードからのAPI呼び出しは自動的にBrain APIに転送されます。CORS/Mixed Contentの問題が解決されます。

## アーキテクチャ

```
インターネット                          内部ネットワーク
     │                                     │
     ├── Cloudflared ──► MAGI-Admin ──────►│
         (HTTPS)         Server            │
                         (localhost:3000)  │
                           │               │
                           └── Proxy ─────►│ Brain API
                                           │ (192.168.2.83:3000)
```

## 機能

- MAGI STATUS MONITOR - 3体の思考状態・CPU/GPU/RAM
- TOKEN USAGE HISTORY - トークン使用量グラフ  
- TOTAL TOKENS - 累計トークン数
- API CALL HISTORY - API呼び出し履歴（クリックで詳細展開）
- API SERVER USAGE - サーバー使用状況ゲージ
