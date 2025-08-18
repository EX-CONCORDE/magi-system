// renderer.js — UI不変。thinking とログ文で対象を特定し、0.25s ON/OFF の離散点滅。

document.addEventListener('DOMContentLoaded', () => {
  const WS_URL = (location.protocol === 'https:' ? 'wss://' : 'ws://') + (location.host || 'localhost:3000');
  let socket; try { socket = new WebSocket(WS_URL); } catch (e) { console.error(e); }

  const $  = (id) => document.getElementById(id);
  const on = (el, type, fn) => el && el.addEventListener(type, fn);

  // --- MAGI（綴りブレにも対応） ---
  const panel = {
    MELCHIOR: $('MELCHIOR-1'),
    BALTHAZAR: $('BALTHAZAR-2') || $('BALTAZAR-2') || $('BALTHAZER-2'),
    CASPER: $('CASPER-3'),
  };
  const ALL_IDS = ['MELCHIOR-1','BALTHAZAR-2','CASPER-3'];

  // 常時点灯すべき .lamp.default-on を可視化
  Array.from(document.querySelectorAll('.lamp.default-on')).forEach(el => el.classList.add('is-lit'));

  // --- 右パネル ----
  const headers = { left: $('header-left'), right: $('header-right') };
  const resultGrid = document.querySelector('.result-grid');
  const result = {
    adjusting:    $('result-adjusting'),
    deliberating: $('result-deliberating'),
    approved:     $('result-approved'),
    rejected:     $('result-rejected'),
  };
  // 4行を常に確保（位置固定）
  ['adjusting','deliberating','approved','rejected'].forEach(k => { const el = result[k]; if (el) el.style.display = 'flex'; });

  function showResult(which) {
    const keys = ['adjusting','deliberating','approved','rejected'];
    let anyOn = false;
    keys.forEach(k => {
      const el = result[k]; if (!el) return;
      const on = (which === 'all') ? true : (which === 'none' ? false : (k === which));
      el.style.visibility = on ? 'visible' : 'hidden';
      el.style.opacity    = on ? '1' : '0';
      anyOn = anyOn || on;
    });
    if (resultGrid?.classList.contains('lamp')) {
      resultGrid.classList.toggle('is-lit', anyOn);
    }
  }

  // 見出し
  const setHeadersBoth    = (t)=>{ if (headers.left) headers.left.textContent=t; if (headers.right) headers.right.textContent=t; };
  const setHeadersDefault = ()=>{ if (headers.left) headers.left.textContent='提訴'; if (headers.right) headers.right.textContent='決議'; };

  // --- 点滅制御 -------------------------------------------------------------
  const statusThinking = new Set(); // WSのthinking配列（在籍中は点滅維持）
  const pulseSet = new Set();       // ログからのパルス（TTL付き）
  const pulseTimers = new Map();    // id -> timeout

  const toId = (nameOrId) => {
    const s = String(nameOrId || '').toUpperCase();
    if (/MELCHIOR/.test(s))   return 'MELCHIOR-1';
    if (/CASPER/.test(s))     return 'CASPER-3';
    if (/BALTHAZA?R|BALTHAZER/.test(s)) return panel.BALTHAZAR?.id || 'BALTHAZAR-2';
    return null;
  };

  const ensureVisible = (el) => { if (!el) return; const a = el.closest('.lamp'); el.classList.add('is-lit'); if (a) a.classList.add('is-lit'); };
  const getEl = (id) => id==='MELCHIOR-1' ? panel.MELCHIOR : id==='CASPER-3' ? panel.CASPER : panel.BALTHAZAR;

  function updateTalking() {
    ALL_IDS.forEach(id => {
      const el = getEl(id); if (!el) return;
      const shouldBlink = statusThinking.has(id) || pulseSet.has(id);
      if (shouldBlink) { ensureVisible(el); el.classList.add('talking'); }
      else             { el.classList.remove('talking'); }
    });
  }

  function startPulse(id, ttlMs) {
    if (!id) return;
    pulseSet.add(id);
    if (pulseTimers.has(id)) clearTimeout(pulseTimers.get(id));
    pulseTimers.set(id, setTimeout(() => {
      pulseSet.delete(id);
      pulseTimers.delete(id);
      updateTalking();
    }, ttlMs));
    updateTalking();
  }

  function startPulseMany(ids, ttlMs) {
    ids.forEach(x => { const id = toId(x); if (id) startPulse(id, ttlMs); });
  }

  // ログ文から推定（日本語/英語どちらも）
  function inferFromText(txt) {
    if (!txt) return [];
    const t = String(txt).toUpperCase();

    // 全員が思考中
    if (/(各人格|ALL).*(思考中|THINKING)/.test(t)) return ALL_IDS;

    // 討論開始・初期意見陳述 → 全員パルス
    if (/第\d+次.*(討論|ディスカッション)|初期意見陳述/.test(t)) return ALL_IDS;

    // 個別の準備中/思考中/発言
    const who = t.match(/(MELCHIOR[-・]1|BALTHAZA?R[-・]2|BALTHAZER[-・]2|CASPER[-・]3)/);
    if (who && /(発言準備中|準備中|思考中|THINKING|PREPARING|発言|陳述)/.test(t)) return [toId(who[1])];

    return [];
  }
  // -------------------------------------------------------------------------

  // 否決の赤化
  const rejectedSet = new Set();
  function setRejected(name, on) {
    const id = toId(name); if (!id) return;
    const el = getEl(id); if (!el) return;
    ensureVisible(el);
    if (on){ el.classList.add('rejected-bg'); rejectedSet.add(id); }
    else   { el.classList.remove('rejected-bg'); rejectedSet.delete(id); }
  }
  const clearRejected = () => { [...rejectedSet].forEach(id => setRejected(id,false)); };

  // ログ出力
  const logBox = $('discussion-log');
  const log = (t)=>{ if (!logBox) return; const p=document.createElement('p'); p.textContent=t; logBox.prepend(p); };

  // 起動パルス（見える状態で短く点滅）
  function startupPulse(){ startPulseMany(ALL_IDS, 600); }

  // 新規審議開始
  function resetForNewRun(){
    setHeadersDefault();
    statusThinking.clear(); pulseSet.clear();
    pulseTimers.forEach(t => clearTimeout(t)); pulseTimers.clear();
    updateTalking();
    clearRejected();
    showResult('deliberating'); // 2段目
  }

  // 入力/ボタン
  const agendaInput = $('agenda-input');
  const startBtn    = $('start-button');
  on(startBtn, 'click', startDeliberation);
  on(agendaInput, 'keydown', e => { if (e.key==='Enter' && (e.ctrlKey||e.metaKey)){ startDeliberation(); e.preventDefault(); } });

  async function startDeliberation(){
    const text = (agendaInput?.value || '').trim();
    if (text === '/maintenance'){ setHeadersBoth('定期診断'); resetForNewRun(); showResult('adjusting'); return; }
    if (text === '/debug')      { setHeadersBoth('開発中');   resetForNewRun(); showResult('all');        return; }

    resetForNewRun();
    try{
      const res = await fetch('/deliberate', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ agenda: text }) });
      if (!res.ok && res.status !== 202) log(`ERROR HTTP ${res.status}`); else log('Deliberation started.');
    }catch(e){ log(`ERROR ${e.message}`); }
  }

  // WebSocket 受信
  if (socket) {
    on(socket, 'message', ev => {
      try{
        const { type, payload } = JSON.parse(ev.data);
        switch(type){
          case 'status': { // 例: {"type":"status","payload":{"thinking":["MELCHIOR-1","BALTHAZAR-2","CASPER-3"]}}
            statusThinking.clear();
            (Array.isArray(payload?.thinking) ? payload.thinking : []).forEach(n=>{
              const id = toId(n); if (id) statusThinking.add(id);
            });
            updateTalking(); // thinking にいる間は常時点滅
            break;
          }

          case 'clear':
            resetForNewRun();
            break;

          case 'discussion': { // { name, text }
            const txt = payload?.text || '';
            const ids = inferFromText(txt);
            if (ids.length) startPulseMany(ids, 1200);
            else if (payload?.name) startPulse(toId(payload.name), 1200);
            if (txt) log(`${payload.name || ''}: ${txt}`);
            break;
          }

          case 'vote': // { name, vote: '可決' | '否決' }
            if (payload?.name && payload?.vote) {
              setRejected(payload.name, payload.vote === '否決');
              log(`VOTE ${payload.name}: ${payload.vote}`);
            }
            break;

          case 'final_decision':
            statusThinking.clear(); pulseSet.clear();
            pulseTimers.forEach(t => clearTimeout(t)); pulseTimers.clear();
            updateTalking();
            if (payload === '可決')      showResult('approved');
            else if (payload === '否決') showResult('rejected');
            else                         showResult('none');
            break;

          case 'log': {
            if (payload) {
              const ids = inferFromText(String(payload));
              if (ids.length) startPulseMany(ids, 1200);
              log(String(payload));
            }
            break;
          }
        }
      }catch{
        log(String(ev.data));
      }
    });
  }

  // 初期化
  startupPulse();
});
