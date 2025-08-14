const startButton = document.getElementById('start-button');
const agendaInput = document.getElementById('agenda-input');
const discussionLog = document.getElementById('discussion-log');
const infoMode = document.getElementById('info-mode');
const finalResult = document.getElementById('final-result');

const magiBoxes = {
    'MELCHIOR-1': document.getElementById('MELCHIOR-1'),
    'BALTHAZAR-2': document.getElementById('BALTHAZAR-2'),
    'CASPER-3': document.getElementById('CASPER-3'),
};

// --- WebSocket接続 ---
const socket = new WebSocket('ws://localhost:3000');

socket.onopen = () => {
    console.log('WebSocket connection established');
};

socket.onmessage = (event) => {
    const data = JSON.parse(event.data);
    
    switch (data.type) {
        case 'status':
            updateStatus(data.payload);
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
            updateFinalDecision(data.payload);
            break;
    }
};

socket.onerror = (error) => {
    console.error('WebSocket Error:', error);
    updateLog('サーバーとの接続に失敗しました。');
};

// --- UI更新関数 ---
function updateStatus(status) {
    const allBoxes = Object.values(magiBoxes);
    if (status === 'thinking') {
        allBoxes.forEach(box => box.classList.add('thinking'));
        startButton.disabled = true;
        infoMode.textContent = 'RUN';
    } else {
        allBoxes.forEach(box => box.classList.remove('thinking'));
        startButton.disabled = false;
        infoMode.textContent = 'STBY';
    }
}

function updateLog(message) {
    discussionLog.innerHTML = `<p>${message}</p>` + discussionLog.innerHTML;
}

function updateDiscussion(opinion) {
    const logMessage = `<strong>${opinion.name}:</strong> ${opinion.text}`;
    discussionLog.innerHTML = `<p>${logMessage}</p>` + discussionLog.innerHTML;

    // 発言中のMAGIを点滅させる
    Object.values(magiBoxes).forEach(box => box.classList.remove('thinking'));
    magiBoxes[`${opinion.name}`].classList.add('thinking');

    // 一定時間後に点滅を停止 (すべての発言が終わってからの方が適切かもしれません)
    // setTimeout(() => {
    //     Object.values(magiBoxes).forEach(box => box.classList.remove('thinking'));
    // }, 1000);
}

function updateVote(vote) {
    const box = magiBoxes[vote.name];
    const voteEl = box.querySelector('.magi-vote');
    voteEl.textContent = vote.vote;
    if (vote.vote === '可決') {
        voteEl.classList.add('approved');
    } else {
        voteEl.classList.add('rejected');
        box.classList.add('rejected-bg'); // 背景色を赤に変更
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
    finalResult.className = '';
    
    Object.values(magiBoxes).forEach(box => {
        box.className = 'magi-box ' + box.id.toLowerCase().split('-')[0]; // 元のクラスに戻す
        const voteEl = box.querySelector('.magi-vote');
        voteEl.textContent = '';
        voteEl.className = 'magi-vote';
    });
}

// --- スタートボタンの処理 ---
startButton.addEventListener('click', async () => {
    const agenda = agendaInput.value.trim();
    if (!agenda) {
        alert('審議する議題を入力してください。');
        return;
    }

    try {
        await fetch('http://localhost:3000/deliberate', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ agenda }),
        });
    } catch (error) {
        console.error('Error starting deliberation:', error);
        updateLog('エラー: 審議開始に失敗しました。');
    }
});