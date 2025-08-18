/* renderer.js — MAGI UI controller (UIレイアウトは一切変更しない) */
document.addEventListener('DOMContentLoaded', () => {
  const MAGI_IDS = ['MELCHIOR-1', 'BALTHAZAR-2', 'CASPER-3'];
  const $ = (sel, root=document) => root.querySelector(sel);
  const byId = (id) => document.getElementById(id);

  // 起動直後、既定で点灯してよいもの（左の見出し等）を点灯
  document.querySelectorAll('.lamp.default-on').forEach(el => el.classList.add('is-lit'));

  // MAGI 要素
  const magi = Object.fromEntries(MAGI_IDS.map(id => [id, byId(id)]));

  // 右パネル要素
  const panel = {
    adjusting   : byId('result-adjusting'),
    deliberating: byId('result-deliberating'),
    approved    : byId('result-approved'),
    rejected    : byId('result-rejected')
  };

  // ---- 右パネルの表示切替（これが“点灯/消灯”） ----
  function setPanelState(state /* 'adjusting'|'deliberating'|'approved'|'rejected'|'off' */) {
    Object.values(panel).forEach(el => el && el.classList.remove('lamp--on'));
    if (state && panel[state]) panel[state].classList.add('lamp--on');
    // デバッグ用
    console.log('[panel]', state, Object.entries(panel).map(([k,v])=>[k, v? getComputedStyle(v).display : 'NA']));
  }

  // ---- MAGI 点滅（塗りだけ） ----
  function clearTalking() { MAGI_IDS.forEach(id => magi[id]?.classList.remove('talking')); }
  function setTalking(ids=[]) {
    const set = new Set(ids.map(s => s.toUpperCase()));
    MAGI_IDS.forEach(id => {
      const on = set.has(id) || [...set].some(s => s.includes(id.split('-')[0])); // MELCHIOR 等の略称にも耐性
      magi[id]?.classList.toggle('talking', on);
    });
  }

  // ---- 否決で赤（枠も赤） ----
  function clearMagiVotes(){ MAGI_IDS.forEach(id => magi[id]?.classList.remove('rejected')); }
  function markMagiVote(name, vote){
    if (!name) return;
    let id = null;
    if (/MELCHIOR/i.test(name)) id = 'MELCHIOR-1';
    else if (/BALTHAZAR|BALTHAZER/i.test(name)) id = 'BALTHAZAR-2';
    else if (/CASPER/i.test(name)) id = 'CASPER-3';
    if (id && vote === '否決') magi[id]?.classList.add('rejected');
  }

  // ---- ボタン ----
  const agendaInput = byId('agenda-input');
  const startBtn    = byId('start-button');

  function resetForNewRun(){
    clearMagiVotes();
    clearTalking();
    setPanelState('deliberating');  // 開始押下直後から審議中を点灯
  }

  startBtn?.addEventListener('click', async () => {
    const agenda = (agendaInput?.value || '').trim();
    if (!agenda) return;

    // 特殊コマンド
    if (agenda === '/maintenance') {
      clearMagiVotes(); clearTalking();
      setPanelState('adjusting');
      return;
    }
    if (agenda === '/debug') {
      Object.values(panel).forEach(el => el?.classList.add('lamp--on'));
      return;
    }

    // 通常
    resetForNewRun();
    try {
      const res = await fetch('/deliberate', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ agenda })
      });
      if (!res.ok && res.status !== 202) console.warn('HTTP', res.status);
    } catch(e){ console.error(e); }
  });

  // ---- WebSocket ----
  const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.addEventListener('open',  () => console.log('[WS] open'));
  ws.addEventListener('close', () => console.log('[WS] close'));
  ws.addEventListener('message', (ev) => {
    let msg; try { msg = JSON.parse(ev.data); } catch { return; }
    const { type, payload } = msg;

    switch(type){
      case 'clear': {
        // サーバが議題受信時に送る初期化
        resetForNewRun();
        break;
      }
      case 'status': {
        // { thinking: ["MELCHIOR-1",...]}
        const thinking = payload?.thinking || [];
        setTalking(thinking);
        if (thinking.length > 0) setPanelState('deliberating');
        break;
      }
      case 'discussion': {
        // 話者を点滅対象に（見やすさ用の短期フォーカス）
        if (payload?.name) setTalking([payload.name]);
        break;
      }
      case 'vote': {
        // 個別投票結果（否決のみ赤化）
        markMagiVote(payload?.name, payload?.vote);
        break;
      }
      case 'final_decision': {
        clearTalking();
        setPanelState(payload === '可決' ? 'approved' : 'rejected');
        break;
      }
      case 'log': {
        // ログUIありなら追記（省略可）
        const logBox = document.querySelector('.log-box');
        if (logBox) { const p=document.createElement('p'); p.textContent=String(payload||''); logBox.appendChild(p); logBox.scrollTop=logBox.scrollHeight; }
        break;
      }
    }
  });

  // ---- 起動時はすべて消灯（右パネルは点かないのが正）----
  setPanelState('off');
});
