const startButton = document.getElementById('start-button');
const agendaInput = document.getElementById('agenda-input');
const discussionLog = document.getElementById('discussion-log');
const infoMode = document.getElementById('info-mode');
const resultBox = document.querySelector('.result-box');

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
            // サーバーからのclear命令ではログとMAGIの色のみリセット
            resetLogAndVotes();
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
        // 結果ボックスを表示し、「審議中」状態にする
        resultBox.className = 'result-box deliberating';
    } else {
        startButton.disabled = false;
        infoMode.textContent = 'STBY';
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

function updateVote(vote) {
    const box = magiBoxes[vote.name];
    if (vote.vote === '可決') {
        box.classList.remove('rejected-bg');
    } else {
        box.classList.add('rejected-bg');
    }
}

function updateFinalDecision(decision) {
    resultBox.classList.remove('hidden');
    if (decision === '可決') {
        resultBox.className = 'result-box approved';
    } else {
        resultBox.className = 'result-box rejected';
    }
}

// ログと投票結果のみをリセットする関数
function resetLogAndVotes() {
    discussionLog.innerHTML = '';
    Object.values(magiBoxes).forEach(box => {
        box.classList.remove('rejected-bg');
    });
}

// --- スタートボタンの処理 ---
startButton.addEventListener('click', async () => {
    const agenda = agendaInput.value.trim();
    if (!agenda) {
        alert('審議する議題を入力してください。');
        return;
    }

    // ★ 開始時にまずUIをリセット（結果ボックスを隠す）
    resultBox.classList.add('hidden');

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