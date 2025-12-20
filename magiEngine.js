/**
 * MAGI Engine - Brain API版
 * 
 * Brain APIを使用してMAGI審議を実行するモジュール。
 * 以前は直接LLM APIを呼び出していましたが、Brain APIサーバー経由に変更。
 */

require('dotenv').config();

const brainApi = require('./brainApiClient');

const VALID_DECISIONS = [
  '可決',
  '否決',
  '判断保留',
  '条件付き可決',
  '条件付き否決',
];

// 動作モード: 'discuss' (合議モード) or 'broadcast' (非議論モード)
const MAGI_MODE = process.env.MAGI_MODE || 'broadcast';

function logDebug(message, payload) {
  if (process.env.MAGI_DEBUG !== '1') return;
  const suffix = payload ? ` ${JSON.stringify(payload)}` : '';
  console.log(`[MAGI] ${message}${suffix}`);
}

/**
 * MAGI審議を実行
 * @param {object} options - 審議オプション
 * @param {string} options.agenda - 議題
 * @param {string} options.historyText - 過去の会話履歴（オプション、Brain API側では使用しない）
 * @param {string} options.latestInquiry - 最新の問い合わせ（オプション）
 * @returns {Promise<object>} 審議結果
 */
async function runMagiDeliberation({ agenda, historyText = '', latestInquiry }) {
  logDebug('runMagiDeliberation start', { agenda, mode: MAGI_MODE });

  // 最新の問い合わせがある場合は議題に追加
  const topic = latestInquiry && latestInquiry !== agenda
    ? `${agenda}\n\n追加質問: ${latestInquiry}`
    : agenda;

  try {
    let result;

    if (MAGI_MODE === 'broadcast') {
      // 非議論モード: 個別回答を取得
      logDebug('Using broadcast mode');
      const broadcastResult = await brainApi.broadcast(topic);
      result = brainApi.convertBroadcastResponse(broadcastResult);
    } else {
      // 合議モード（デフォルト）
      logDebug('Using discuss mode');
      const discussResult = await brainApi.discuss(topic);
      result = brainApi.convertDiscussResponse(discussResult);
    }

    logDebug('runMagiDeliberation complete', {
      finalDecision: result.finalDecision,
      votesCount: result.finalVotes.length
    });

    return result;
  } catch (error) {
    console.error('MAGI Deliberation error:', error.message);

    // エラー時はフォールバックレスポンスを返す
    return createFallbackResponse(agenda, error.message);
  }
}

/**
 * 個別のMAGIに問い合わせ
 * @param {string} magiName - 'MELCHIOR', 'BALTHASAR', 'CASPER'
 * @param {string} topic - 議題
 * @returns {Promise<object>} 個別回答
 */
async function queryIndividualMagi(magiName, topic) {
  const upperName = (magiName || '').toUpperCase();

  try {
    let response;
    if (upperName.includes('MELCHIOR')) {
      response = await brainApi.queryMelchior(topic);
    } else if (upperName.includes('BALTHASAR') || upperName.includes('BALTHAZAR')) {
      response = await brainApi.queryBalthasar(topic);
    } else if (upperName.includes('CASPER')) {
      response = await brainApi.queryCasper(topic);
    } else {
      throw new Error(`Unknown MAGI name: ${magiName}`);
    }

    return {
      name: response.model,
      decision: response.decision,
      reason: response.reason,
      rawResponse: response.raw_response,
    };
  } catch (error) {
    console.error(`Query to ${magiName} failed:`, error.message);
    return {
      name: magiName,
      decision: '判断保留',
      reason: `通信エラー: ${error.message}`,
      rawResponse: '',
    };
  }
}

/**
 * エラー時のフォールバックレスポンスを生成
 * @param {string} agenda - 議題
 * @param {string} errorMessage - エラーメッセージ
 * @returns {object} フォールバックレスポンス
 */
function createFallbackResponse(agenda, errorMessage) {
  const fallbackVotes = [
    {
      name: 'MELCHIOR-1',
      decision: '判断保留',
      statement: '判断保留: Brain APIへの接続に失敗しました。',
      rawStatement: `判断保留: Brain APIへの接続に失敗しました。エラー: ${errorMessage}`,
    },
    {
      name: 'BALTHASAR-2',
      decision: '判断保留',
      statement: '判断保留: Brain APIへの接続に失敗しました。',
      rawStatement: `判断保留: Brain APIへの接続に失敗しました。エラー: ${errorMessage}`,
    },
    {
      name: 'CASPER-3',
      decision: '判断保留',
      statement: '判断保留: Brain APIへの接続に失敗しました。',
      rawStatement: `判断保留: Brain APIへの接続に失敗しました。エラー: ${errorMessage}`,
    },
  ];

  return {
    transcript: [],
    finalVotes: fallbackVotes,
    finalDecision: '判断保留',
    combinedSummary: fallbackVotes.map((v) => `${v.name}: ${v.rawStatement}`).join('\n'),
    conversationHistory: `AGENDA: "${agenda}"\n\nERROR: ${errorMessage}`,
  };
}

/**
 * Brain APIのヘルスチェック
 * @returns {Promise<boolean>} 接続可能かどうか
 */
async function checkBrainApiHealth() {
  try {
    await brainApi.healthCheck();
    return true;
  } catch (error) {
    console.error('Brain API health check failed:', error.message);
    return false;
  }
}

/**
 * MAGI情報を取得
 * @returns {Promise<object>} MAGI人格設定・エンドポイント情報
 */
async function getMagiInfo() {
  try {
    return await brainApi.getInfo();
  } catch (error) {
    console.error('Failed to get MAGI info:', error.message);
    return null;
  }
}

/**
 * 履歴を取得
 * @returns {Promise<object>} 履歴データ
 */
async function getHistory() {
  try {
    return await brainApi.getHistory();
  } catch (error) {
    console.error('Failed to get history:', error.message);
    return null;
  }
}

module.exports = {
  runMagiDeliberation,
  queryIndividualMagi,
  checkBrainApiHealth,
  getMagiInfo,
  getHistory,
  VALID_DECISIONS,
};
