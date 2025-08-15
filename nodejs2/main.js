const { app, BrowserWindow } = require('electron');
const path = require('path');

function createWindow () {
  const win = new BrowserWindow({
    width: 1180,
    height: 780,
    useContentSize: true,
    backgroundColor: '#0e0e10',
    autoHideMenuBar: true,
    webPreferences: {
      // 既存UIの挙動維持のためにシンプル構成（必要に応じて強化可能）
      nodeIntegration: false,
      contextIsolation: true
      // preload: path.join(__dirname, 'preload.js')
    }
  });
  win.loadURL('http://localhost:3000');
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
