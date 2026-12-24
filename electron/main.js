'use strict';
/*
 * Keymap Editor デスクトップ版（Electron）
 *  - 画面は index.html / js / css をそのまま使う（ブラウザ版と共通）
 *  - WebHID の許可をアプリ側で自動的に与えるので、キーボードを挿すだけで認識できる
 */
const { app, BrowserWindow, protocol, net, session, dialog, shell, ipcMain } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const SCHEME = 'app';
const ORIGIN = `${SCHEME}://local`;

// ダイアログの文言（画面の言語設定に合わせる）
const TEXT = {
  ja: {
    noneTitle: 'キーボードが見つかりません',
    noneMsg: 'VIA 対応のキーボードが見つかりません',
    noneDetail: 'QMK を VIA 有効（VIA_ENABLE = yes）でビルドしたファームウェアが書き込まれているか、USB ケーブルがデータ通信対応かを確認してください。',
    noneLinux: '\n\nLinux の場合は udev ルールの設定も必要です（README 参照）。',
    pickTitle: 'キーボードの選択',
    pickMsg: '接続するキーボードを選んでください',
    cancel: 'キャンセル',
    serialNoneMsg: 'ZMK のキーボード（シリアルポート）が見つかりません',
    serialNoneDetail: 'ZMK Studio を有効にした（snippet: studio-rpc-usb-uart、CONFIG_ZMK_STUDIO=y）ファームウェアが書き込まれているか、USB ケーブルがデータ通信対応かを確認してください。分割キーボードは左側（セントラル側）を USB で接続します。',
    serialLinux: '\n\nLinux の場合は、ユーザーを dialout（Arch 系は uucp）グループに追加して、ログインし直してください。',
    serialPickMsg: '接続する ZMK キーボードのポートを選んでください',
    bleNoneMsg: 'ZMK のキーボードが Bluetooth で見つかりません',
    bleNoneDetail: 'ZMK Studio を有効にしたファームウェアで、キーボードが PC とペアリング済み・接続中かを確認してください。うまくいかないときは USB で接続してください。',
    blePickMsg: '接続するキーボードを選んでください',
    pairTitle: 'Bluetooth のペアリング',
    pairConfirm: '{name} とペアリングしますか？',
    pairPin: '{name} に表示されている番号が {pin} と同じならペアリングしてください。',
    pair: 'ペアリング',
  },
  en: {
    noneTitle: 'No keyboard found',
    noneMsg: 'No VIA-compatible keyboard was found',
    noneDetail: 'Check that the keyboard runs QMK firmware built with VIA enabled (VIA_ENABLE = yes) and that the USB cable supports data.',
    noneLinux: '\n\nOn Linux you also need a udev rule (see the README).',
    pickTitle: 'Choose a keyboard',
    pickMsg: 'Choose the keyboard to connect',
    cancel: 'Cancel',
    serialNoneMsg: 'No ZMK keyboard (serial port) was found',
    serialNoneDetail: 'Check that the keyboard runs firmware with ZMK Studio enabled (snippet: studio-rpc-usb-uart, CONFIG_ZMK_STUDIO=y) and that the USB cable supports data. For split keyboards, connect the left (central) half.',
    serialLinux: '\n\nOn Linux, add your user to the dialout group (uucp on Arch) and log in again.',
    serialPickMsg: 'Choose the port of the ZMK keyboard',
    bleNoneMsg: 'No ZMK keyboard was found over Bluetooth',
    bleNoneDetail: 'Check that the firmware has ZMK Studio enabled and that the keyboard is paired with and connected to this computer. If it still fails, use USB.',
    blePickMsg: 'Choose the keyboard to connect',
    pairTitle: 'Bluetooth pairing',
    pairConfirm: 'Pair with {name}?',
    pairPin: 'Pair if {name} shows the number {pin}.',
    pair: 'Pair',
  },
};
let lang = 'ja';
const tx = (key, vars = {}) => (TEXT[lang] || TEXT.ja)[key].replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');

// 画面ファイルを app://local/... で配信（file:// だと definitions/ の fetch ができないため）
protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

