// renderer.js — UIは不変。clear時の審議中維持・点滅の可視化・4灯の実体ID制御を修正
document.addEventListener('DOMContentLoaded', () => {
  // --- WebSocket ---
  const WS_URL = (location.protocol === 'https:' ? 'wss://' : 'ws://') + (location.host || 'localhost:3000');
  let socket; try { socket = new WebSocket(WS_URL); } catch (e) { console.error(e); }
  // message でデータを受け取ります。:contentReference[oaicite:7]{index=7}

  const $ = (id) => document.getElementById(id);

  // --- MAGI（BALTHAZARはH抜けにフォールバック）
  const panel = {
    MELCHIOR: $('MELCHIOR-1'),
    BALTHAZAR: $('BALTHAZAR-2') || $('BALTAZAR-2'),
    CASPER:   $('CASPER-3'),
  };

  // --- 右パネル（実体）
  const headers = { left: $('header-left'), right: $('header-right') };
  const resultGrid = document.querySelector('.result-grid'); // これ自体が .lamp
  const result = {
    adjusting:    $('result-adjusting'),
    deliberating: $('result-deliberating'),
    approved:     $('result-approved'),
    rejected:     $('result-rejected'),
  };

  // --- ログ
  const logBox = $('discussion-log');
  const log = (t)=>{ if(!logBox) return; const p=document.createElement('p'); p.textContent=t; logBox.prepend(p); };

  // --- .lamp 制御（CSS: .lamp{opacity:0}, .lamp.is-lit{opacity:1}）:contentReference[oaicite:8]{index=8}
  const lampsAll     = Array.from(document.querySelectorAll('.lamp'));
  const lampsDefault = Array.from(document.querySelectorAll('.lamp.default-on'));
  const lightAll     = (on)=> lampsAll.forEach(el=> el.classList.toggle('is-lit', !!on));       // :contentReference[oaicite:9]{index=9}
  const lightDefaults= ()=> lampsDefault.forEach(el=> el.classList.add('is-lit'));

  // --- 4灯の表示（＋親グリッドの点灯が重要）
  function showResult(which) {
    const keys = ['adjusting','deliberating','approved','rejected'];
    let anyOn = false;
    keys.forEach(k=>{
      const el = result[k]; if(!el) return;
      if (which === 'all')        { el.style.display = 'flex'; anyOn = true; return; }
      if (which === 'none')       { el.style.display = 'none'; return; }
      const on = (k === which);   el.style.display = on ? 'flex' : 'none'; if (on) anyOn = true;
    });
    if (resultGrid) resultGrid.classList.toggle('is-lit', anyOn); // 親も点灯
  }

  // --- ヘッダ
  const setHeadersBoth    = (t)=>{ if(headers.left) headers.left.textContent=t; if(headers.right) headers.right.textContent=t; };
  const setHeadersDefault = ()=>{ if(headers.left) headers.left.textContent='提訴'; if(headers.right) headers.right.textContent='決議'; };

  // --- 発話中点滅（可視化のため .is-lit も付与）
  const clearTalking = ()=> Object.values(panel).forEach(el=> el && el.classList.remove('talking'));
  const setTalking = (ids=[])=>{
    clearTalking();
    ids.forEach(id=>{
      if (/MELCHIOR-1/i.test(id) && panel.MELCHIOR){ panel.MELCHIOR.classList.add('is-lit','talking'); }
      if (/(BALTHAZAR-2|BALTAZAR-2)/i.test(id) && panel.BALTHAZAR){ panel.BALTHAZAR.classList.add('is-lit','talking'); }
      if (/CASPER-3/i.test(id) && panel.CASPER){ panel.CASPER.classList.add('is-lit','talking'); }
    });
  };
  // .talking のアニメ定義は CSS 側（0.1s / steps(1,end)）。:contentReference[oaicite:10]{index=10} :contentReference[oaicite:11]{index=11}

  // --- 否決したMAGIを赤に（可決で解除）
  const rejectedOn = new Set();
  function setRejected(name, on){
    const map = { 'MELCHIOR-1': panel.MELCHIOR, 'BALTHAZAR-2': panel.BALTHAZAR, 'BALTAZAR-2': panel.BALTHAZAR, 'CASPER-3': panel.CASPER };
    const el = map[name]; if(!el) return;
    if (on){ el.classList.add('rejected-bg','is-lit'); rejectedOn.add(name); }
    else   { el.classList.remove('rejected-bg');        rejectedOn.delete(name); }
  }
  function clearRejected(){ [...rejectedOn].forEach(n=>setRejected(n,false)); }

  // --- 起動アニメ（全点灯→全消灯→defaultのみ再点灯）
  function startupAnimation(){
    lightAll(true);
    setTalking(['MELCHIOR-1','BALTHAZAR-2','CASPER-3']);
    setTimeout(()=>{ clearTalking(); lightAll(false); lightDefaults(); }, 600);
  }

  // --- 新規審議開始（開始時は「審議中」を点灯）
  function resetForNewRun(){
    setHeadersDefault();
    clearTalking(); clearRejected();
    showResult('deliberating');     // ★ ここで審議中を点灯
  }

  // --- 入力/ボタン
  const agendaInput = $('agenda-input');
  const startBtn    = $('start-button');
  async function startDeliberation(){
    const text = (agendaInput?.value || '').trim();

    if (text === '/maintenance'){ setHeadersBoth('定期診断'); clearTalking(); clearRejected(); showResult('adjusting'); return; }
    if (text === '/debug')      { setHeadersBoth('開発中');   clearTalking(); clearRejected(); showResult('all');        return; }

    resetForNewRun();  // ★ 先に審議中を点灯
    try{
      const res = await fetch('/deliberate',{ method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({agenda:text}) });
      if (!res.ok && res.status !== 202) log(`ERROR HTTP ${res.status}`); else log('Deliberation started.');
    }catch(e){ log(`ERROR ${e.message}`); }
  }
  startBtn?.addEventListener('click', startDeliberation);
  agendaInput?.addEventListener('keydown', e=>{ if (e.key==='Enter' && (e.ctrlKey||e.metaKey)){ startDeliberation(); e.preventDefault(); } });

  // --- WebSocket受信
  if (socket){
    socket.addEventListener('message', ev=>{
      try{
        const {type, payload} = JSON.parse(ev.data);
        switch(type){
          case 'status':           // { thinking: ['MELCHIOR-1', ...] }
            if (payload?.thinking) setTalking(payload.thinking);
            break;
          case 'clear':            // ★ サーバ初期化時も「審議中」を維持
            setHeadersDefault(); clearTalking(); clearRejected(); showResult('deliberating');
            break;
          case 'discussion':       // { name, text }
            if (payload?.name){ setTalking([payload.name]); setTimeout(clearTalking, 200); }
            if (payload?.text) log(`${payload.name}: ${payload.text}`);
            break;
          case 'vote':             // { name, vote }
            if (payload?.name && payload?.vote){
              setRejected(payload.name, payload.vote === '否決');   // 否決を投じた面を赤化
              log(`VOTE ${payload.name}: ${payload.vote}`);
            }
            break;
          case 'final_decision':   // '可決' | '否決'
            if (payload === '可決')      showResult('approved');
            else if (payload === '否決') showResult('rejected');
            else                         showResult('none');
            clearTalking();
            break;
          case 'log':
            if (payload) log(String(payload));
            break;
        }
      }catch{ log(String(ev.data)); }
    });
  }

  // 初期可視化＋起動アニメ
  lightDefaults();
  startupAnimation();
});
