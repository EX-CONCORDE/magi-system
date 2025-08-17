const { app, BrowserWindow } = require('electron');

// アプリケーションのライフサイクルを管理
function createWindow() {
    // ブラウザウィンドウを作成
    const mainWindow = new BrowserWindow({
        width: 1300, // ★幅を1200から1300に拡大
        height: 750,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false
        },
        backgroundColor: '#000000',
        resizable: false,
    });

    // サーバーが動作しているURLを読み込む
    mainWindow.loadURL('http://localhost:3000');
}

// このメソッドは、Electronの初期化が完了し、
// ブラウザウィンドウを作成する準備ができたときに呼び出されます。
app.whenReady().then(() => {
    createWindow();

    app.on('activate', () => {
        // macOSで、ドックアイコンがクリックされ、他のウィンドウが開いていない場合にウィンドウを再作成する
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

// macOS以外では、全ウィンドウが閉じたらアプリを終了する
app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});