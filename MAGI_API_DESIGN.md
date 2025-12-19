# MAGI System - Brain Component API Design Specification

This document outlines the design and implementation procedures for the updated MAGI System Core "Brain" API. The goal is to separate the MAGI logic from the current Discord bot and expose it as a RESTful Service that other developers can utilize.

## 1. System Overview

The **MAGI Brain API** acts as an intelligent controller/gateway that coordinates three distinct LLM personalities (MELCHIOR, BALTHASAR, CASPER). It provides endpoints for requesting single-model opinions, broadcasting topics to all models potentially with no interaction, and a complex "Consultation" mode where the models debate amongst themselves.

### Core Components
- **API Server**: Express.js based REST API.
- **Brain Engine**: Logic module handling LLM interactions, prompts, debate management, and state tracking.
- **Resource Monitor**: Module for tracking system stats (CPU/GPU/RAM).

## 2. Environment & Prerequisites

### Dependencies
The following Node.js packages are required:
- `express`: For handling API requests.
- `cors`: To allow cross-origin requests from other tools.
- `dotenv`: Environmental variable management.
- `systeminformation`: For fetching CPU/GPU/RAM usage.
- `node-fetch` (or native global `fetch` in Node 18+): For calling LLM backends.

### Environment Variables
Configure these in `.env`:
```env
# Server Configuration
PORT=3000
API_KEY=your_secure_api_key_here  # Optional but recommended for access control

# LLM Backends (LM Studio / OpenAI Compatible)
MELCHIOR_URL=http://192.168.2.84:1234/v1/chat/completions
BALTHASAR_URL=http://192.168.2.24:1234/v1/chat/completions
CASPER_URL=http://192.168.2.89:1234/v1/chat/completions

# Deliberation Settings
MAX_DISCUSSION_LOOPS=6
DISCUSSION_TEMPERATURE=0.7
DECISION_TEMPERATURE=0.5
```

## 3. Architecture & File Structure

It is recommended to create a dedicated server file and refactor the existing engine to be framework-agnostic.

```text
/
├── api_server.js       # [NEW] Main Express entry point, routes
├── brain_core.js       # [NEW/REFACTOR] The core MAGI logic (refactored from magiEngine.js)
├── resource_monitor.js # [NEW] System usage logic
├── db.js               # [EXISTING] Keep if persistence is needed (optional for pure API)
└── .env
```

## 4. API Endpoints Specification

All API responses should generally return JSON.

### 4.1. Single MAGI Query
Directly queries a specific MAGI model with the user's topic.

- **Endpoints**:
    - `POST /api/magi/melchior`
    - `POST /api/magi/balthasar`
    - `POST /api/magi/casper`
- **Request Body**:
  ```json
  {
    "topic": "Put the user's question or topic here"
  }
  ```
- **Process**:
  1. Construct the specific system prompt for the target MAGI (Reuse `personalities` from `magiEngine.js`).
  2. Send request to the corresponding `_URL`.
  3. Return the text response.
- **Response**:
  ```json
  {
    "model": "MELCHIOR-1",
    "result": "Approved: Logically sound...",
    "raw_response": "..."
  }
  ```

### 4.2. MAGI (No Consultation)
Broadcasts the topic to all three MAGI models independently. They do not see each other's responses.

- **Endpoint**: `POST /api/magi/broadcast`
- **Request Body**:
  ```json
  {
    "topic": "Agenda topic"
  }
  ```
- **Process**:
  1. Send parallel requests to MELCHIOR, BALTHASAR, and CASPER.
  2. Use their specific "Decision" prompts to get a quick stance.
  3. Aggregate results.
- **Response**:
  ```json
  {
    "mode": "broadcast",
    "results": [
      { "name": "MELCHIOR-1", "decision": "可決", "reason": "..." },
      { "name": "BALTHAZAR-2", "decision": "否決", "reason": "..." },
      { "name": "CASPER-3", "decision": "条件付き可決", "reason": "..." }
    ]
  }
  ```

### 4.3. MAGI (Consultation)
The core feature. Initiates a multi-turn debate among the MAGI models.

