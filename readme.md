# MAGI System

このリポジトリは複数ブランチ由来の MAGI 実装が混在しています。今後の作業対象は `V3/` 配下です。

## V3 の方針

V3 では、MAGI-API と MAGI フロントエンドを分離したまま整理しています。

- `V3/MAGI-API`: Brain API + Cockpit。`localhost:3000` で起動し、Cockpit も表示します。
- `V3/MAGI-Frontend`: MAGI 表示用フロント。デフォルト `localhost:8080` から Brain API を叩きます。
- LLM backend は 3 台構成ではなく、1 台の LM Studio だけです。
- MELCHIOR-1 / BALTHASAR-2 / CASPER-3 は同じ LM Studio に問い合わせ、system prompt で人格を分けます。

## MAGI の役割

| MAGI | 役割 |
|---|---|
| MELCHIOR-1 | 科学者。論理、数値、検証可能性、実現可能性を重視します。 |
| BALTHASAR-2 | 母。人命、保護、安全、弱者への影響を重視します。 |
| CASPER-3 | 女。感情、関係性、直感、社会的受容性を重視します。 |

## Quick Start

1. LM Studio を起動し、OpenAI compatible server を有効化します。

   既定値:

   ```text
   http://localhost:1234/v1/chat/completions
   ```

2. Brain API + Cockpit を起動します。

   ```sh
   cd V3/MAGI-API
   cp .env.example .env
   npm install
   npm start
   ```

   Cockpit: `http://localhost:3000/`

3. MAGI Frontend を起動します。

   ```sh
   cd V3/MAGI-Frontend
   cp .env.example .env
   npm install
   npm start
   ```

   Frontend: `http://localhost:8080/`

詳しい構成と API は [V3/README.md](/Users/kaeru/Documents/GitHub/magi-system/V3/README.md) を参照してください。
