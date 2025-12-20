/**
 * Brain API Client
 * 
 * MAGI Brain APIとの通信を担当するクライアントモジュール。
 * Brain-usage.md で定義されたエンドポイントを使用します。
 */

require('dotenv').config();

const BRAIN_API_URL = process.env.BRAIN_API_URL || 'http://192.168.2.83:3000';
const BRAIN_API_KEY = process.env.BRAIN_API_KEY || '';

/**
 * Brain APIへのリクエストを送信
 * @param {string} endpoint - APIエンドポイント (例: '/api/magi/discuss')
 * @param {object} options - fetch options
 * @returns {Promise<object>} レスポンスJSON
 */
async function brainRequest(endpoint, options = {}) {
    const url = `${BRAIN_API_URL}${endpoint}`;
    const headers = {
        'Content-Type': 'application/json',
        ...options.headers,
    };

    if (BRAIN_API_KEY) {
        headers['x-api-key'] = BRAIN_API_KEY;
    }

    const response = await fetch(url, {
        ...options,
        headers,
    });

    if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw new Error(`Brain API error: ${response.status} ${response.statusText} - ${errorText}`);
    }

    return response.json();
}

/**
 * ヘルスチェック
 * @returns {Promise<object>} ヘルスステータス
 */
async function healthCheck() {
    return brainRequest('/health', { method: 'GET' });
}

/**
 * MAGI情報取得
 * @returns {Promise<object>} 各MAGIの人格設定やエンドポイント情報
 */
async function getInfo() {
    return brainRequest('/api/magi/info', { method: 'GET' });
}

/**
 * MELCHIORへの個別問い合わせ
 * @param {string} topic - 議題
 * @returns {Promise<object>} MELCHIORの回答
 */
async function queryMelchior(topic) {
    return brainRequest('/api/magi/melchior', {
        method: 'POST',
        body: JSON.stringify({ topic }),
    });
}

/**
 * BALTHASARへの個別問い合わせ
 * @param {string} topic - 議題
 * @returns {Promise<object>} BALTHASARの回答
 */
async function queryBalthasar(topic) {
    return brainRequest('/api/magi/balthasar', {
        method: 'POST',
        body: JSON.stringify({ topic }),
    });
}

/**
 * CASPERへの個別問い合わせ
 * @param {string} topic - 議題
 * @returns {Promise<object>} CASPERの回答
 */
async function queryCasper(topic) {
    return brainRequest('/api/magi/casper', {
        method: 'POST',
        body: JSON.stringify({ topic }),
    });
}

/**
 * 一斉ブロードキャスト（非議論モード）
 * 3体のMAGIに同時に問い合わせ、それぞれの独立した見解を取得
 * @param {string} topic - 議題
 * @returns {Promise<object>} 各MAGIの個別回答
 */
async function broadcast(topic) {
    return brainRequest('/api/magi/broadcast', {
        method: 'POST',
        body: JSON.stringify({ topic }),
    });
}

/**
 * 合議モード（MAGI Discussion）
 * 3体のMAGIが相互に議論を行い、最終的な合意形成を試みる
 * @param {string} topic - 議題
 * @returns {Promise<object>} 議論結果と最終決定
 */
async function discuss(topic) {
    return brainRequest('/api/magi/discuss', {
        method: 'POST',
        body: JSON.stringify({ topic }),
    });
}

/**
 * 履歴取得
 * @returns {Promise<object>} 履歴データ
 */
async function getHistory() {
    return brainRequest('/api/history', { method: 'GET' });
}

/**
 * システムリソース使用状況取得
 * @returns {Promise<object>} システム使用状況
 */
async function getSystemUsage() {
    return brainRequest('/api/system/usage', { method: 'GET' });
}

/**
 * Brain API レスポンスを現在の magiEngine 互換形式に変換
 * @param {object} discussResult - Brain API /api/magi/discuss のレスポンス
 * @returns {object} magiEngine 互換形式のレスポンス
 */
function convertDiscussResponse(discussResult) {
    // Brain API レスポンス形式:
    // {
    //   mode: 'consultation',
    //   final_decision: '条件付き可決',
    //   vote_breakdown: { 'MELCHIOR-1': '可決', ... },
    //   votes: [{ name: 'MELCHIOR-1', decision: '可決', reason: '...' }, ...],
    //   transcript: [{ speaker: '...', text: '...', step: 0, type: '...', timestamp: '...' }, ...]
    // }

    const finalVotes = (discussResult.votes || []).map((vote) => ({
        name: vote.name,
        decision: vote.decision,
        statement: vote.reason || '',
        rawStatement: vote.reason || '',
    }));

    const transcript = (discussResult.transcript || []).map((entry) => ({
        name: entry.speaker,
        text: entry.text,
        internal: entry.text,
        type: entry.type || 'discussion_turn',
        meta: { step: entry.step },
        timestamp: entry.timestamp,
    }));

    const combinedSummary = finalVotes
        .map((vote) => `${vote.name}: ${vote.rawStatement}`)
        .join('\n');

    return {
        transcript,
        finalVotes,
        finalDecision: discussResult.final_decision || '判断保留',
        combinedSummary,
        conversationHistory: '', // Brain APIでは履歴管理はサーバー側
    };
}

/**
 * Brain API レスポンスを broadcast 形式から magiEngine 互換形式に変換
 * @param {object} broadcastResult - Brain API /api/magi/broadcast のレスポンス
 * @returns {object} magiEngine 互換形式のレスポンス
 */
function convertBroadcastResponse(broadcastResult) {
    // Brain API レスポンス形式:
    // {
    //   mode: 'broadcast',
    //   results: [{ name: 'MELCHIOR-1', decision: '可決', reason: '...' }, ...]
    // }

    const finalVotes = (broadcastResult.results || []).map((result) => ({
        name: result.name,
        decision: result.decision,
        statement: result.reason || '',
        rawStatement: result.reason || '',
    }));

    // ブロードキャストモードでは多数決で最終決定を算出
    const decisionCounts = finalVotes.reduce((acc, vote) => {
        acc[vote.decision] = (acc[vote.decision] || 0) + 1;
        return acc;
    }, {});

    let finalDecision = '判断保留';
    const maxCount = Math.max(...Object.values(decisionCounts || { 判断保留: 0 }));
    const candidates = Object.entries(decisionCounts)
        .filter(([, count]) => count === maxCount)
        .map(([decision]) => decision);

    if (candidates.length === 1) {
        finalDecision = candidates[0];
    } else if (candidates.includes('条件付き否決')) {
        finalDecision = '条件付き否決';
    } else if (candidates.includes('条件付き可決')) {
        finalDecision = '条件付き可決';
    } else if (candidates.includes('否決')) {
        finalDecision = '否決';
    } else if (candidates.includes('可決')) {
        finalDecision = '可決';
    }

    const combinedSummary = finalVotes
        .map((vote) => `${vote.name}: ${vote.rawStatement}`)
        .join('\n');

    return {
        transcript: [],
        finalVotes,
        finalDecision,
        combinedSummary,
        conversationHistory: '',
    };
}

module.exports = {
    // 基本設定
    BRAIN_API_URL,

    // ヘルスチェック・情報
    healthCheck,
    getInfo,

    // 個別MAGI問い合わせ
    queryMelchior,
    queryBalthasar,
    queryCasper,

    // 一斉ブロードキャスト
    broadcast,

    // 合議モード
    discuss,

    // 履歴・システム情報
    getHistory,
    getSystemUsage,

    // レスポンス変換
    convertDiscussResponse,
    convertBroadcastResponse,
};
