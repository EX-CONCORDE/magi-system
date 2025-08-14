const express = require('express');
const http = require('http');
const path = require('path');
const { WebSocketServer } = require('ws');
const { spawn } = require('child_process');
const electron = require('electron'); // Electronのパスを取得するために必要
require('dotenv').config();
const { GoogleGenerativeAI } = require('@google/generative-ai');

// --- Gemini API Initialization ---
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });

const PORT = 3000;

// --- Express Server Setup ---
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname)));
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});
app.post('/deliberate', async (req, res) => {
    const { agenda } = req.body;
    if (!agenda) return res.status(400).send({ error: 'Agenda is required' });
    res.status(202).send({ message: 'Deliberation started' });
    runMagiDeliberation(agenda);
});

const server = http.createServer(app);

// --- WebSocket Server Setup ---
const wss = new WebSocketServer({ server });
let activeSocket = null;
wss.on('connection', (ws) => {
    console.log('Client connected to WebSocket');
    activeSocket = ws;
    ws.on('close', () => { activeSocket = null; });
});

function broadcast(data) {
    if (activeSocket && activeSocket.readyState === activeSocket.OPEN) {
        activeSocket.send(JSON.stringify(data));
    }
}

// --- MAGI Deliberation Logic ---
const personalities = {
    'MELCHIOR-1': '科学者として、論理的、客観的、データに基づき、効率と合理性を最優先する視点から意見を述べてください。',
    'BALTHAZAR-2': '母親として、倫理、道徳、そして人間の命の尊厳を最優先し、慈悲深く保護的な視点から意見を述べてください。',
    'CASPER-3': '一人の女性として、直感、感情、そして人間関係の機微を重視し、現実的かつ感情に基づいた視点から意見を述べてください。',
};

async function runMagiDeliberation(agenda) {
    let conversationHistory = `議題: ${agenda}\n\n`;
    const totalRounds = 4;
    broadcast({ type: 'status', payload: 'thinking' });
    broadcast({ type: 'log', payload: `議題受信: ${agenda}` });
    broadcast({ type: 'clear' });

    // Initial Opinions
    broadcast({ type: 'log', payload: `思考を開始... 初期意見を聴取中` });
    const initialOpinions = await Promise.all(Object.keys(personalities).map(name =>
        getMagiResponse(name, personalities[name], agenda, "あなたの立場から最初の意見を簡潔に述べてください。")
    ));
    initialOpinions.forEach(opinion => {
        conversationHistory += `${opinion.name}: ${opinion.text}\n`;
        broadcast({ type: 'discussion', payload: opinion });
    });
    await delay(1000);

    // Discussion Rounds
    for (let i = 0; i < totalRounds - 1; i++) {
        broadcast({ type: 'log', payload: `第${i + 2}次討論...` });
        const discussionResponses = await Promise.all(Object.keys(personalities).map(name =>
            getMagiResponse(name, personalities[name], agenda, `これまでの議論を踏まえ、あなたの次の発言を簡潔に生成してください。`, conversationHistory)
        ));
        discussionResponses.forEach(res => {
            conversationHistory += `${res.name}: ${res.text}\n`;
            broadcast({ type: 'discussion', payload: res });
        });
        await delay(1000);
    }

    // Final Voting
    broadcast({ type: 'log', payload: '最終投票シーケンスに移行...' });
    const finalVotes = await Promise.all(Object.keys(personalities).map(name =>
        getMagiFinalVote(name, personalities[name], agenda, conversationHistory)
    ));
    finalVotes.forEach(vote => broadcast({ type: 'vote', payload: vote }));
    await delay(1000);

    // Majority Rule
    const approvedCount = finalVotes.filter(v => v.vote === '可決').length;
    const finalDecision = approvedCount > 1 ? '可決' : '否決';
    broadcast({ type: 'log', payload: `最終結論: ${finalDecision}` });
    broadcast({ type: 'final_decision', payload: finalDecision });
    broadcast({ type: 'status', payload: 'finished' });
}

// --- Gemini API Helper Functions ---
async function getMagiResponse(name, personality, agenda, instruction, history = "") {
    const prompt = `あなたはマギシステムの一員、${name}です。役割は「${personality}」。以下の議題について、他の人格との議論が行われています。\n${history}\n${instruction}`;
    try {
        const result = await model.generateContent(prompt);
        return { name, text: (await result.response).text().trim() };
    } catch (error) {
        // ★エラーメッセージを修正
        return { name, text: "異常発生: 思考回路に問題が発生しました。" };
    }
}
async function getMagiFinalVote(name, personality, agenda, history) {
    const prompt = `あなたはマギシステムの一員、${name}です。役割は「${personality}」。以下の議題に関する最終討論が終了しました。これまでの議論をすべて考慮し、最終的な結論を「可決」または「否決」のどちらか一言で下してください。理由やその他の言葉は一切含めず、「可決」か「否決」の二文字のみを回答してください。\n議題: ${agenda}\n議論の履歴:\n${history}\nあなたの最終判断 (可決/否決):`;
    try {
        const result = await model.generateContent(prompt);
        let vote = (await result.response).text().trim().replace(/[."]/g, '');
        return { name, vote: (vote === '可決' || vote === '否決' ? vote : '否決') };
    } catch (error) {
        // ★エラーメッセージを修正
        return { name, vote: "異常発生" };
    }
}
function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }


// --- Server and Application Startup ---
server.listen(PORT, () => {
    console.log(`Server is listening on http://localhost:${PORT}`);
    console.log('Starting Electron app...');
    // サーバーが起動したら、Electronプロセスを子プロセスとして起動
    const electronProcess = spawn(electron, ['.'], { stdio: 'inherit' });

    electronProcess.on('close', (code) => {
        console.log(`Electron process exited with code ${code}`);
        process.exit(); // Electronが閉じたらサーバーも終了する
    });
});