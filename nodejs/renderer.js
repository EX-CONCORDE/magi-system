/* renderer.js — 固定レイアウト点灯方式（opacity/visibility 制御） */
(function () {
  'use strict';

  function safeQS(sel){ try{return document.querySelector(sel);}catch(_){return null;} }
  function byId(id){ try{return document.getElementById(id);}catch(_){return null;} }

  function boot(){
    // 起動直後: default-on を点灯（真っ黒対策）
    document.querySelectorAll('.lamp.default-on').forEach(el=>el.classList.add('is-lit'));

    // MAGI
    const MAGI_IDS = ['MELCHIOR-1','BALTHAZAR-2','CASPER-3'];
    const magi = {
      'MELCHIOR-1': byId('MELCHIOR-1'),
      'BALTHAZAR-2': byId('BALTHAZAR-2') || byId('BALTHAZER-2') || null,
      'CASPER-3': byId('CASPER-3'),
    };

    // 右パネル
    const panel = {
      adjusting   : byId('result-adjusting'),
      deliberating: byId('result-deliberating'),
      approved    : byId('result-approved'),
      rejected    : byId('result-rejected'),
    };
    const resultGrid = safeQS('.right-panel .result-grid');
    function ensureResultGridLit(){
      if(!resultGrid) return;
      resultGrid.classList.add('is-lit');      // 親が透明にならないよう常時点灯
      resultGrid.style.opacity = '1';          // 二重保険
      resultGrid.style.visibility = 'visible';
    }
    ensureResultGridLit();

    // 見出し
    const headerLeft  = byId('header-left');
    const headerRight = byId('header-right');
    const setHeadersDefault = () => { if(headerLeft) headerLeft.textContent='提訴'; if(headerRight) headerRight.textContent='決議'; };
    const setHeadersBoth    = t => { if(headerLeft) headerLeft.textContent=t; if(headerRight) headerRight.textContent=t; };

    // ログ
    const logBox = safeQS('.log-box');
    function log(s){ if(!logBox) return; const p=document.createElement('p'); p.textContent=String(s); logBox.appendChild(p); logBox.scrollTop=logBox.scrollHeight; }

    // ▼ display は常に flex。点灯＝lamp--on を付与、消灯＝外す（opacity/visibilityで制御）
    function setElActive(el, on){
      if(!el) return;
      if(on){ el.classList.add('lamp--on'); }
      else  { el.classList.remove('lamp--on'); }
    }

    // 右パネル状態
    function setPanelState(state){
      ensureResultGridLit();
      const keys = ['adjusting','deliberating','approved','rejected'];
      keys.forEach(k => setElActive(panel[k], false));
      if(state === 'adjusting')      setElActive(panel.adjusting, true);
      else if(state === 'deliberating') setElActive(panel.deliberating, true);
      else if(state === 'approved')  setElActive(panel.approved, true);
      else if(state === 'rejected')  setElActive(panel.rejected, true);
      else if(state === 'all')       keys.forEach(k => setElActive(panel[k], true));
      // 'off' は全消灯のまま（席取りは維持）
    }

    // MAGI 点滅（talking付与/除去）
    function clearTalking(){ MAGI_IDS.forEach(id => magi[id]?.classList.remove('talking')); }
    function setTalking(ids){
      const want = Object.create(null);
      (ids||[]).forEach(x => want[String(x).toUpperCase()] = true);
      MAGI_IDS.forEach(id=>{
        const el=magi[id]; if(!el) return;
        const base=id.split('-')[0];
        const on = Object.keys(want).some(k => k.includes(base) || k.includes(id));
        el.classList.toggle('talking', on);
      });
    }

    // 否決で赤化
    function clearMagiVotes(){ MAGI_IDS.forEach(id=>magi[id]?.classList.remove('rejected')); }
    function markMagiVote(name,vote){
      let id=null, up=String(name||'').toUpperCase();
      if(up.includes('MELCHIOR')) id='MELCHIOR-1';
      else if(up.includes('BALTHAZAR')||up.includes('BALTHAZER')) id='BALTHAZAR-2';
      else if(up.includes('CASPER')) id='CASPER-3';
      if(id && vote==='否決') magi[id]?.classList.add('rejected');
    }

    // 入力/開始
    const agendaInput = byId('agenda-input');
    const startBtn    = byId('start-button');

    function resetForNewRun(){
      clearMagiVotes();
      clearTalking();
      setHeadersDefault();
      setPanelState('deliberating'); // 必ず「審議中」を点灯して開始（席は固定）
    }

    function startDeliberation(){
      const agenda = (agendaInput?.value||'').trim();
      if(!agenda) return;

      if(agenda === '/maintenance'){
        resetForNewRun(); setPanelState('adjusting'); setHeadersBoth('定期診断'); log('メンテナンス: 調整中を点灯'); return;
      }
      if(agenda === '/debug'){
        resetForNewRun(); setPanelState('all'); setHeadersBoth('開発中'); log('DEBUG: 全ランプ点灯'); return;
      }

      resetForNewRun();
      fetch('/deliberate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({agenda})})
        .catch(e=>{ console.error(e); log('送信エラー: '+e.message); });
    }

    agendaInput?.addEventListener('input',()=>{
      const v=(agendaInput.value||'').trim();
      if(v==='/maintenance'){ setPanelState('adjusting'); setHeadersBoth('定期診断'); }
      else if(v==='/debug'){  setPanelState('all');       setHeadersBoth('開発中'); }
      else { setHeadersDefault(); /* パネル状態は維持 */ }
    });
    agendaInput?.addEventListener('keydown',e=>{
      if(e.key==='Enter' && (e.ctrlKey||e.metaKey)){ startDeliberation(); e.preventDefault(); }
    });
    startBtn?.addEventListener('click', startDeliberation);

    // WebSocket
    const ws = new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host);
    ws.addEventListener('message', ev=>{
      let msg; try{ msg=JSON.parse(ev.data);}catch(_){return;}
      const {type,payload}=msg;
      if(type==='clear'){ resetForNewRun(); }
      else if(type==='log'){ if(payload!=null) log(String(payload)); }
      else if(type==='status'){
        const thinking = Array.isArray(payload?.thinking)? payload.thinking : [];
        setTalking(thinking);
        if(thinking.length>0) setPanelState('deliberating');
      }
      else if(type==='discussion'){
        if(payload?.name) setTalking([payload.name]);
        if(payload?.text) log(payload.name+': '+payload.text);
      }
      else if(type==='vote'){
        if(payload?.name && payload?.vote) markMagiVote(payload.name, payload.vote);
      }
      else if(type==='final_decision'){
        clearTalking();
        if(payload==='可決') setPanelState('approved');
        else if(payload==='否決') setPanelState('rejected');
        else setPanelState('off');
      }
    });

    // 初期状態
    setHeadersDefault();
    setPanelState('off');  // 席は固定、全枠は透明
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot);
  else boot();
})();
