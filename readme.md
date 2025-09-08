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
    `.env.template` を参考に `.env` ファイルを作成し、AIモデルへの接続情報（ホスト、ポート）を記述する。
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
      `server.js` が本システムの心臓部である。AI人格の管理、討論ループの制御、投票プロセスの管理、そしてAIモデル（HTTP経由）とフロントエンド（WebSocket経由）間の通信仲介を担う。全ての審議ロジックはここに集約される。

- **通信 (Real-time Communication)**: WebSocket
    - #### **極秘事項**
      サーバーとクライアントを繋ぐ神経回路。審議状態のあらゆる変化（思考中、発言、投票など）をリアルタイムにフロントエンドへ伝達し、緊迫したUI表示を実現する。

- **表示 (Frontend)**: Electron, HTML/CSS/JavaScript
    - #### **極秘事項**
      `renderer.js` が司令室のコンソールに相当する。サーバーからの情報を受信し、ログ、MAGIの状態、最終結論などを画面に描画する。ユーザーからのコマンド入力もここで行われる。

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
    Create a `.env` file based on `.env.template` and specify the connection details (host, port) for the AI model.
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
      `server.js` is the heart of the system. It orchestrates the AI personalities, manages the deliberation state machine (loops, voting transitions), and acts as the bridge between the AI model (via HTTP) and the client (via WebSocket). All deliberation logic is centralized here.

- **Real-time Communication**: WebSocket
    - #### **TOP SECRET**
      This is the real-time neural link between the server's logic and the frontend's visual representation. It broadcasts every state change (thinking, speaking, voting) to the client, enabling the tense UI display.

- **Frontend**: Electron, HTML/CSS/JavaScript
    - #### **TOP SECRET**
      `renderer.js` is the command and control interface. It receives real-time broadcasts from the server to update the UI state, display logs, and render the final verdict. It also handles user-initiated commands.

### **WARNING (Official Stance)**

**ANALYSIS AND UNAUTHORIZED ACCESS TO THIS SYSTEM ARE STRICTLY PROHIBITED. ALL OPERATIONS ARE LOGGED.**
**FOR NERV EYES ONLY**

...Despite this, the system is released under the MIT License. Contradiction, after all, is the essence of truth.
