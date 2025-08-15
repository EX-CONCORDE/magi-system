const startButton = document.getElementById('start-button');
const agendaInput = document.getElementById('agenda-input');
const discussionLog = document.getElementById('discussion-log');
const infoMode = document.getElementById('info-mode');
const finalResult = document.getElementById('final-result');
const statusBox = document.querySelector('.status-box');

const magiBoxes = {
    'MELCHIOR-1': document.getElementById('MELCHIOR-1'),
    'BALTHAZAR-2': document.getElementById('BALTHAZAR-2'),
    'CASPER-3': document.getElementById('CASPER-3'),
};

let isDeliberationActive = false;

// --- WebSocket接続 ---
const socket = new WebSocket('ws://localhost:3000');

socket.onopen = () => {
    console.log('WebSocket connection established');
};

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

socket.onerror = (error) => {
    console.error('WebSocket Error:', error);
    updateLog('サーバーとの接続に失敗しました。');
};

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

// ★★★ この関数を修正 ★★★
function updateOverallStatus() {
    if (isDeliberationActive) {
        // 審議がアクティブな場合
        startButton.disabled = true;
        infoMode.textContent = 'RUN';
        // ★ PROTECTEDボックスのクラス操作を削除
        // statusBox.classList.add('deliberating');

        // ★ 最終決議エリアに「審議中」と表示し、点滅用クラスを追加
        finalResult.textContent = '審議中';
        finalResult.className = 'font-mincho deliberating-verdict';

    } else {
        // 審議が終了または開始前の場合
        startButton.disabled = false;
        infoMode.textContent = 'STBY';
        // ★ PROTECTEDボックスのクラス操作を削除
        // statusBox.classList.remove('deliberating');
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

// ★★★ この関数を修正 ★★★
function updateFinalDecision(decision) {
    finalResult.textContent = decision;
    // ★ 審議中用のクラスを削除し、結果用のクラスを付け直す
    finalResult.className = 'font-mincho';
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
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ agenda }),
        });
    } catch (error) {
        console.error('Error starting deliberation:', error);
        updateLog('エラー: 審議開始に失敗しました。');
        isDeliberationActive = false;
        updateOverallStatus();
    }
});