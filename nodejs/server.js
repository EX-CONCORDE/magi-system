const express = require('express');
const http = require('http');
const path = require('path');
const { WebSocketServer } = require('ws');
const { spawn } = require('child_process');
const electron = require('electron');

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

// ★★★ この一行が不足していました ★★★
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
    'MELCHIOR-1': '科学者として、提示された議題をデータと論理のみに基づき、効率性と実現可能性を最優先して評価してください。感情的、倫理的な側面は分析から意図的に排除し、客観的な事実のみで結論を出してください。',
    'BALTHAZAR-2': '母親として、提示された議題が人間、特に弱者に与える影響を最優先に考慮してください。倫理、道徳、そして命の尊厳が、いかなる効率性や論理よりも重要です。少しでも懸念があれば、潜在的なリスクや苦痛を回避することを第一に、ためらわずに「否決」してください。',
    'CASPER-3': '一人の人間として、また現実主義者として、提示された議題の現実的な落とし所や、社会全体に与える調和・不和を直感的に評価してください。論理や倫理だけでなく、人々の感情や「空気感」を読み取り、最終的に最も波風が立たない、あるいは現実的に受け入れられるであろう結論を出してください。時には、他の二者の意見とは全く異なる、大胆な第三の視点を持つこともあります。',
};

let conversationHistory = '';
let lastUtterances = {};

async function runMagiDeliberation(agenda) {
    const startTime = Date.now();
    const timeLimit = 150 * 1000; 

    conversationHistory = `議題: 「${agenda}」\n\n`;
    lastUtterances = {};
    broadcast({ type: 'log', payload: `議題受信: ${agenda}` });
    broadcast({ type: 'clear' });

    // ステップ1: 全員の初期意見陳述
    broadcast({ type: 'log', payload: `第1次討論: 初期意見陳述` });
    await runGroupDiscussion(agenda, `あなたの立場から最初の意見を簡潔に述べてください。`);

    // ステップ2: 動的ディベート・ループ
    const discussionRounds = 4;
    let pairings = [['MELCHIOR-1', 'BALTHAZAR-2'], ['MELCHIOR-1', 'CASPER-3'], ['BALTHAZAR-2', 'CASPER-3']];
    pairings.sort(() => 0.5 - Math.random());

    for (let i = 0; i < discussionRounds; i++) {
        if (Date.now() - startTime > timeLimit) {
            broadcast({ type: 'log', payload: `時間制限のため最終投票に移行します...` });
            break;
        }
        const roundType = Math.random();
        if (roundType < 0.6 && pairings.length > 0) {
            const [speaker1, speaker2] = pairings.shift();
            broadcast({ type: 'log', payload: `第${i + 2}次討論: ${speaker1} と ${speaker2} の対論` });
            const targetUtterance = lastUtterances[speaker2] || '先の意見';
            await runDirectedComment(speaker1, speaker2, agenda, `相手(${speaker2})の意見「${targetUtterance}」に対し、あなたの立場から応答してください。`);
        } else if (roundType < 0.8) {
            const allMagi = Object.keys(personalities);
            const intervener = allMagi[Math.floor(Math.random() * allMagi.length)];
            broadcast({ type: 'log', payload: `第${i + 2}次討論: ${intervener} による見解` });
            await runIntervention(intervener, agenda, `これまでの議論全体を俯瞰し、あなたの視点から重要な論点を指摘、または意見を述べてください。`);
        } else {
            broadcast({ type: 'log', payload: `第${i + 2}次討論: 全員による意見交換` });
            await runGroupDiscussion(agenda, `ここまでの議論を踏まえ、現時点でのあなたの意見を改めて簡潔に述べてください。`);
        }
    }

    // ステップ3: 最終投票
    broadcast({ type: 'log', payload: '最終投票シーケンスに移行...' });
    const finalVotes = await Promise.all(Object.keys(personalities).map(name =>
        getMagiFinalVote(name, personalities[name], agenda, conversationHistory)
    ));
    finalVotes.forEach(vote => broadcast({ type: 'vote', payload: vote }));
    await delay(1000);

    // 最終結論
    const approvedCount = finalVotes.filter(v => v.vote === '可決').length;
    const finalDecision = approvedCount > 1 ? '可決' : '否決';
    broadcast({ type: 'log', payload: `最終結論: ${finalDecision}` });
    broadcast({ type: 'final_decision', payload: finalDecision });
}

