/**
 * MAGI System Frontend Server
 * Version: 2.0.0-alpha (MAGI-DEV.md準拠フロントエンド版)
 * 
 * このサーバーはElectronアプリの静的ファイルを提供するのみです。
 * LLM処理は外部のMAGI Brain API (192.168.2.83:3000) が担当します。
 */

require('dotenv').config();
const express = require('express');
const http = require('http');
const path = require('path');
const electron = require('electron');
const { spawn } = require('child_process');

const PORT = parseInt(process.env.PORT, 10) || 3000;
const MAGI_API_URL = process.env.MAGI_API_URL || 'http://192.168.2.83:3000';

// --- Express Server Setup ---
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname)));

// メインページ
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// クライアント設定を送信（MAGI API URLを含む）
app.get('/config', (req, res) => {
  res.json({
    magiApiUrl: MAGI_API_URL,
    screensaverTimeout: parseInt(process.env.SCREENSAVER_TIMEOUT, 10) || 600
  });
});

const server = http.createServer(app);

// --- Server and Application Startup ---
server.listen(PORT, () => {
  console.log('=================================');
  console.log('MAGI System Frontend Server');
  console.log('Version: 2.0.0-alpha');
  console.log('=================================');
  console.log(`Local Server: http://localhost:${PORT}`);
  console.log(`MAGI API URL: ${MAGI_API_URL}`);
  console.log('=================================');
  console.log('Starting Electron app...');

  const electronProcess = spawn(electron, ['.'], { stdio: 'inherit' });
  electronProcess.on('close', (code) => {
    console.log(`Electron process exited with code ${code}`);
    process.exit();
  });
});
