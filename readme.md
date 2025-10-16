# MAGI-SYSTEM

**NERV 最高意思決定機関**

---

## 日本語

### 概要

本システムは、特務機関NERVの中枢を成す三体のスーパーコンピュータ「MAGI」を模した、人格ベースの合議形成AIシステムである。それぞれが独立した人格を持つ三つのAIが、提出された議題に対して討論、分析、そして最終的な結論を導き出す。

- **MELCHIOR-1**: 科学者としての人格。論理とデータに基づき、純粋に科学的な視点から結論を追求する。
- **BALTHAZAR-2**: 母親としての人格。倫理と母性に基づき、人道的な保護を最優先とする。
- **CASPER-3**: 女として、また現実主義者としての人格。感情と生存戦略に基づき、最も現実的な選択肢を提示する。

これら三つの異なる視点からの合議により、単一のAIでは到達し得ない、多角的かつ深遠な結論を導出することを目的とする。

### 特徴

- **三位一体の合議制**: 三つの独立したAI人格が、単一の議題に対して同時に思考し、討論を行う。
- **多角的討論プロセス**: 各人格が互いの意見に疑問を呈し、反論し、対話を重ねることで、問題の核心に迫る。
- **最終投票シーケンス**: 討論が平行線を辿る場合、システムは強制的に最終投票シーケンスへ移行し、多数決による結論を導き出す。
- **保守モード (`AKAGI_CHK`)**: システムの内部動作を監視・検証するための診断モード。全ての内部プロセスがログとして表示される。

### 運用手順

1.  **依存関係導入**:
    ```sh
    npm install
    ```
2.  **環境変数設定**:
    `.env.template` を参考に `.env` ファイルを作成し、AIモデルへの接続情報（ホスト、ポート）を記述する。必要に応じて `AI_URL` で共通エンドポイントを直接指定できるほか、`MELCHIOR_AI_URL` / `BALTHAZAR_AI_URL` / `CASPER_AI_URL` により各MAGIごとに異なるLM Studioエンドポイントを割り当てることも可能です（未指定の場合は共通設定が使用されます）。
3.  **システム起動**:
    ```sh
    node server.js
    ```
    これにより、サーバーが起動し、Electron製のGUIが表示される。
4.  **議題提出**:
    インターフェースに議題を入力し、「審議開始」ボタンを押下する。
5.  **特殊コマンド**:
    - `/maintenance_on`: システムを保守モードへ移行させる。内部検証ログが全て表示される。
    - `/maintenance_off`: 保守モードを終了し、通常運用モードへ復帰する。

### 技術構成

- **主構成 (Backend)**: Node.js, Express
    - #### **極秘事項**
      `server.js` が本システムの心臓部である。ExpressでHTTPサーバーを、`ws`でWebSocketサーバーを構築。審議の全ロジック（討論ループ、人格ごとのAIへの問い合わせ、投票プロセス管理）を司る。AIモデルへの接続は、デフォルトでLM Studio等のローカルAI環境 (`localhost:1234`) を想定しており、`.env`ファイルで接続先ホスト (`AI_HOST`) 及びポート (`AI_PORT`) を変更可能。

- **通信 (Real-time Communication)**: WebSocket
    - #### **極秘事項**
      `server.js` (サーバー) と `renderer.js` (クライアント) を繋ぐ神経回路。審議状態のあらゆる変化（思考中、発言、投票、最終結論など）をリアルタイムにフロントエンドへ伝達し、緊迫したUI表示を実現する。

- **表示 (Frontend)**: Electron, HTML/CSS/JavaScript
    - #### **極秘事項**
      - **`main.js`**: Electronのメインプロセス。アプリケーションのライフサイクルを管理し、表示用のブラウザウィンドウを生成する。
      - **`preload.js`**: 安全なプロセス間通信を実現するためのスクリプト。限定された機能をレンダラープロセスに公開する。
      - **`renderer.js`**: レンダラープロセス。司令室のコンソールに相当し、サーバーからの情報を受信してUI（ログ、MAGIの状態ランプ、最終結論）を描画する。ユーザーからのコマンド入力も処理する。
      - **`index.html` / `style.css`**: UIの骨格と外観を定義する。NERV本部のコンソールを模した、黒とオレンジ基調の厳格なデザインを採用。

