// main.js — 安全な基本形（winのスコープ修正、DevTools起動、未処理Promise捕捉）

const { app, BrowserWindow } = require('electron');
const path = require('path');

let win; // ← 関数外に保持してガベージコレクションで落ちないようにする

function createWindow() {
  win = new BrowserWindow({
    width: 1300,
    height: 800,
    show: true,                  // 必要なら初期非表示→ready-to-showでshow()に
    webPreferences: {
      // 開発中はこのままでもOK。運用は contextIsolation: true + preload 推奨
      nodeIntegration: true,
      contextIsolation: false,
      // preload: path.join(__dirname, 'preload.js'),
    },
  });

  // あなたのUIの読み込み先に合わせる（例：Express 3000番）
  win.loadURL('http://localhost:3000');

  // ★ここでwinに対して呼ぶ（スコープが正しいのでエラーにならない）
  win.webContents.openDevTools({ mode: 'detach' }); // 好みで 'right', 'undocked' など

  // ウィンドウが閉じられたら参照を破棄
  win.on('closed', () => {
    win = null;
  });
}

// Electronの初期化完了後にウィンドウを作る
app.whenReady().then(createWindow).catch(err => {
  console.error('app.whenReady() error:', err);
});

// すべてのウィンドウが閉じられたときの終了挙動
app.on('window-all-closed', () => {
  // macOSは一般にウィンドウが無くてもアプリ継続。Win/Linuxは終了
  if (process.platform !== 'darwin') app.quit();
});

// macOS: Dockアイコンから再アクティブ時にウィンドウが無ければ作る
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

// Nodeの未処理Promise拒否をログ化（デフォだと将来プロセス終了要因になり得る）
process.on('unhandledRejection', (reason) => {
  console.error('UNHANDLED REJECTION:', reason);
});
