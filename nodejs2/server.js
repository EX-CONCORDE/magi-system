import express from "express";
import dotenv from "dotenv";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import { GoogleGenAI } from "@google/genai";
import { nanoid } from "nanoid";
import path from "node:path";
import { fileURLToPath } from "node:url";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT || 3000;
const MODEL_ID = process.env.GEMINI_MODEL_ID || "gemini-2.5-flash";
const API_KEY = process.env.GOOGLE_API_KEY;

if (!API_KEY) {
  console.error("ERROR: GOOGLE_API_KEY is not set in .env");
  process.exit(1);
}

const app = express();
app.use(morgan("dev"));
app.use(express.json({ limit: "512kb" }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));

app.use("/debate-stream", rateLimit({ windowMs: 60 * 1000, max: 6 }));

// 正しいクラス名は GoogleGenAI（公式Quickstart準拠）:contentReference[oaicite:2]{index=2}
const ai = new GoogleGenAI({ apiKey: API_KEY });

// JSON構造（Structured Output）:contentReference[oaicite:3]{index=3}
const responseSchema = {
  type: "OBJECT",
  properties: {
    round: { type: "INTEGER" },
    messages: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          persona: { type: "STRING" },
          utterance: { type: "STRING" },
          interim_vote: { type: "STRING", enum: ["承認", "否決", "保留"] }
        },
        required: ["persona", "utterance", "interim_vote"]
      }
    }
  },
  required: ["round", "messages"]
};

// Safety（必要に応じて調整）
const safetySettings = [
  { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
  { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
  { category: "HARM_CATEGORY_SEXUAL", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
  { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_MEDIUM_AND_ABOVE" }
];

const SYSTEM_PERSONA_SPEC = `
あなたは3名の内部評議会としてふるまいます。出力は必ずJSON構造（responseSchema）に従ってください。
3名は以下です。

1) メルキオール（科学者）
2) バルタザール（母）
3) カスパー（女）

ルール:
- 各ラウンドで3人が順に1回ずつ発言（メルキオール→バルタザール→カスパー）。
- 各人は毎ラウンドで暫定の賛否（承認/否決/保留）を明示（interim_vote）。
- ラウンド数は呼び出し側の round 番号を返すこと。
- 出力は responseSchema（JSON厳格）に完全準拠（追加キー禁止）。
`;

async function runOneRound({ topic, history, round }) {
  const system = `${SYSTEM_PERSONA_SPEC}
議題: """${topic}"""
ここまでの要約/論点: """${history.summary}"""
直近の暫定投票: ${JSON.stringify(history.votes)}
目的: 10ラウンドを最小とし、矛盾点を減らし、根拠を明確にしつつ結論に近づく。
今は Round ${round} を実行します。`;

  const result = await ai.models.generateContent({
    model: MODEL_ID,
    contents: [{ role: "user", parts: [{ text: system }] }],
    // 構造化出力（JSON Mode）:contentReference[oaicite:4]{index=4}
    responseMimeType: "application/json",
    responseSchema,
    // SDKの推奨シグネチャでは safety 等は config に入れる:contentReference[oaicite:5]{index=5}
    config: { safetySettings }
  });

  const text = result.text();       // JSON文字列
  return JSON.parse(text);          // { round, messages: [...] }
}

// SSE
app.get("/debate-stream", async (req, res) => {
  const topic = (req.query.topic || "").toString().trim();
  if (!topic) return res.status(400).send("topic is required");

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive"
  });

  const send = (type, payload) => {
    res.write(`event: ${type}\n`);
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  try {
    send("log", { level: "INFO", msg: `Start debate on "${topic}"` });

    const history = {
      summary: "（初期）",
      votes: { メルキオール: "保留", バルタザール: "保留", カスパー: "保留" }
    };

    const maxRounds = 10;
    const perRound = [];

    for (let r = 1; r <= maxRounds; r++) {
      const data = await runOneRound({ topic, history, round: r });

      if (!Array.isArray(data?.messages) || typeof data.round !== "number") {
        send("log", { level: "ERROR", msg: `Invalid schema at round ${r}` });
        break;
      }

      perRound.push(data);
      for (const m of data.messages) {
        send("message", { round: data.round, persona: m.persona, utterance: m.utterance, vote: m.interim_vote });
        if (["メルキオール", "バルタザール", "カスパー"].includes(m.persona)) {
          history.votes[m.persona] = m.interim_vote;
        }
      }
      history.summary = data.messages.map(m => `${m.persona}: ${m.utterance}`).join(" / ").slice(0, 500);
      send("log", { level: "DEBUG", msg: `round=${r} votes=${JSON.stringify(history.votes)}` });
    }

    const finalVotes = history.votes;
    const countApprove = Object.values(finalVotes).filter(v => v === "承認").length;
    const countReject = Object.values(finalVotes).filter(v => v === "否決").length;
    let majority = "同数（継続審議）";
    if (countApprove > countReject) majority = "可決";
    else if (countReject > countApprove) majority = "否決";

    send("final", { rounds: perRound.length, personas: finalVotes, result: majority });
    send("log", { level: "INFO", msg: `debate finished: result=${majority}` });
    res.end();
  } catch (err) {
    send("log", { level: "ERROR", msg: err?.message || String(err) });
    res.end();
  }
});

app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});