// 二重起動するとキーボードの取り合いになるので1つに限定
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const w = BrowserWindow.getAllWindows()[0];
    if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
  });
  app.whenReady().then(() => {
    lang = app.getLocale().startsWith('ja') ? 'ja' : 'en';
    ipcMain.on('set-language', (_e, l) => { if (TEXT[l]) lang = l; });
    setupProtocol();
    setupHidPermissions(session.defaultSession);
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
}

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

function setupProtocol() {
  protocol.handle(SCHEME, req => {
    const { pathname } = new URL(req.url);
    const file = path.normalize(path.join(ROOT, decodeURIComponent(pathname)));
    if (!file.startsWith(ROOT + path.sep)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
}

function setupHidPermissions(ses) {
  const ours = origin => typeof origin === 'string' && origin.startsWith(ORIGIN);

  // アプリ自身の画面には権限を与える（WebHID・クリップボードなど）
  ses.setPermissionCheckHandler((_wc, _permission, origin) => ours(origin));
  ses.setPermissionRequestHandler((wc, _permission, callback) => callback(ours(wc.getURL())));

  // 接続済みの HID 機器へのアクセスを常に許可 → getDevices() と connect イベントで自動認識できる
  // （ZMK 用のシリアルポートも同じ。一度選んだキーボードは次回から挿すだけでつながる）
  ses.setDevicePermissionHandler(details => ['hid', 'serial'].includes(details.deviceType) && ours(details.origin));

  // ZMK: 「USB で接続」（navigator.serial.requestPort）のポート選択
  ses.on('select-serial-port', async (event, portList, _wc, callback) => {
    event.preventDefault();
    const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
    // ZMK の既定の USB ID（1D50:615E）を先頭に
    const isZmk = p => /^(0x)?1d50$/i.test(String(p.vendorId || '')) || Number(p.vendorId) === 0x1d50;
    const list = (portList || []).slice().sort((a, b) => isZmk(b) - isZmk(a));
    if (list.length === 0) {
      callback('');
      dialog.showMessageBox(win, {
        type: 'info', title: tx('noneTitle'), message: tx('serialNoneMsg'),
        detail: tx('serialNoneDetail') + (process.platform === 'linux' ? tx('serialLinux') : ''),
      });
      return;
    }
    // ZMK のポートが1つだけならそれを使う。それ以外（他の機器のポートもある）は選んでもらう
    if (isZmk(list[0]) && !(list[1] && isZmk(list[1]))) { callback(list[0].portId); return; }
    const labels = list.map(p => `${p.displayName || p.portName}${p.vendorId ? `  (${p.vendorId}:${p.productId})` : ''}`);
    const { response } = await dialog.showMessageBox(win, {
      type: 'question', title: tx('pickTitle'), message: tx('serialPickMsg'),
      buttons: [...labels, tx('cancel')], cancelId: labels.length,
    });
    callback(response < list.length ? list[response].portId : '');
  });

  // ZMK: Bluetooth のペアリング確認（Windows / Linux）
  if (ses.setBluetoothPairingHandler) {
    ses.setBluetoothPairingHandler(async (details, callback) => {
      const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
      const name = (details.deviceId || 'Keyboard');
      if (details.pairingKind === 'confirm' || details.pairingKind === 'confirmPin') {
        const { response } = await dialog.showMessageBox(win, {
          type: 'question', title: tx('pairTitle'),
          message: details.pairingKind === 'confirm' ? tx('pairConfirm', { name }) : tx('pairPin', { name, pin: details.pin }),
          buttons: [tx('pair'), tx('cancel')], cancelId: 1,
        });
        callback({ confirmed: response === 0 });
      } else {
        callback({ confirmed: false }); // PIN 入力が必要な機器は OS の設定でペアリングしてもらう
      }
    });
  }

  // 「キーボードを接続」ボタン（navigator.hid.requestDevice）の機器選択
  ses.on('select-hid-device', async (event, details, callback) => {
    event.preventDefault();
    const list = details.deviceList || [];
    const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
    if (list.length === 0) {
      callback();
      dialog.showMessageBox(win, {
        type: 'info',
        title: tx('noneTitle'),
        message: tx('noneMsg'),
        detail: tx('noneDetail') + (process.platform === 'linux' ? tx('noneLinux') : ''),
      });
      return;
    }
    if (list.length === 1) { callback(list[0].deviceId); return; }
    const labels = list.map(d => `${d.name || 'Keyboard'}  (${hex(d.vendorId)}:${hex(d.productId)})`);
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      title: tx('pickTitle'),
      message: tx('pickMsg'),
      buttons: [...labels, tx('cancel')],
      cancelId: labels.length,
    });
    callback(response < list.length ? list[response].deviceId : undefined);
  });
}

const hex = n => '0x' + Number(n).toString(16).toUpperCase().padStart(4, '0');

function createWindow() {
  const win = new BrowserWindow({
    width: 1320,
    height: 960,
    minWidth: 900,
    minHeight: 640,
    backgroundColor: '#15171c',
    title: 'Keymap Editor',
    icon: path.join(ROOT, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // Linux の Chromium では Web Bluetooth（ZMK の Bluetooth 接続）が既定でオフのため有効にする
      ...(process.platform === 'linux' ? { enableBlinkFeatures: 'WebBluetooth' } : {}),
    },
  });
  // 外部リンクは既定のブラウザで開く
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(ORIGIN)) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); }
  });
  setupBluetoothChooser(win);
  win.loadURL(`${ORIGIN}/index.html`);
  return win;
}

/*
 * ZMK: 「Bluetooth で接続」（navigator.bluetooth.requestDevice）の機器選択。
 * Electron では見つかった機器が増えるたびにイベントが何度も届くので、少し待ってから1回だけ答える。
 */
function setupBluetoothChooser(win) {
  let pending = null;
  win.webContents.on('select-bluetooth-device', (event, deviceList, callback) => {
    event.preventDefault();
    if (pending && pending.callback !== callback) { pending.callback(''); clearTimeout(pending.timer); pending = null; }
    if (!pending) {
      pending = { callback, list: [] };
      pending.timer = setTimeout(async () => {
        const { callback: cb, list } = pending;
        pending = null;
        if (list.length === 0) {
          cb('');
          dialog.showMessageBox(win, { type: 'info', title: tx('noneTitle'), message: tx('bleNoneMsg'), detail: tx('bleNoneDetail') });
          return;
        }
        if (list.length === 1) { cb(list[0].deviceId); return; }
        const labels = list.map(d => d.deviceName || d.deviceId);
        const { response } = await dialog.showMessageBox(win, {
          type: 'question', title: tx('pickTitle'), message: tx('blePickMsg'),
          buttons: [...labels, tx('cancel')], cancelId: labels.length,
        });
        cb(response < list.length ? list[response].deviceId : '');
      }, 4000);
    }
    pending.list = deviceList || [];
  });
}
