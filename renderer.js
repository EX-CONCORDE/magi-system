/* renderer.js — 緊急停止対応版（UIは既存のまま） */
(function () {
  'use strict';

  function safeQS(sel){ try{return document.querySelector(sel);}catch(_){return null;} }
  function byId(id){ try{return document.getElementById(id);}catch(_){return null;} }

  // ====== グローバルUI参照 ======
  const MAGI_IDS = ['MELCHIOR-1','BALTHAZAR-2','CASPER-3'];
  let isRunning = false;
  let readyTimer = null;
  let maintenanceLevel = 0; // 0=通常モード, 1=メンテナンスモード
  
  // スクリーンセーバー関連
  let screensaverTimer = null;
  let screensaverActive = false;
  let screensaverAnimationInterval = null;
  let SCREENSAVER_TIMEOUT = 10 * 60 * 1000; // デフォルト10分（ミリ秒）、サーバーから取得
  const SCREENSAVER_ANIMATION_PATTERNS = ['random', 'sequence', 'hacked', 'hacked-sequential', 'logo'];
  let currentPattern = 0;

  function boot(){
    // 起動直後: default-on を点灯（真っ黒対策）
    document.querySelectorAll('.lamp.default-on').forEach(el=>el.classList.add('is-lit'));

    // サーバーから設定を取得
    fetch('/config')
      .then(res => res.json())
      .then(config => {
        if(config.screensaverTimeout) {
          SCREENSAVER_TIMEOUT = config.screensaverTimeout * 1000; // 秒をミリ秒に変換
          console.log(`スクリーンセーバータイムアウト: ${config.screensaverTimeout}秒 (${SCREENSAVER_TIMEOUT}ms)`);
        }
      })
      .catch(err => {
        console.warn('設定の取得に失敗しました。デフォルト値を使用します:', err);
      });

    // MAGI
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
      resultGrid.classList.add('is-lit');
      resultGrid.style.opacity='1';
      resultGrid.style.visibility='visible';
    }
    ensureResultGridLit();

    // 見出し
    const headerLeft  = byId('header-left');
    const headerRight = byId('header-right');
    const infoFile    = byId('info-file');
    const setHeadersDefault = () => { 
      if(headerLeft) headerLeft.textContent='提訴'; 
      if(headerRight) headerRight.textContent='決議'; 
      if(infoFile) infoFile.textContent='MAGI_SYS';
    };
    const setHeadersBoth = t => { 
      if(headerLeft) headerLeft.textContent=t; 
      if(headerRight) headerRight.textContent=t; 
    };
    const setMaintenanceHeaders = () => {
      if(headerLeft) headerLeft.textContent='定期診断'; 
      if(headerRight) headerRight.textContent='定期診断';
      if(infoFile) infoFile.textContent='AKAGI_CHK';
    };
    const setScreensaverHeaders = () => {
      if(headerLeft) headerLeft.textContent='待機中';
      if(headerRight) headerRight.textContent='待機中';
    };

    // ログ
    const logBox = safeQS('.log-box');
    function log(s){ 
      if(!logBox) return; 
      const p=document.createElement('p'); 
      const text = String(s);
      p.textContent = text; 
      
      // maintenanceLevel=1の時のみDEBUG/ERRORメッセージを赤文字で表示
      if(maintenanceLevel === 1 && (text.includes('検証') || text.includes('異常'))) {
        p.style.color = '#ff4444';
        p.style.fontWeight = 'bold';
        if(text.includes('異常')) {
          p.style.color = '#ff0000';
          p.style.textShadow = '0 0 2px #ff0000';
        }
      }
      
      logBox.appendChild(p); 
      logBox.scrollTop=logBox.scrollHeight; 
    }

    // 表示制御
    function setElActive(el,on){ if(!el) return; el.classList.toggle('lamp--on', !!on); }
    function setPanelState(state){
      ensureResultGridLit();
      const keys=['adjusting','deliberating','approved','rejected'];
      keys.forEach(k=>setElActive(panel[k],false));
      if(state==='adjusting') setElActive(panel.adjusting,true);
      else if(state==='deliberating') setElActive(panel.deliberating,true);
      else if(state==='approved') setElActive(panel.approved,true);
      else if(state==='rejected') setElActive(panel.rejected,true);
      else if(state==='all') keys.forEach(k=>setElActive(panel[k],true));
    }

    function clearTalking(){ MAGI_IDS.forEach(id=>{ const el = byId(id); el && el.classList.remove('talking'); }); }
    function setTalking(ids){
      const want = Object.create(null);
      (ids||[]).forEach(x => want[String(x).toUpperCase()] = true);
      MAGI_IDS.forEach(id=>{
        const el=byId(id); if(!el) return;
        const base=id.split('-')[0];
        const on = Object.keys(want).some(k => k.includes(base) || k.includes(id));
        el.classList.toggle('talking', on);
      });
    }
    function clearMagiVotes(){ MAGI_IDS.forEach(id=>byId(id)?.classList.remove('rejected')); }
    function markMagiVote(name,vote){
      let id=null, up=String(name||'').toUpperCase();
      if(up.includes('MELCHIOR')) id='MELCHIOR-1';
      else if(up.includes('BALTHAZAR')||up.includes('BALTHAZER')) id='BALTHAZAR-2';
      else if(up.includes('CASPER')) id='CASPER-3';
      if(id) {
        const element = byId(id);
        if(element) {
          // 可決の場合は否決クラスを削除、否決の場合は否決クラスを追加
          if(vote==='可決') {
            element.classList.remove('rejected');
          } else if(vote==='否決') {
            element.classList.add('rejected');
          }
        }
      }
    }

    // 入力/開始ボタン
    const agendaInput = byId('agenda-input');
    const startBtn    = byId('start-button');

    function setButton(mode){
      if(!startBtn) return;
      if(mode==='stop'){ // 緊急停止モード
        startBtn.textContent = '緊急停止';
        startBtn.classList.add('btn-danger');
        startBtn.disabled = false;
      } else { // ready
        startBtn.textContent = '承認プロセス開始';
        startBtn.classList.remove('btn-danger');
        startBtn.disabled = false;
      }
    }

    function readyState(){
      isRunning = false;
      clearTimeout(readyTimer); readyTimer=null;
      clearMagiVotes();
      clearTalking();
      
      // maintenanceLevelに応じて表示制御
      switch(maintenanceLevel) {
        case 0: // 通常モード
          setHeadersDefault();
          setPanelState('off');
          break;
        case 1: // メンテナンスモード
          setMaintenanceHeaders();
          setPanelState('adjusting');
          break;
        default:
          setHeadersDefault();
          setPanelState('off');
      }
      setButton('start');
    }

    function setMaintenanceLevel(level) {
      maintenanceLevel = level;
      
      // サーバーにメンテナンスモード状態を通知
      fetch('/maintenance', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({mode: level === 1 ? 'on' : 'off'})
      }).catch(e => console.error('Failed to sync maintenance mode:', e));
      
      switch(level) {
        case 0: // 通常モード
          setHeadersDefault();
          setPanelState('off');
          log('保守レベル: 0 (通常動作) - 検証表示無効');
          // 既存の検証ログを非表示にする
          const debugLogs = logBox.querySelectorAll('p');
          debugLogs.forEach(p => {
            const text = p.textContent;
            if(text.includes('検証')) {
              p.style.display = 'none';
            }
          });
          break;
        case 1: // メンテナンスモード
          setMaintenanceHeaders();
          setPanelState('adjusting');
          log('保守レベル: 1 (保守動作) - 検証表示有効');
          log('💡 通常モードに戻すには /maintenance_off を実行してください');
          break;
        default:
          log(`不明保守レベル: ${level} - 通常動作へ復帰`);
          setHeadersDefault();
          setPanelState('off');
      }
      
      // 入力フィールドをクリアして状態を確定
      if(agendaInput) {
        agendaInput.value = '';
      }
    }

    function resetForNewRun(){
      clearMagiVotes();
      clearTalking();
      
      // maintenanceLevelに応じて表示制御
      switch(maintenanceLevel) {
        case 0: // 通常モード
          setHeadersDefault();
          setPanelState('deliberating');
          break;
        case 1: // メンテナンスモード
          setMaintenanceHeaders();
          setPanelState('adjusting'); // メンテナンス時は調整中を維持
          break;
        default:
          setHeadersDefault();
          setPanelState('deliberating');
      }
    }

    function startDeliberation(){
      const agenda = (agendaInput?.value||'').trim();
      if(!agenda) return;

      if(agenda === '/maintenance_on'){
        setMaintenanceLevel(1); // レベル1 = メンテナンスモード
        setButton('start'); 
        return;
      }
      if(agenda === '/maintenance_off'){
        setMaintenanceLevel(0); // レベル0 = 通常モード
        setButton('start'); 
        return;
      }
      if(agenda === '/debug'){
        resetForNewRun(); setPanelState('all'); setHeadersBoth('開発中'); setButton('start'); log('DEBUG: 全ランプ点灯'); return;
      }

      // 通常開始
      isRunning = true;
      deactivateScreensaver(); // スクリーンセーバーを無効化
      resetScreensaverTimer(); // タイマーをリセット
      setButton('stop');       // ボタン→緊急停止
      resetForNewRun();        // maintenanceLevelに応じた表示
      fetch('/deliberate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({agenda})})
        .catch(e=>{ console.error(e); log('送信エラー: '+e.message); });
    }

    async function emergencyStop(){
      if(!isRunning) return;   // 二重押下防止
      isRunning = false;
      setHeadersBoth('緊急停止');
      clearTalking();
      setPanelState('off');
      try { await fetch('/abort',{method:'POST'}); } catch(_) {}
      // 3秒後にREADYへ復帰
      startBtn.disabled = true;
      readyTimer = setTimeout(()=>{ 
        startBtn.disabled=false; 
        readyState(); 
        resetScreensaverTimer(); // 緊急停止後もスクリーンセーバータイマーを再開
      }, 3000);
    }

    // ボタンの振る舞い：実行中→緊急停止、未実行→開始
    startBtn?.addEventListener('click', ()=>{ isRunning ? emergencyStop() : startDeliberation(); });

    // 入力ショートカット（Ctrl/Cmd+Enter）
    agendaInput?.addEventListener('keydown', e=>{
      if(e.key==='Enter' && (e.ctrlKey||e.metaKey)){
        if(isRunning) emergencyStop(); else startDeliberation();
        e.preventDefault();
      }
    });

    // 入力中の /maintenance_on /maintenance_off /debug 表示切替（プレビューのみ）
    agendaInput?.addEventListener('input',()=>{
      const v=(agendaInput.value||'').trim();
      
      // 入力中のプレビュー表示のみ（実際のモード変更はしない）
      if(v==='/maintenance_on'){ 
        // メンテナンスモードのプレビュー表示
        setMaintenanceHeaders(); 
        setPanelState('adjusting'); 
      }
      else if(v==='/maintenance_off'){ 
        // 通常モードのプレビュー表示
        setHeadersDefault(); 
        setPanelState('off'); 
      }
      else if(v==='/debug'){  
        // デバッグモードのプレビュー表示
        setPanelState('all');       
        setHeadersBoth('開発中'); 
      }
      else { 
        // 何も入力されていない時は現在のモードに応じた表示に戻す
        if(maintenanceLevel === 1) {
          setMaintenanceHeaders();
          setPanelState('adjusting');
        } else {
          setHeadersDefault(); 
          setPanelState('off');
        }
      }
    });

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
        
        // メンテナンスモード時は最終決定後も調整中を維持
        if(maintenanceLevel === 1) {
          setMaintenanceHeaders();
          setPanelState('adjusting');
        } else {
          // 通常モード時は結果に応じて表示
          if(payload==='可決') setPanelState('approved');
          else if(payload==='否決') setPanelState('rejected');
          else setPanelState('off');
        }
        
        // 決着後はボタンをREADYへ
        isRunning = false;
        setButton('start');
        resetScreensaverTimer(); // 実行終了後、スクリーンセーバータイマーを再開
      }
    });

    // 初期状態
    setHeadersDefault();
    setPanelState('off');
    setButton('start');
    
    // 起動時のモード状態を表示
    log('MAGIシステム初期化完了');
    log(`📊 メンテナンスモード: ${maintenanceLevel === 1 ? 'ON' : 'OFF'}`);

    // ===== スクリーンセーバー機能 =====
    const screensaverEl = byId('screensaver');
    
    function resetScreensaverTimer() {
      if(screensaverTimer) clearTimeout(screensaverTimer);
      if(screensaverActive) {
        deactivateScreensaver();
      }
      console.log(`⏰ スクリーンセーバータイマー開始: ${SCREENSAVER_TIMEOUT}ms (${SCREENSAVER_TIMEOUT/1000}秒)`);
      screensaverTimer = setTimeout(activateScreensaver, SCREENSAVER_TIMEOUT);
    }
    
    function activateScreensaver() {
      if(isRunning) {
        console.log('⚠️ 実行中のためスクリーンセーバーをスキップ');
        return; // 実行中はスクリーンセーバーを起動しない
      }
      
      console.log('🎨 スクリーンセーバー起動');
      screensaverActive = true;
      setScreensaverHeaders();
      log('スクリーンセーバー起動');
      
      // 最初のパターンをランダムに選択
      currentPattern = Math.floor(Math.random() * SCREENSAVER_ANIMATION_PATTERNS.length);
      cycleScreensaverPattern();
      
      // ロゴパターン以外は10秒ごとに切り替え、ロゴは30秒
      scheduleNextPattern();
    }
    
    function scheduleNextPattern() {
      const currentPatternName = SCREENSAVER_ANIMATION_PATTERNS[currentPattern % SCREENSAVER_ANIMATION_PATTERNS.length];
      const delay = currentPatternName === 'logo' ? 30000 : 10000; // ロゴは30秒、それ以外は10秒
      
      if(screensaverAnimationInterval) {
        clearTimeout(screensaverAnimationInterval);
      }
      
      screensaverAnimationInterval = setTimeout(() => {
        if(screensaverActive) {
          // 次のパターンをランダムに選択
          currentPattern = Math.floor(Math.random() * SCREENSAVER_ANIMATION_PATTERNS.length);
          cycleScreensaverPattern();
          scheduleNextPattern();
        }
      }, delay);
    }
    
    function cycleScreensaverPattern() {
      const pattern = SCREENSAVER_ANIMATION_PATTERNS[currentPattern % SCREENSAVER_ANIMATION_PATTERNS.length];
      console.log(`🔄 スクリーンセーバーパターン切替: ${pattern}`);
      
      // 前のパターンをクリア
      MAGI_IDS.forEach(id => {
        const el = byId(id);
        if(el) {
          el.classList.remove('screensaver-mode', 
                             'screensaver-sequence-1', 'screensaver-sequence-2', 'screensaver-sequence-3',
                             'screensaver-hacked', 'screensaver-hacked-1', 'screensaver-hacked-2', 'screensaver-hacked-3');
        }
      });
      
      if(screensaverEl) {
        screensaverEl.classList.remove('active');
      }
      
      // 新しいパターンを適用
      if(pattern === 'random') {
        // ランダムに色が変わる（赤と青）
        console.log('  → MAGI赤青切替');
        MAGI_IDS.forEach(id => {
          const el = byId(id);
          if(el) el.classList.add('screensaver-mode');
        });
      } else if(pattern === 'sequence') {
        // 順番に色が変わる（赤と青）
        console.log('  → MAGI順次色変化');
        const sequences = ['screensaver-sequence-1', 'screensaver-sequence-2', 'screensaver-sequence-3'];
        MAGI_IDS.forEach((id, index) => {
          const el = byId(id);
          if(el) el.classList.add(sequences[index % sequences.length]);
        });
      } else if(pattern === 'hacked') {
        // 乗っ取りからの回復シーン風（全MAGI同時）
        console.log('  → MAGI回復アニメーション（同時）');
        MAGI_IDS.forEach(id => {
          const el = byId(id);
          if(el) el.classList.add('screensaver-hacked');
        });
      } else if(pattern === 'hacked-sequential') {
        // 乗っ取りからの回復シーン風（順次回復）
        console.log('  → MAGI回復アニメーション（順次回復）');
        const hackedClasses = ['screensaver-hacked-1', 'screensaver-hacked-2', 'screensaver-hacked-3'];
        MAGI_IDS.forEach((id, index) => {
          const el = byId(id);
          if(el) el.classList.add(hackedClasses[index % hackedClasses.length]);
        });
      } else if(pattern === 'logo') {
        // ロゴを3D回転表示（MAGI非表示、30秒間）
        console.log('  → ロゴ3D回転表示（30秒）');
        if(screensaverEl) {
          screensaverEl.classList.add('active');
        }
      }
    }
    
    function deactivateScreensaver() {
      if(!screensaverActive) return;
      
      console.log('⏹️ スクリーンセーバー解除');
      screensaverActive = false;
      
      if(screensaverAnimationInterval) {
        clearTimeout(screensaverAnimationInterval);
        screensaverAnimationInterval = null;
      }
      
      // アニメーションをクリア
      MAGI_IDS.forEach(id => {
        const el = byId(id);
        if(el) {
          el.classList.remove('screensaver-mode', 
                             'screensaver-sequence-1', 'screensaver-sequence-2', 'screensaver-sequence-3',
                             'screensaver-hacked', 'screensaver-hacked-1', 'screensaver-hacked-2', 'screensaver-hacked-3');
        }
      });
      
      if(screensaverEl) {
        screensaverEl.classList.remove('active');
      }
      
      // 通常の表示に戻す
      if(maintenanceLevel === 1) {
        setMaintenanceHeaders();
      } else {
        setHeadersDefault();
      }
    }
    
    // ユーザー操作を検知してタイマーをリセット
    const userActivityEvents = ['mousedown', 'mousemove', 'keydown', 'touchstart', 'scroll'];
    userActivityEvents.forEach(eventType => {
      document.addEventListener(eventType, resetScreensaverTimer, { passive: true });
    });
    
    // 初回タイマー起動
    console.log('🚀 スクリーンセーバー初期化');
    resetScreensaverTimer();
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot);
  else boot();
})();
