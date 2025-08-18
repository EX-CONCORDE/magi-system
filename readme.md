# MAGI System UI (Electron + Express + WebSocket)

LM Studio 上のローカル LLM と連携し、3 つの人格 (MELCHIOR-1 / BALTHAZAR-2 / CASPER-3) が議題を審議して **可決 / 否決** を表示するデスクトップ UI です。  
UI は Electron、バックエンドは Express + WebSocket で構成されています。

<img width="1929" height="1106" alt="image" src="https://github.com/user-attachments/assets/f3c3de3b-7b42-4039-928e-04ddebed5580" />


---

## 動作要件

- Node.js **18 以上**（推奨: 20+ / 22+）
- LM Studio で API サーバを起動  
  - エンドポイント: `http://localhost:1234/v1/chat/completions`
  - 任意のモデル名（本アプリは `model: "local-model"` を指定）

> **LM Studio 側の準備**
> - LM Studio を起動 → 任意のモデルをロード → **“OpenAI Compatible Server”** を `localhost:1234` で開始  
> - CORS 設定は不要です（サーバは Node 側からアクセスします）

---

## セットアップ

このリポジトリの **本フォルダ直下** で以下を実行してください。

```bash
npm install
