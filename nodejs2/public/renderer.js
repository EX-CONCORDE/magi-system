// 軽量・安全: バッチ描画 / textContent / requestAnimationFrame

const agendaInput = document.getElementById('agenda-input');
const startBtn = document.getElementById('start-button');
const statusInd = document.getElementById('status-indicator');

const logEl = document.getElementById('discussion-log');
const finalEl = document.getElementById('final-decision');

const m1 = document.getElementById('m1');
const m2 = document.getElementById('m2');
const m3 = document.getElementById('m3');
const m1t = document.getElementById('m1-text');
const m2t = document.getElementById('m2-text');
const m3t = document.getElementById('m3-text');

const v1 = document.getElementById('v1');
const v2 = document.getElementById('v2');
const v3 = document.getElementById('v3');

const personaMap = {
  'MELCHIOR-1': { box: m1, body: m1t, vote: v1 },
  'BALTHAZAR-2': { box: m2, body: m2t, vote: v2 },
  'CASPER-3': { box: m3, body: m3t, vote: v3 }
};

// WebSocket
const ws = new WebSocket(`ws://${location.host}`);
ws.addEventListener('open', () => { statusInd.textContent = '接続 OK'; });
ws.addEventListener('close', () => { statusInd.textContent = '切断'; });

// ログのバッチ描画
let logQueue = [];
let rafId = null;
function flushLogs() {
  rafId = null;
  if (!logQueue.length) return;
  const frag = document.createDocumentFragment();
  for (const line of logQueue) {
    const div = document.createElement('div');
    div.textContent = line;
    frag.appendChild(div);
  }
  logEl.appendChild(frag);
  logEl.scrollTop = logEl.scrollHeight;
  logQueue.length = 0;
}
function enqueueLog(line){
  logQueue.push(line);
  if (!rafId) rafId = requestAnimationFrame(flushLogs);
}

function resetUI(){
  logEl.textContent = '';
  finalEl.textContent = '—';
  for (const k of Object.keys(personaMap)) {
    personaMap[k].body.textContent = '待機中…';
    personaMap[k].vote.textContent = '—';
    personaMap[k].vote.className = '';
    personaMap[k].box.classList.remove('thinking');
  }
}

ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  switch (msg.type) {
    case 'clear':
      resetUI();
      break;
    case 'log':
      if (msg.payload) enqueueLog(msg.payload);
      break;
    case 'discussion': {
      const { name, text } = msg;
      const slot = personaMap[name];
      if (slot) {
        slot.body.textContent = text || '';
      }
      enqueueLog(`${name}: ${text || ''}`);
      break;
    }
    case 'vote': {
      const { name, vote } = msg;
      const slot = personaMap[name];
      if (slot) {
        slot.vote.textContent = vote || '—';
        slot.vote.className = vote === '可決' ? 'ok' : (vote === '否決' ? 'ng' : '');
      }
      break;
    }
    case 'final_decision': {
      const dec = msg.decision || (typeof msg === 'string' ? msg : '—');
      finalEl.textContent = dec;
      enqueueLog(`【最終決定】${dec}`);
      break;
    }
    case 'status': {
      const thinking = new Set(msg.thinking || []);
      for (const k of Object.keys(personaMap)) {
        personaMap[k].box.classList.toggle('thinking', thinking.has(k));
      }
      statusInd.textContent = thinking.size ? '思考中…' : '';
      break;
    }
  }
});

// 開始
startBtn.addEventListener('click', async () => {
  const agenda = (agendaInput.value || '').trim();
  if (!agenda) { alert('議題を入力してください'); return; }
  startBtn.disabled = true;
  try {
    const res = await fetch('/deliberate', {
      method: 'POST',
      headers: {'content-type':'application/json'},
      body: JSON.stringify({ agenda })
    });
    if (!res.ok) {
      const j = await res.json().catch(()=>({}));
      alert('開始失敗: ' + (j.error || res.statusText));
    } else {
      enqueueLog('審議を開始しました。');
    }
  } catch (e) {
    alert('通信エラー: ' + e.message);
  } finally {
    startBtn.disabled = false;
  }
});