async function runGroupDiscussion(agenda, instruction) {
    broadcast({ type: 'status', payload: { thinking: ['MELCHIOR-1', 'BALTHAZAR-2', 'CASPER-3'] } });
    const responses = await Promise.all(Object.keys(personalities).map(name =>
        getMagiResponse(name, personalities[name], agenda, instruction, conversationHistory)
    ));
    responses.forEach(res => {
        if(res.text) {
            conversationHistory += `${res.name}: ${res.text}\n`;
            lastUtterances[res.name] = res.text;
            broadcast({ type: 'discussion', payload: res });
        }
    });
    broadcast({ type: 'status', payload: { thinking: [] } });
    await delay(1500);
}

async function runDirectedComment(speaker, target, agenda, instruction) {
    broadcast({ type: 'status', payload: { thinking: [speaker, target] } });
    const response = await getMagiResponse(speaker, personalities[speaker], agenda, instruction, conversationHistory);
    if(response.text) {
        conversationHistory += `${response.name}: ${response.text}\n`;
        lastUtterances[response.name] = response.text;
        broadcast({ type: 'discussion', payload: response });
    }
    broadcast({ type: 'status', payload: { thinking: [] } });
    await delay(1500);
}

async function runIntervention(speaker, agenda, instruction) {
    broadcast({ type: 'status', payload: { thinking: [speaker] } });
    const response = await getMagiResponse(speaker, personalities[speaker], agenda, instruction, conversationHistory);
    if(response.text) {
        conversationHistory += `${response.name}: ${response.text}\n`;
        lastUtterances[response.name] = response.text;
        broadcast({ type: 'discussion', payload: response });
    }
    broadcast({ type: 'status', payload: { thinking: [] } });
    await delay(1500);
}

async function getMagiResponse(name, personality, agenda, instruction, history = "") {
    const systemPrompt = `あなたはマギシステムの一員、${name}です。役割は「${personality}」。`;
    const userPrompt = `現在の議題は「${agenda}」です。この議題に関する以下の議論の文脈を踏まえ、指示に従ってください。\n\n議論の履歴:\n${history}\n\n指示:\n${instruction}`;
    try {
        const response = await fetch("http://localhost:1234/v1/chat/completions", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                model: "local-model",
                messages: [ { role: "system", content: systemPrompt }, { role: "user", content: userPrompt } ],
                temperature: 0.7,
            }),
        });
        if (!response.ok) throw new Error(`LMStudio API request failed with status ${response.status}`);
        const data = await response.json();
        const text = data.choices[0].message.content.trim();
        return { name, text };
    } catch (error) {
        console.error(`Error with ${name} calling LMStudio:`, error);
        return { name, text: "異常発生: ローカルAIモデルとの通信に失敗しました。LMStudioでサーバーが起動しているか確認してください。" };
    }
}
async function getMagiFinalVote(name, personality, agenda, history) {
    const systemPrompt = `あなたはマギシステムの一員、${name}です。役割は「${personality}」。`;
    const userPrompt = `以下の議題に関する最終討論が終了しました。これまでの議論をすべて考慮し、最終的な結論を「可決」または「否決」のどちらか一言で下してください。理由やその他の言葉は一切含めず、「可決」か「否決」の二文字のみを回答してください。\n議題: 「${agenda}」\n議論の履歴:\n${history}\nあなたの最終判断 (可決/否決):`;
    try {
        const response = await fetch("http://localhost:1234/v1/chat/completions", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                model: "local-model",
                messages: [ { role: "system", content: systemPrompt }, { role: "user", content: userPrompt } ],
                temperature: 0.1,
            }),
        });
        if (!response.ok) throw new Error(`LMStudio API request failed with status ${response.status}`);
        const data = await response.json();
        let vote = data.choices[0].message.content.trim().replace(/[."]/g, '');
        if (vote.includes('可決')) vote = '可決';
        else if (vote.includes('否決')) vote = '否決';
        else vote = '否決';
        return { name, vote };
    } catch (error) {
        console.error(`Error with ${name} on final vote calling LMStudio:`, error);
        return { name, vote: "異常発生" };
    }
}
function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

// --- Server and Application Startup ---
server.listen(PORT, () => {
    console.log(`Server is listening on http://localhost:${PORT}`);
    console.log('Starting Electron app...');
    const electronProcess = spawn(electron, ['.'], { stdio: 'inherit' });
    electronProcess.on('close', (code) => {
        console.log(`Electron process exited with code ${code}`);
        process.exit();
    });
});