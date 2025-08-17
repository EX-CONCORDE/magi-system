// --- DOM要素の取得 ---
const startButton = document.getElementById('start-button');
const agendaInput = document.getElementById('agenda-input');
const discussionLog = document.getElementById('discussion-log');
const infoMode = document.getElementById('info-mode');

// 4つの決議ボックスを個別に取得
const resultItems = {
    adjusting: document.getElementById('result-adjusting'),
    deliberating: document.getElementById('result-deliberating'),
    approved: document.getElementById('result-approved'),
    rejected: document.getElementById('result-rejected'),
};

const magiBoxes = {
    'MELCHIOR-1': document.getElementById('MELCHIOR-1'),
    'BALTHAZAR-2': document.getElementById('BALTHAZAR-2'),
    'CASPER-3': document.getElementById('CASPER-3'),
};

// --- WebSocket接続 ---
const socket = new WebSocket('ws://localhost:3000');
socket.onopen = () => console.log('WebSocket connection established');
socket.onmessage = (event) => {
    const data = JSON.parse(event.data);
    switch (data.type) {
        case 'status': updateMagiBlinking(data.payload); break;
        case 'log': updateLog(data.payload); break;
        case 'clear': resetLogAndVotes(); break;
        case 'discussion': updateDiscussion(data.payload); break;
        case 'vote': updateVote(data.payload); break;
        case 'final_decision':
            setResultDisplay(data.payload === '可決' ? 'approved' : 'rejected');
            startButton.disabled = false;
            infoMode.textContent = 'STBY';
            break;
    }
};
socket.onerror = (error) => console.error('WebSocket Error:', error);


// --- 起動アニメーション ---
document.addEventListener('DOMContentLoaded', () => {
    const lamps = document.querySelectorAll('.lamp');
    const defaultOnLamps = document.querySelectorAll('.default-on');
    setTimeout(() => { lamps.forEach(lamp => lamp.classList.add('is-lit')); }, 500);
    setTimeout(() => { lamps.forEach(lamp => lamp.classList.remove('is-lit')); }, 1500);
    setTimeout(() => { defaultOnLamps.forEach(lamp => lamp.classList.add('is-lit')); }, 2500);
});


// --- UI更新関数 ---

// ★★★ 結果表示を完全に制御する新しい関数 ★★★
function setResultDisplay(state) {
    // 1. まず、すべての結果ボックスを非表示にする
    Object.values(resultItems).forEach(item => item.style.display = 'none');
    
    // 2. 指定された状態のボックスだけを表示する
    const targetItem = resultItems[state];
    if (targetItem) {
        targetItem.style.display = 'flex';
    }
}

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

function resetLogAndVotes() {
    discussionLog.innerHTML = '';
    Object.values(magiBoxes).forEach(box => {
        box.classList.remove('rejected-bg');
    });
}

// --- イベントリスナー ---
startButton.addEventListener('click', async () => {
    const agenda = agendaInput.value.trim();
    if (!agenda) {
        alert('審議する議題を入力してください。');
        return;
    }
    
    // UIを審議開始状態に設定
    startButton.disabled = true;
    infoMode.textContent = 'RUN';
    setResultDisplay('deliberating');

    try {
        await fetch('http://localhost:3000/deliberate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ agenda }),
        });
    } catch (error) {
        console.error('Error starting deliberation:', error);
        startButton.disabled = false;
        infoMode.textContent = 'STBY';
        setResultDisplay('hidden');
    }
});

// コマンド監視用のリスナー
agendaInput.addEventListener('input', (e) => {
    const command = e.target.value.trim();
    const headerLeft = document.getElementById('header-left');
    const headerRight = document.getElementById('header-right');

    startButton.disabled = false;
    headerLeft.textContent = '提訴';
    headerRight.textContent = '決議';

    if (command === '/maintenance') {
        headerLeft.textContent = '定期検診';
        headerRight.textContent = '定期検診';
        setResultDisplay('adjusting');
        startButton.disabled = true;
    } else if (command === '/debug') {
        headerLeft.textContent = '開発診断';
        headerRight.textContent = '開発診断';
        setResultDisplay('debug');
        startButton.disabled = true;
    } else if (command === '/exit') {
        setResultDisplay('hidden');
    }
});