const startButton = document.getElementById('start-button');
const agendaInput = document.getElementById('agenda-input');
const discussionLog = document.getElementById('discussion-log');
const infoMode = document.getElementById('info-mode');
const finalResult = document.getElementById('final-result');
const statusBox = document.querySelector('.status-box');

const magiVoteOverlays = {
    'MELCHIOR-1': document.getElementById('MELCHIOR-1'),
    'BALTHAZAR-2': document.getElementById('BALTHAZAR-2'),
    'CASPER-3': document.getElementById('CASPER-3'),
};

// ★★★ 点滅オーバーレイ要素を取得 ★★★
const magiBlinkOverlays = {
    'MELCHIOR-1': document.getElementById('melchior-blink'),
    'BALTHAZAR-2': document.getElementById('balthazar-blink'),
    'CASPER-3': document.getElementById('casper-blink'),
};

let isDeliberationActive = false;

// --- WebSocket接続 ---
const socket = new WebSocket('ws://localhost:3000');

socket.onopen = () => console.log('WebSocket connection established');

socket.onmessage = (event) => {
    const data = JSON.parse(event.data);
    
    switch (data.type) {
        case 'status':
            // ★ 点滅状態を更新する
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

// ★★★ 点滅処理のロジックを追加・修正 ★★★
function updateMagiBlinking(status) {
    // 最初にすべての点滅を解除
    Object.values(magiBlinkOverlays).forEach(overlay => overlay.classList.remove('thinking'));

    if (status.thinking && status.thinking.length > 0) {
        // 思考中のMAGIのオーバーレイだけを点滅させる
        status.thinking.forEach(name => {
            if (magiBlinkOverlays[name]) {
                magiBlinkOverlays[name].classList.add('thinking');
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

function updateVote(vote) {
    const voteOverlay = magiVoteOverlays[vote.name];
    if (voteOverlay) {
        voteOverlay.textContent = vote.vote;
        voteOverlay.classList.remove('approved', 'rejected');
        if (vote.vote === '可決') {
            voteOverlay.classList.add('approved');
        } else {
            voteOverlay.classList.add('rejected');
        }
    }
}

function updateFinalDecision(decision) {
    finalResult.textContent = decision;
    finalResult.classList.remove('approved', 'rejected');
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
    
    Object.values(magiVoteOverlays).forEach(overlay => {
        overlay.textContent = '';
        overlay.classList.remove('approved', 'rejected');
    });

    // ★ リセット時に点滅もクリアする
    updateMagiBlinking({ thinking: [] });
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