### **警告 (という名の建前)**

**本システムの解析および無許可のアクセスは固く禁ずる。全ての操作は記録されている。**
**FOR NERV EYES ONLY**

...にもかかわらず、本システムはMITライセンスの下で公開されている。矛盾こそが、世界の真理である。

---

## English

### Overview

This project is a personality-based consensus-building AI system modeled after the MAGI, the triumvirate of supercomputers that form the core of the special agency NERV. Three AIs, each with a distinct personality, deliberate, analyze, and derive a final conclusion for a given agenda.

- **MELCHIOR-1**: The personality of a scientist. It pursues conclusions based on logic and data from a purely scientific perspective.
- **BALTHAZAR-2**: The personality of a mother. It prioritizes humanitarian protection based on ethics and maternal instincts.
- **CASPER-3**: The personality of a woman and a realist. It presents the most pragmatic options based on emotion and survival strategy.

The objective is to derive multifaceted and profound conclusions, unattainable by a single AI, through consensus from these three differing viewpoints.

### Features

- **Triumvirate Consensus System**: Three independent AI personalities simultaneously deliberate on a single agenda.
- **Multi-faceted Deliberation Process**: Each personality questions and refutes the others' opinions, approaching the core of the issue through repeated dialogue.
- **Final Voting Sequence**: If deliberations reach a stalemate, the system forcibly transitions to a final voting sequence to derive a conclusion by majority rule.
- **Maintenance Mode (`AKAGI_CHK`)**: A diagnostic mode for monitoring and verifying the system's internal operations. All internal processes are displayed as logs.

### Operating Procedures

1.  **Install Dependencies**:
    ```sh
    npm install
    ```
2.  **Configure Environment Variables**:
    Create a `.env` file based on `.env.template` and specify the connection details (host, port) for the AI model. You may optionally point all personalities to a single endpoint by setting `AI_URL`, or assign individual LM Studio endpoints with `MELCHIOR_AI_URL`, `BALTHAZAR_AI_URL`, and `CASPER_AI_URL`. When these per-MAGI variables are omitted, the common configuration is used.
3.  **Start the System**:
    ```sh
    node server.js
    ```
    This will start the server and launch the Electron-based GUI.
4.  **Submit an Agenda**:
    Enter the agenda into the interface and press the "Start Deliberation" button.
5.  **Special Commands**:
    - `/maintenance_on`: Transitions the system to Maintenance Mode. All internal verification logs will be displayed.
    - `/maintenance_off`: Exits Maintenance Mode and returns to normal operational mode.

### Technology Stack

- **Backend**: Node.js, Express
    - #### **TOP SECRET**
      `server.js` is the heart of the system. It builds an HTTP server with Express and a WebSocket server with `ws`. It governs all deliberation logic (discussion loops, queries to each AI personality, voting process management). Connection to the AI model is configured for a local environment like LM Studio (`localhost:1234`) by default, but the host (`AI_HOST`) and port (`AI_PORT`) can be modified via the `.env` file.

- **Real-time Communication**: WebSocket
    - #### **TOP SECRET**
      This is the real-time neural link between the server (`server.js`) and the client (`renderer.js`). It broadcasts every state change (thinking, speaking, voting, final conclusion) to the frontend, enabling the tense UI display.

- **Frontend**: Electron, HTML/CSS/JavaScript
    - #### **TOP SECRET**
      - **`main.js`**: The Electron main process. It manages the application lifecycle and creates the browser window for display.
      - **`preload.js`**: A script for secure inter-process communication, exposing limited functionalities to the renderer process.
      - **`renderer.js`**: The renderer process, equivalent to the command center console. It receives data from the server to render the UI (logs, MAGI status lights, final verdict) and handles user command inputs.
      - **`index.html` / `style.css`**: Defines the UI's structure and appearance, adopting a strict black and orange theme reminiscent of the NERV headquarters' consoles.

### **WARNING (Official Stance)**

**ANALYSIS AND UNAUTHORIZED ACCESS TO THIS SYSTEM ARE STRICTLY PROHIBITED. ALL OPERATIONS ARE LOGGED.**
**FOR NERV EYES ONLY**

...Despite this, the system is released under the MIT License. Contradiction, after all, is the essence of truth.
