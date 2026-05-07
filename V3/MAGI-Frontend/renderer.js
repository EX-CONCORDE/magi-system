/**
 * MAGI System Frontend Renderer
 * Version: 3.0.0
 * 
 * MAGI Brain API V3 (default: localhost:3000) を呼び出してUIを更新します。
 * - POST /api/magi/discuss: 合議モード (MAGI_MODE=1)
 * - POST /api/magi/broadcast: 一斉送信モード (MAGI_MODE=2)
 * - GET /api/magi/status: 思考ステータス取得
 */
(function () {
  'use strict';

  function safeQS(sel) { try { return document.querySelector(sel); } catch (_) { return null; } }
  function byId(id) { try { return document.getElementById(id); } catch (_) { return null; } }

  // ====== グローバル設定 ======
  const MAGI_IDS = ['MELCHIOR-1', 'BALTHASAR-2', 'CASPER-3'];
  let MAGI_API_URL = 'http://localhost:3000'; // デフォルト、/configから取得
  let MAGI_MODE = 1; // 1=合議モード, 2=一斉送信モード（/configから取得）
  let isRunning = false;
  let activeRunToken = 0;
  let activeRequestController = null;
  let statusPollingInterval = null;
  const STATUS_POLLING_INTERVAL_MS = 500; // 思考状態のポーリング間隔

  // スクリーンセーバー関連
  let screensaverTimer = null;
  let screensaverActive = false;
  let screensaverAnimationInterval = null;
  let SCREENSAVER_TIMEOUT = 10 * 60 * 1000;
  const SCREENSAVER_ANIMATION_PATTERNS = ['random', 'sequence', 'hacked', 'hacked-sequential', 'logo'];
  let currentPattern = 0;
  let maintenanceLevel = 0;

  function boot() {
    // 起動直後: default-on を点灯
    document.querySelectorAll('.lamp.default-on').forEach(el => el.classList.add('is-lit'));

    // サーバーから設定を取得
    fetch('/config')
      .then(res => res.json())
      .then(config => {
        if (config.magiApiUrl) {
          MAGI_API_URL = config.magiApiUrl;
          console.log(`MAGI API URL: ${MAGI_API_URL}`);
        }
        if (config.magiMode) {
          MAGI_MODE = config.magiMode;
          const modeName = MAGI_MODE === 1 ? '合議モード' : '一斉送信モード';
          console.log(`動作モード: ${modeName} (MAGI_MODE=${MAGI_MODE})`);
          log(`動作モード: ${modeName}`);
        }
        if (config.screensaverTimeout) {
          SCREENSAVER_TIMEOUT = config.screensaverTimeout * 1000;
          console.log(`スクリーンセーバータイムアウト: ${config.screensaverTimeout}秒`);
        }
      })
      .catch(err => {
        console.warn('設定の取得に失敗しました。デフォルト値を使用します:', err);
      });

    // MAGI要素
    const magi = {
      'MELCHIOR-1': byId('MELCHIOR-1'),
      'BALTHASAR-2': byId('BALTHASAR-2') || byId('BALTHAZAR-2'),
      'CASPER-3': byId('CASPER-3'),
    };

    // 右パネル
    const panel = {
      adjusting: byId('result-adjusting'),
      deliberating: byId('result-deliberating'),
      approved: byId('result-approved'),
      rejected: byId('result-rejected'),
    };
    const resultGrid = safeQS('.right-panel .result-grid');

    function ensureResultGridLit() {
      if (!resultGrid) return;
      resultGrid.classList.add('is-lit');
      resultGrid.style.opacity = '1';
      resultGrid.style.visibility = 'visible';
    }
    ensureResultGridLit();

    // 見出し
    const headerLeft = byId('header-left');
    const headerRight = byId('header-right');
    const infoFile = byId('info-file');

    const setHeadersDefault = () => {
      if (headerLeft) headerLeft.textContent = '提訴';
      if (headerRight) headerRight.textContent = '決議';
      if (infoFile) infoFile.textContent = 'MAGI_SYS';
    };
    const setHeadersBoth = t => {
      if (headerLeft) headerLeft.textContent = t;
      if (headerRight) headerRight.textContent = t;
    };
    const setMaintenanceHeaders = () => {
      if (headerLeft) headerLeft.textContent = '定期診断';
      if (headerRight) headerRight.textContent = '定期診断';
      if (infoFile) infoFile.textContent = 'AKAGI_CHK';
    };
    const setScreensaverHeaders = () => {
      if (headerLeft) headerLeft.textContent = '待機中';
      if (headerRight) headerRight.textContent = '待機中';
    };

    // ログ
    const logBox = safeQS('.log-box');
    function log(s) {
      if (!logBox) return;
      const p = document.createElement('p');
      p.textContent = String(s);
      logBox.appendChild(p);
      logBox.scrollTop = logBox.scrollHeight;
    }

    // 表示制御
    function setElActive(el, on) { if (!el) return; el.classList.toggle('lamp--on', !!on); }
    function setPanelState(state) {
      ensureResultGridLit();
      const keys = ['adjusting', 'deliberating', 'approved', 'rejected'];
      keys.forEach(k => setElActive(panel[k], false));
      if (state === 'adjusting') setElActive(panel.adjusting, true);
      else if (state === 'deliberating') setElActive(panel.deliberating, true);
      else if (state === 'approved') setElActive(panel.approved, true);
      else if (state === 'rejected') setElActive(panel.rejected, true);
      else if (state === 'all') keys.forEach(k => setElActive(panel[k], true));
    }

    function clearTalking() { MAGI_IDS.forEach(id => { const el = byId(id); el && el.classList.remove('talking'); }); }

    /**
     * 思考中のMAGIを点滅させる
     * @param {string[]} thinking - 思考中のMAGI名の配列
     */
    function setTalking(thinking) {
      const want = Object.create(null);
      (thinking || []).forEach(x => want[String(x).toUpperCase()] = true);
      MAGI_IDS.forEach(id => {
        const el = byId(id); if (!el) return;
        const base = id.split('-')[0];
        const on = Object.keys(want).some(k => k.includes(base) || k.includes(id));
        el.classList.toggle('talking', on);
      });
    }

    function clearMagiVotes() { MAGI_IDS.forEach(id => byId(id)?.classList.remove('rejected')); }

    function markMagiVote(name, vote) {
      let id = null, up = String(name || '').toUpperCase();
      if (up.includes('MELCHIOR')) id = 'MELCHIOR-1';
      else if (up.includes('BALTHASA') || up.includes('BALTHAZA')) id = 'BALTHASAR-2';
      else if (up.includes('CASPER')) id = 'CASPER-3';
      if (id) {
        const element = byId(id);
        if (element) {
          if (vote === '可決' || vote === 'Approve') {
            element.classList.remove('rejected');
          } else if (vote === '否決' || vote === 'Deny') {
            element.classList.add('rejected');
          }
        }
      }
    }

    // 入力/開始ボタン
    const agendaInput = byId('agenda-input');
    const startBtn = byId('start-button');

    function setButton(mode) {
      if (!startBtn) return;
      if (mode === 'stop') {
        startBtn.textContent = '緊急停止';
        startBtn.classList.add('btn-danger');
        startBtn.disabled = false;
      } else {
        startBtn.textContent = '承認プロセス開始';
        startBtn.classList.remove('btn-danger');
        startBtn.disabled = false;
      }
    }

    function readyState() {
      isRunning = false;
      stopStatusPolling();
      activeRequestController = null;
      clearMagiVotes();
      clearTalking();
      setHeadersDefault();
      setPanelState('off');
      setButton('start');
    }

    function resetForNewRun() {
      clearMagiVotes();
      clearTalking();
      setHeadersDefault();
      setPanelState('deliberating');
    }

    // ====== MAGI API 連携 ======

    /**
     * GET /api/magi/status をポーリングして思考状態を取得
     */
    async function pollMagiStatus() {
      try {
        const response = await fetch(`${MAGI_API_URL}/api/magi/status`);
        if (!response.ok) {
          console.warn('Status API error:', response.status);
          return;
        }

        const data = await response.json();
        console.log('Status:', data);

        // 思考中のMAGIを点滅させる
        if (data.magi) {
          const thinkingMagis = [];
          for (const [name, info] of Object.entries(data.magi)) {
            if (info.thinking) {
              thinkingMagis.push(name);
            }
          }
          setTalking(thinkingMagis);

          // any_thinking が false になったら結果を取得
          if (!data.any_thinking && isRunning) {
            // 全員思考終了 - 最終結果を待つ
            log('思考完了。結果を反映中...');
          }
        }

      } catch (err) {
        console.error('Status polling error:', err);
      }
    }

    function startStatusPolling() {
      if (statusPollingInterval) return;
      statusPollingInterval = setInterval(pollMagiStatus, STATUS_POLLING_INTERVAL_MS);
      pollMagiStatus(); // 即座に1回実行
    }

    function stopStatusPolling() {
      if (statusPollingInterval) {
        clearInterval(statusPollingInterval);
        statusPollingInterval = null;
      }
    }

    /**
     * POST /api/magi/discuss で合議を開始
     */
    async function startDiscussion(topic, runToken, signal) {
      log(`議題送信: ${topic}`);

      try {
        const response = await fetch(`${MAGI_API_URL}/api/magi/discuss`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ topic }),
          signal
        });

        if (!response.ok) {
          const errorText = await response.text();
          throw new Error(`API Error: ${response.status} - ${errorText}`);
        }

        const result = await response.json();
        if (runToken !== activeRunToken) return;
        console.log('Discussion result:', result);

        // 結果を処理
        processDiscussionResult(result);

      } catch (err) {
        if (err.name === 'AbortError') return;
        if (runToken !== activeRunToken) return;
        console.error('Discussion API error:', err);
        log(`エラー: ${err.message}`);
        readyState();
      }
    }

    /**
     * POST /api/magi/broadcast で一斉送信
     */
    async function startBroadcast(topic, runToken, signal) {
      log(`一斉送信: ${topic}`);

      try {
        const response = await fetch(`${MAGI_API_URL}/api/magi/broadcast`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ topic }),
          signal
        });

        if (!response.ok) {
          throw new Error(`API Error: ${response.status}`);
        }

        const result = await response.json();
        if (runToken !== activeRunToken) return;
        console.log('Broadcast result:', result);

        // 各MAGIの回答を表示
        if (Array.isArray(result.results)) {
          result.results.forEach(entry => {
            log(`${entry.name}: ${entry.reason || entry.decision || '-'}`);
            markMagiVote(entry.name, entry.decision);
          });
        }

        const approved = (result.results || []).filter(entry => String(entry.decision || '').includes('可決') && !String(entry.decision || '').includes('否決')).length;
        const rejected = (result.results || []).filter(entry => String(entry.decision || '').includes('否決')).length;
        setPanelState(approved > rejected ? 'approved' : rejected > approved ? 'rejected' : 'off');
        isRunning = false;
        activeRequestController = null;
        setButton('start');
        resetScreensaverTimer();

      } catch (err) {
        if (err.name === 'AbortError') return;
        if (runToken !== activeRunToken) return;
        console.error('Broadcast API error:', err);
        log(`エラー: ${err.message}`);
        readyState();
      }
    }

    /**
     * 合議結果を処理
     */
    function processDiscussionResult(result) {
      stopStatusPolling();
      clearTalking();

      // トランスクリプトを表示
      if (result.transcript && Array.isArray(result.transcript)) {
        result.transcript.forEach(entry => {
          log(`${entry.name || entry.speaker}: ${entry.content || entry.message || entry.text || ''}`);
        });
      } else if (result.formatted_transcript) {
        log(result.formatted_transcript);
      }

      // 投票結果を表示
      if (result.vote_breakdown) {
        log('=== 投票結果 ===');
        for (const [name, vote] of Object.entries(result.vote_breakdown)) {
          log(`${name}: ${vote}`);
          markMagiVote(name, vote);
        }
      }

      // 最終決定
      const finalDecision = result.final_decision || '';
      log(`最終決定: ${finalDecision}`);

      // UIに反映
      if (finalDecision.includes('Approve') || finalDecision.includes('可決')) {
        setPanelState('approved');
      } else if (finalDecision.includes('Deny') || finalDecision.includes('否決')) {
        setPanelState('rejected');
      } else {
        setPanelState('off');
      }

      isRunning = false;
      activeRequestController = null;
      setButton('start');
      resetScreensaverTimer();
    }

    function beginRun() {
      isRunning = true;
      activeRunToken += 1;
      if (activeRequestController) {
        activeRequestController.abort();
      }
      activeRequestController = new AbortController();
      deactivateScreensaver();
      resetScreensaverTimer();
      setButton('stop');
      resetForNewRun();
      return {
        runToken: activeRunToken,
        signal: activeRequestController.signal,
      };
    }

    /**
     * 審議を開始
     */
    function startDeliberation() {
      const agenda = (agendaInput?.value || '').trim();
      if (!agenda) return;

      // 特殊コマンド
      if (agenda === '/maintenance_on') {
        maintenanceLevel = 1;
        setMaintenanceHeaders();
        setPanelState('adjusting');
        log('保守モード: ON');
        return;
      }
      if (agenda === '/maintenance_off') {
        maintenanceLevel = 0;
        setHeadersDefault();
        setPanelState('off');
        log('保守モード: OFF');
        return;
      }
      if (agenda === '/debug') {
        setPanelState('all');
        setHeadersBoth('開発中');
        log('DEBUG: 全ランプ点灯');
        return;
      }
      if (agenda.startsWith('/broadcast ')) {
        // /broadcast [topic] で一斉送信モード
        const topic = agenda.replace('/broadcast ', '').trim();
        if (topic) {
          const { runToken, signal } = beginRun();
          startBroadcast(topic, runToken, signal);
        }
        return;
      }

      // 動作モードに応じて処理を切り替え
      const { runToken, signal } = beginRun();

      if (MAGI_MODE === 2) {
        // 一斉送信モード
        log('【一斉送信モード】で実行します');
        startBroadcast(agenda, runToken, signal);
      } else {
        // 合議モード（デフォルト）
        log('【合議モード】で実行します');
        startStatusPolling();
        startDiscussion(agenda, runToken, signal);
      }
    }

    function emergencyStop() {
      if (!isRunning) return;
      log('*** 緊急停止 ***');
      stopStatusPolling();
      isRunning = false;
      activeRunToken += 1;
      if (activeRequestController) {
        activeRequestController.abort();
        activeRequestController = null;
      }
      setHeadersBoth('緊急停止');
      clearTalking();
      setPanelState('off');

      setTimeout(() => {
        readyState();
        resetScreensaverTimer();
      }, 3000);
    }

    // ボタンイベント
    startBtn?.addEventListener('click', () => { isRunning ? emergencyStop() : startDeliberation(); });

    // Ctrl/Cmd+Enter ショートカット
    agendaInput?.addEventListener('keydown', e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        if (isRunning) emergencyStop(); else startDeliberation();
        e.preventDefault();
      }
    });

    // ===== スクリーンセーバー機能 =====
    const screensaverEl = byId('screensaver');

    function resetScreensaverTimer() {
      if (screensaverTimer) clearTimeout(screensaverTimer);
      if (screensaverActive) deactivateScreensaver();
      screensaverTimer = setTimeout(activateScreensaver, SCREENSAVER_TIMEOUT);
    }

    function activateScreensaver() {
      if (isRunning) return;
      screensaverActive = true;
      setScreensaverHeaders();
      log('スクリーンセーバー起動');
      currentPattern = Math.floor(Math.random() * SCREENSAVER_ANIMATION_PATTERNS.length);
      cycleScreensaverPattern();
      scheduleNextPattern();
    }

    function scheduleNextPattern() {
      const patternName = SCREENSAVER_ANIMATION_PATTERNS[currentPattern % SCREENSAVER_ANIMATION_PATTERNS.length];
      const delay = patternName === 'logo' ? 30000 : 10000;
      if (screensaverAnimationInterval) clearTimeout(screensaverAnimationInterval);
      screensaverAnimationInterval = setTimeout(() => {
        if (screensaverActive) {
          currentPattern = Math.floor(Math.random() * SCREENSAVER_ANIMATION_PATTERNS.length);
          cycleScreensaverPattern();
          scheduleNextPattern();
        }
      }, delay);
    }

    function cycleScreensaverPattern() {
      const pattern = SCREENSAVER_ANIMATION_PATTERNS[currentPattern % SCREENSAVER_ANIMATION_PATTERNS.length];

      MAGI_IDS.forEach(id => {
        const el = byId(id);
        if (el) {
          el.classList.remove('screensaver-mode',
            'screensaver-sequence-1', 'screensaver-sequence-2', 'screensaver-sequence-3',
            'screensaver-hacked', 'screensaver-hacked-1', 'screensaver-hacked-2', 'screensaver-hacked-3');
        }
      });

      if (screensaverEl) screensaverEl.classList.remove('active');

      if (pattern === 'random') {
        MAGI_IDS.forEach(id => byId(id)?.classList.add('screensaver-mode'));
      } else if (pattern === 'sequence') {
        const seq = ['screensaver-sequence-1', 'screensaver-sequence-2', 'screensaver-sequence-3'];
        MAGI_IDS.forEach((id, i) => byId(id)?.classList.add(seq[i]));
      } else if (pattern === 'hacked') {
        MAGI_IDS.forEach(id => byId(id)?.classList.add('screensaver-hacked'));
      } else if (pattern === 'hacked-sequential') {
        const hacked = ['screensaver-hacked-1', 'screensaver-hacked-2', 'screensaver-hacked-3'];
        MAGI_IDS.forEach((id, i) => byId(id)?.classList.add(hacked[i]));
      } else if (pattern === 'logo') {
        if (screensaverEl) screensaverEl.classList.add('active');
      }
    }

    function deactivateScreensaver() {
      if (!screensaverActive) return;
      screensaverActive = false;
      if (screensaverAnimationInterval) {
        clearTimeout(screensaverAnimationInterval);
        screensaverAnimationInterval = null;
      }
      MAGI_IDS.forEach(id => {
        const el = byId(id);
        if (el) {
          el.classList.remove('screensaver-mode',
            'screensaver-sequence-1', 'screensaver-sequence-2', 'screensaver-sequence-3',
            'screensaver-hacked', 'screensaver-hacked-1', 'screensaver-hacked-2', 'screensaver-hacked-3');
        }
      });
      if (screensaverEl) screensaverEl.classList.remove('active');
      if (maintenanceLevel === 1) setMaintenanceHeaders();
      else setHeadersDefault();
    }

    // ユーザー操作を検知してタイマーをリセット
    ['mousedown', 'mousemove', 'keydown', 'touchstart', 'scroll'].forEach(ev => {
      document.addEventListener(ev, resetScreensaverTimer, { passive: true });
    });

    // 初期状態
    setHeadersDefault();
    setPanelState('off');
    setButton('start');
    log('MAGIシステム初期化完了');
    log(`MAGI API: ${MAGI_API_URL}`);
    resetScreensaverTimer();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