- **Endpoint**: `POST /api/magi/discuss`
- **Request Body**:
  ```json
  {
    "topic": "Complex ethical dilemma topic"
  }
  ```
- **Process (Brain Logic)**:
  The `Consultation` logic (to be implemented in `brain_core.js`) follows this loop:
  1.  **Initial Stance**: Each MAGI formulates an initial stance (parallel).
  2.  **Debate Loop** (Repeat `MAX_DISCUSSION_LOOPS` times or until consensus/vote call):
      - **Planning Phase**: Each MAGI is asked "What is your next move?" (Statement, Question to X, Rebuttal to Y).
        - *Prompt*: "Given the history, who do you want to address? Output format: `ACTION,TARGET`".
      - **Execution Phase**: The system selects the most meaningful action (e.g., direct Rebuttals > General Statements).
      - **Action**: The selected MAGI generates a response addressing the target's previous point.
      - **Update History**: The transcript is updated and shared with all MAGI for the next turn.
  3.  **Final Decision**: After the loop, request a `Final Vote` from all 3 MAGI.
  4.  **Summary**: Generate a combined decision result.

- **Response**:
  ```json
  {
    "mode": "consultation",
    "final_decision": "条件付き可決",
    "vote_breakdown": {
      "MELCHIOR-1": "可決",
      "BALTHAZAR-2": "条件付き可決",
      "CASPER-3": "否決"
    },
    "transcript": [
      { "speaker": "MELCHIOR-1", "text": "...", "step": 1 },
      { "speaker": "BALTHAZAR-2", "text": "...", "step": 2 }
    ]
  }
  ```

### 4.4. System Usage
Returns the host machine's status.

- **Endpoint**: `GET /api/system/usage`
- **Process**:
  - Use `systeminformation` library.
  - `si.currentLoad()` for CPU.
  - `si.mem()` for RAM.
  - `si.graphics()` for GPU (if available/detectable, otherwise return null or simulated data if needed).
- **Response**:
  ```json
  {
    "cpu_load": 45.2,
    "memory_used_gb": 12.4,
    "memory_total_gb": 32.0,
    "gpu_load": 20.0
  }
  ```

## 5. Implementation Steps for Claude Opus4.5

1.  **Install Dependencies**:
    `npm install express cors systeminformation body-parser`
2.  **Create `brain_core.js`**:
    - Extract `personalities` and `MagiDeliberation` class from `magiEngine.js`.
    - Modify `MagiDeliberation`:
        - Ensure `getMagiNextMove` is active and used in the dialogue loop.
        - Implement the `runConsultation()` method that executes the `Initial -> Loop -> Final` flow described in 4.3.
        - Ensure URL fetching uses the new environment configurations.
3.  **Create `resource_monitor.js`**:
    - Wrapper around `systeminformation` to return a clean JSON object.
4.  **Create `api_server.js`**:
    - Setup Express app.
    - Implement the 6 routes.
    - Connect routes to `brain_core.js` methods and `resource_monitor.js`.
5.  **Run & Verify**:
    - Start server.
    - Test each endpoint with curl or Postman.

## 6. Logic Details for "Consultation" (Crucial)

To truly "let the MAGI decide who to argue against", the **Next Move** prompt is vital.

**Prompt Pattern for Next Move:**
> "You are [NAME]. Current topic: [TOPIC]. Transcript: [LOG].
> Available Actions: [REBUTTAL, QUESTION, STATEMENT].
> Targets: [MELCHIOR-1, BALTHAZAR-2, CASPER-3].
> Decide your next move to advance the debate.
> Output ONLY: Action, Target"

**Orchestration:**
- In each step of the loop, query ALL 3 models for their desired move.
- **Selection Heuristic**:
    - If anyone wants to `REBUTTAL`, prioritize that.
    - If multiple Rebuttals, pick one randomly or round-robin.
    - If no Rebuttals, look for `QUESTION`.
    - If only `STATEMENT`, pick one.
- Execute the selected move by prompting that specific MAGI: "You chose to [ACTION] [TARGET]. Their previous argument was '[TEXT]'. Generate your response now."
