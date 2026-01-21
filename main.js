/**
 * MAGI System Electron Main Process
 * Version: 2.1.0-alpha
 */
const { app, BrowserWindow } = require('electron');
const path = require('path');
require('dotenv').config();

let win = null;

// POETとSTART_URLを環境変数から取得（整合性を保つ）
const PORT = parseInt(process.env.PORT, 10) || 8080;
const START_URL = process.env.START_URL || `http://localhost:${PORT}`;

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    backgroundColor: '#000000',
    show: true, // すぐ表示（ready-to-show待ち不要なら true のまま）
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // 自動起動を止めるため devtools は許可のまま(=F12等で手動OK)。
      // 完全に使わせたくない場合は false にしてください。
      devTools: true
    }
  });

  win.loadURL(START_URL);

  // ★ 自動で DevTools を開かない（従来の openDevTools() 呼び出しは削除）
  // もし一時的に起動したい場合だけ、環境変数で明示的に有効化:
  if (process.env.OPEN_DEVTOOLS === '1') {
    win.webContents.openDevTools({ mode: 'detach' });
  }

  win.on('closed', () => {
    win = null;
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  // macOS 以外は全ウィンドウが閉じたら終了
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  // macOS: Dock クリックで再生成
  if (win === null) createWindow();
});
