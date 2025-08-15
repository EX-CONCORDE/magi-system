const startButton = document.getElementById('start-button');
const agendaInput = document.getElementById('agenda-input');
const discussionLog = document.getElementById('discussion-log');
const infoMode = document.getElementById('info-mode');
const finalResult = document.getElementById('final-result');
const statusBox = document.querySelector('.status-box');

// ★★★ 操作対象を台形のMAGIボックスに戻す ★★★
const magiBoxes = {
    'MELCHIOR-1': document.getElementById('MELCHIOR-1'),
    'BALTHAZAR-2': document.getElementById('BALTHAZAR-2'),
    'CASPER-3': document.getElementById('CASPER-3'),
};

let isDeliberationActive = false;

// --- WebSocket接続 ---
const socket = new WebSocket('ws://localhost:3000');

socket.onopen = () => console.log('WebSocket connection established');

socket.onmessage = (event) => {
    const data = JSON.parse(event.data);
    
    switch (data.type) {
        case 'status':
            updateMagiBlinking(data.payload);
            break;
        case 'log':
            updateLog(data.payload);
            break;
        case 'clear':
            resetUI();
            break;
        case 'discussion':
            updateDiscussion(data.payload);
            break;
        case 'vote':
            updateVote(data.payload);
            break;
        case 'final_decision':
            isDeliberationActive = false;
            updateFinalDecision(data.payload);
            updateOverallStatus();
            break;
    }
};

socket.onerror = (error) => console.error('WebSocket Error:', error);

// --- UI更新関数 ---

// ★★★ 点滅ロジックを台形ボックスに戻す ★★★
function updateMagiBlinking(status) {
    Object.values(magiBoxes).forEach(box => box.classList.remove('thinking'));
    if (status.thinking && status.thinking.length > 0) {
        status.thinking.forEach(name => {
            if (magiBoxes[name]) {
                magiBoxes[name].classList.add('thinking');
            }
        });
    }
}

function updateOverallStatus() {
    if (isDeliberationActive) {
        startButton.disabled = true;
        infoMode.textContent = 'RUN';
        statusBox.classList.add('deliberating');
    } else {
        startButton.disabled = false;
        infoMode.textContent = 'STBY';
        statusBox.classList.remove('deliberating');
    }
}

function updateLog(message) {
    const p = document.createElement('p');
    p.textContent = message;
    discussionLog.prepend(p);
}

function updateDiscussion(opinion) {
    const p = document.createElement('p');
    p.innerHTML = `<strong>${opinion.name}:</strong> ${opinion.text}`;
    discussionLog.prepend(p);
}

// ★★★ 投票結果の表示ロジックを台形ボックス用に戻す ★★★
function updateVote(vote) {
    const box = magiBoxes[vote.name];
    const voteEl = box.querySelector('.magi-vote');
    voteEl.textContent = vote.vote;
    if (vote.vote === '可決') {
        voteEl.classList.add('approved');
        box.classList.remove('rejected-bg');
    } else {
        voteEl.classList.add('rejected');
        box.classList.add('rejected-bg');
    }
}

function updateFinalDecision(decision) {
    finalResult.textContent = decision;
    if (decision === '可決') {
        finalResult.classList.add('approved');
    } else {
        finalResult.classList.add('rejected');
    }
}

function resetUI() {
    discussionLog.innerHTML = '';
    finalResult.textContent = '---';
    finalResult.className = 'font-mincho';
    
    Object.values(magiBoxes).forEach(box => {
        box.classList.remove('rejected-bg');
        const voteEl = box.querySelector('.magi-vote');
        voteEl.textContent = '';
        voteEl.className = 'magi-vote font-mincho';
    });
}

// --- スタートボタンの処理 ---
startButton.addEventListener('click', async () => {
    const agenda = agendaInput.value.trim();
    if (!agenda) {
        alert('審議する議題を入力してください。');
        return;
    }
    isDeliberationActive = true;
    updateOverallStatus();
    try {
        await fetch('http://localhost:3000/deliberate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ agenda }),
        });
    } catch (error) {
        console.error('Error starting deliberation:', error);
        isDeliberationActive = false;
        updateOverallStatus();
    }
});