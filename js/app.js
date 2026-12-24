'use strict';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const t = (key, vars) => I18N.t(key, vars);
const U = 56; // 1u のピクセル数
const hex4 = n => '0x' + n.toString(16).toUpperCase().padStart(4, '0');
const IS_DESKTOP = !!(window.desktop && window.desktop.isDesktop);
const devKey = (vid, pid) => `${hex4(vid)}:${hex4(pid)}`;
const escapeHtml = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const state = {
  dev: null,          // ViaDevice | MockDevice
  proto: 0,
  def: null,          // 配列定義 (VIA JSON)
  keys: [],           // KLE 解析結果
  rows: 0, cols: 0, layers: 0,
  layer: 0,
  keymap: null,       // Uint16Array [layer][row][col]
  sel: null,          // { row, col }
  options: {},        // レイアウトオプション選択
  tester: false,
  pressed: new Set(),
  tested: new Set(),
  tab: 'basic',
  vial: null,         // Vial ファームウェアなら { protocol, uid }
  defSource: '',      // 配列定義の入手元: 'vial' | 'saved' | 'demo' | 'zmk'
  zmk: null,          // ZMK Studio のキーボードなら ZmkDevice（dev と同じもの）
};

/* ================= 設定（言語・背景など） ================= */
const WALLPAPERS = ['default', 'cute', 'gears', 'mech', 'custom'];
const settings = Object.assign(
  { wallpaper: 'default', dim: 0.25, advance: false },
  (() => { try { return JSON.parse(localStorage.getItem('kmsettings') || '{}'); } catch (_) { return {}; } })(),
);
function saveSettings() {
  try { localStorage.setItem('kmsettings', JSON.stringify(settings)); } catch (_) {}
}
const customImage = () => { try { return localStorage.getItem('kmwallpaper'); } catch (_) { return null; } };

function applyWallpaper() {
  let wp = WALLPAPERS.includes(settings.wallpaper) ? settings.wallpaper : 'default';
  const img = wp === 'custom' ? customImage() : null;
  if (wp === 'custom' && !img) wp = 'default';
  const root = document.documentElement;
  root.dataset.theme = wp;
  const layer = $('#wallpaper');
  layer.style.backgroundImage = wp === 'default' ? '' : `url("${img || `assets/wallpapers/${wp}.svg`}")`;
  root.classList.toggle('has-wall', wp !== 'default');
  $('#wallDim').style.opacity = wp === 'default' ? 0 : settings.dim;
}

/** 選んだ画像を 1920×1080（16:9）に切り抜いて保存する */
async function setCustomImage(file) {
  try {
    const url = URL.createObjectURL(file);
    const img = new Image();
    await new Promise((ok, ng) => { img.onload = ok; img.onerror = () => ng(new Error(file.name)); img.src = url; });
    URL.revokeObjectURL(url);
    const W = 1920, H = 1080;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const s = Math.max(W / img.naturalWidth, H / img.naturalHeight);
    const w = img.naturalWidth * s, h = img.naturalHeight * s;
    const g = cv.getContext('2d');
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
    let saved = false;
    for (const q of [0.85, 0.72, 0.6, 0.45]) {
      try { localStorage.setItem('kmwallpaper', cv.toDataURL('image/jpeg', q)); saved = true; break; } catch (_) { /* 容量不足 → 画質を下げて再挑戦 */ }
    }
    if (!saved) { toast(t('err.imageSave'), true); return; }
    settings.wallpaper = 'custom';
    saveSettings();
    applyWallpaper();
    renderSettings();
    toast(t('imageSet'));
  } catch (e) {
    toast(t('err.image', { msg: e.message }), true);
  }
}

function setLanguage(l) {
  I18N.setLang(l);
  applyTexts();
}

/** 言語を切り替えたときなどに、画面の文言をすべて描き直す */
function applyTexts() {
  KC.setLang(I18N.lang);
  I18N.apply();
  const hasHid = 'hid' in navigator;
  $('#hidSupport').innerHTML = hasHid ? t(IS_DESKTOP ? 'hid.desktop' : 'hid.browser') : t('hid.unsupported');
  $('#stepConnect').innerHTML = t(IS_DESKTOP && hasHid ? 'welcome.step2Desktop' : 'welcome.step2');
  $('#zmkSupport').textContent = ZMK.hasSerial() || ZMK.hasBluetooth()
    ? t(IS_DESKTOP ? 'zmk.support.desktop' : 'zmk.support.browser')
    : t('zmk.support.none');
  $('#btnZmk').title = t('zmk.btnTitle');
  closePicker();
  setStatus();
  if (state.dev && state.def) renderAll();
  if ($('#setDialog').open) renderSettings();
}

function renderSettings() {
  const sel = $('#setLang');
  sel.innerHTML = '';
  for (const [id, name] of I18N.LANGS) sel.add(new Option(name, id));
  sel.value = I18N.lang;

  const grid = $('#wpGrid');
  grid.innerHTML = '';
  const img = customImage();
  const current = settings.wallpaper === 'custom' && !img ? 'default' : settings.wallpaper;
  for (const wp of WALLPAPERS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'wp-card' + (wp === current ? ' active' : '');
    b.dataset.wp = wp;
    const th = document.createElement('div');
    th.className = 'wp-thumb wp-thumb-' + wp;
    if (wp === 'custom') {
      if (img) th.style.backgroundImage = `url("${img}")`;
      else th.textContent = '＋';
    } else if (wp !== 'default') th.style.backgroundImage = `url("assets/wallpapers/${wp}.svg")`;
    const name = document.createElement('span');
    name.textContent = t('wp.' + wp);
    b.append(th, name);
    b.onclick = () => {
      if (wp === 'custom' && !customImage()) { $('#imageInput').click(); return; }
      settings.wallpaper = wp;
      saveSettings(); applyWallpaper(); renderSettings();
    };
    grid.appendChild(b);
  }
  $('#wpRemove').disabled = !img;
  $('#setDim').value = settings.dim;
  $('#setDim').disabled = current === 'default';
  $('#setAdvance').checked = !!settings.advance;
}

/* ================= 表示用 ================= */
/** キーコードの表示情報（配列定義に customKeycodes があれば、その名前を使う） */
function describe(code) {
  if (state.zmk && code >= ZMK.RAW_BASE) {
    return state.zmk.describeRaw(code) || { expr: hex4(code), main: hex4(code), sub: '', kind: 'unknown' };
  }
  const ck = state.def && Array.isArray(state.def.customKeycodes) ? state.def.customKeycodes : null;
  if (ck && code >= 0x7e00 && code < 0x7e00 + ck.length) {
    const c = ck[code - 0x7e00] || {};
    return { expr: `QK_KB_${code - 0x7e00}`, main: c.shortName || c.name || `KB ${code - 0x7e00}`, sub: 'Custom', kind: 'special', title: c.title || c.name };
  }
  return KC.describe(code);
}

const idx = (l, r, c) => (l * state.rows + r) * state.cols + c;
const codeAt = (r, c, l = state.layer) => state.keymap[idx(l, r, c)];

/** キートップ風の小さな表示（インスペクターやプレビュー用） */
function miniCap(code, extraClass = '') {
  const d = describe(code);
  const el = document.createElement('div');
  el.className = `mini-cap k-${d.kind} ${extraClass}`;
  const main = document.createElement('div');
  main.className = 'main';
  main.textContent = d.main || '✕';
  el.appendChild(main);
  if (d.sub) {
    const sub = document.createElement('div');
    sub.className = 'sub';
    sub.textContent = d.sub;
    el.appendChild(sub);
  }
  return el;
}

/* ================= 共通 UI ================= */
let toastTimer;
function toast(msg, isError = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.toggle('error', isError);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), Math.max(isError ? 5000 : 1800, msg.length * (I18N.lang === 'ja' ? 90 : 45))); // 長い説明は長めに
}
function progress(p, text) {
  const el = $('#progress');
  if (p == null) { el.hidden = true; return; }
  el.hidden = false;
  $('#progressBar').style.width = Math.round(p * 100) + '%';
  $('#progressText').textContent = text || '';
}
function setStatus() {
  const d = state.dev;
  $('#statusDot').className = 'dot' + (d ? (d.isMock ? ' demo' : ' on') : '');
  $('#deviceName').textContent = d ? (state.def && state.def.name) || d.name : t('notConnected');
  $('#deviceMeta').textContent = d && state.def && state.zmk
    ? t('status.metaZmk', { via: state.zmk.t.label, layers: state.layers, keys: state.keys.length })
    : d && state.def
    ? t('status.meta', {
      id: devKey(d.vendorId, d.productId),
      proto: state.vial ? `Vial v${state.vial.protocol}` : `VIA v${state.proto}`,
      builtin: state.defSource === 'vial' ? t('status.builtin') : '',
      layers: state.layers, rows: state.rows, cols: state.cols,
    })
    : '';
  $('#welcome').hidden = !!(d && state.def);
  $('#editor').hidden = !(d && state.def);
  $('#testerToggle').hidden = !!state.zmk; // ZMK Studio には押したキーを読む機能がない
  // ZMK では配列はキーボードから読むので配列定義ファイルは使わない。keymap.c も QMK 用
  for (const a of ['loadDef', 'forgetDef', 'exportC']) $(`#menuList [data-action="${a}"]`).hidden = !!state.zmk;
}

/* ================= 接続・認識 ================= */
async function requestDevice() {
  if (!('hid' in navigator)) { toast(t('err.noWebHID'), true); return; }
  try {
    const list = await navigator.hid.requestDevice({ filters: [{ usagePage: VIA.USAGE_PAGE, usage: VIA.USAGE }] });
    if (list.length) await connect(new ViaDevice(list[0]));
  } catch (e) {
    toast(t('err.connect', { msg: e.message }), true);
  }
}

async function connect(dev) {
  if (dev.isZmk) return connectZmk(dev);
  await disconnect(true);
  try {
    await dev.open();
    state.dev = dev;
    state.proto = await dev.getProtocolVersion();
    state.vial = await dev.getVialInfo();
    if (state.vial ? state.vial.protocol < 6 : (state.proto < 12 && !dev.isMock)) {
      toast(t('warn.oldProto', { proto: state.vial ? `Vial v${state.vial.protocol}` : `VIA v${state.proto}` }), true);
    }
    let def = null;
    if (dev.isMock) { def = DEMO_DEFINITION; state.defSource = 'demo'; }
    // Vial: キーボード自身が持っている配列定義を読み出す（初めて挿した機種でもそのまま表示できる）
    if (!def && state.vial) {
      try {
        progress(0, t('progress.vialDef'));
        def = validateDefinition(await dev.readVialDefinition(p => progress(p, t('progress.vialDef'))));
        state.defSource = 'vial';
      } catch (e) {
        console.error(e);
        toast(t('err.vialDef', { msg: e.message }), true);
      } finally { progress(null); }
    }
    if (!def) { def = await findDefinition(dev.vendorId, dev.productId); if (def) state.defSource = 'saved'; }
    if (!def) { def = await askDefinition(dev); if (def) state.defSource = 'saved'; }
    if (!def) { await disconnect(); return; }
    await loadDefinition(def);
  } catch (e) {
    console.error(e);
    toast(t('err.comm', { msg: e.message }), true);
    await disconnect();
  }
}

/* ---- ZMK（XIAO BLE など）: ZMK Studio で接続 ---- */
let zmkAuto = Promise.resolve(); // 自動認識でポートを開いている間の順番待ち（同時に2つ開かないように）

async function requestZmk(kind) {
  if (kind === 'usb' && !ZMK.hasSerial()) { toast(t('zmk.noSerial'), true); return; }
  if (kind === 'ble' && !ZMK.hasBluetooth()) { toast(t('zmk.noBluetooth'), true); return; }
  let dev;
  const t0 = performance.now();
  try {
    // デスクトップ版の Bluetooth は、見つかるまで画面に何も出ないので、探していることを示す
    if (kind === 'ble' && IS_DESKTOP) progress(0, t('zmk.searching'));
    dev = kind === 'ble' ? await ZMK.requestBluetooth() : await ZMK.requestSerial();
  } catch (e) {
    if (e && e.name === 'NotFoundError') {
      // 選択画面でキャンセルしたときは、何も表示しない。Bluetooth がない・オフのときも同じ種類のエラーになるので見分ける
      // （デスクトップ版でオフのときは、選択画面が出ないまま、すぐに「キャンセル」が返る）
      const cancelled = /cancel/i.test(e.message) && !(IS_DESKTOP && performance.now() - t0 < 500);
      if (kind === 'ble' && !cancelled) showZmkHelp('ble', Object.assign(e, { bleOff: true }));
      return;
    }
    toast(t('err.connect', { msg: e.message }), true);
    return;
  } finally { progress(null); }
  await zmkAuto;
  if (state.zmk && dev.t.port && state.zmk.t.port === dev.t.port) return; // 待っている間に自動でつながった
  await connect(dev);
}

async function connectZmk(dev) {
  if (await openZmk(dev)) await startZmk(dev);
}

/** 挿してある ZMK のポートを順に試す（ログ用など、Studio 以外のポートが混ざっていることがある） */
function autoConnectZmk(ports) {
  zmkAuto = zmkAuto.then(async () => {
    for (const port of ports) {
      if (state.dev && !state.dev.isMock) return;
      const dev = ZMK.fromPort(port);
      if (await openZmk(dev, true)) { startZmk(dev); return; }
    }
  }).catch(e => console.warn(e));
  return zmkAuto;
}

/** 通信を開き、ZMK Studio の応答があるか確かめる。auto（自動認識）のときは、だめでも何も表示しない */
async function openZmk(dev, auto = false) {
  if (!auto) await disconnect(true);
  try {
    if (!auto) progress(0, t('zmk.connecting'));
    await dev.open();
    if (auto && state.dev && !state.dev.isMock) throw new Error('busy'); // 試している間に、別のキーボードにつながった
  } catch (e) {
    try { await dev.close(); } catch (_) {} // 開いたポートを閉じておく
    if (auto) { console.info('ZMK Studio:', e.message); return false; }
    progress(null);
    console.warn(e);
    showZmkHelp(dev.t.kind, e);
    return false;
  }
  if (!auto) progress(null);
  await disconnect(true); // デモを表示していたら閉じる
  return true;
}

async function startZmk(dev) {
  const here = () => state.dev === dev; // 待っている間に切断・別のキーボードへの接続がなかったか
  Object.assign(state, { dev, zmk: dev, proto: 0, vial: null });
  dev.onDisconnect = () => {
    if (!here()) return;
    progress(null);
    disconnect(true);
    toast(t('unplugged', { name: dev.name }));
  };
  dev.onSaveError = async e => {
    if (e.locked && here()) { // 保存の前にロックされた → 解除してもらってから保存し直す
      try { await zmkRetry(() => dev.flushSave()); return; } catch (e2) { e = e2; }
    }
    toast(t('zmk.saveError', { msg: e.message }), true);
  };
  dev.onNotify = (type, v) => { if (type === 'lock' && v && unlockSession && unlockSession.zmk) closeUnlock(true); };
  try {
    if (!(await dev.isUnlocked()) && !(await zmkUnlock())) { if (here()) await disconnect(true); return; }
    if (!here()) return;
    progress(0, t('zmk.loading'));
    const def = await zmkRetry(() => dev.load(p => progress(p, t('zmk.loading'))));
    progress(null);
    if (!here()) return;
    state.defSource = 'zmk';
    if (dev.t.kind === 'usb') { try { localStorage.setItem('kmzmkport', devKey(dev.vendorId, dev.productId)); } catch (_) {} }
    await loadDefinition(def);
  } catch (e) {
    if (!here()) return;
    console.error(e);
    progress(null);
    toast(t('err.comm', { msg: e.message }), true);
    await disconnect(true);
  }
}

/** ZMK につながらなかったときに、確認することを並べて見せる */
function showZmkHelp(kind, e) {
  $('#zmkHelpMsg').textContent = e.busy || e.noStudio ? e.message
    : e.bleOff ? t('zmk.bleOff')
    : e.noResponse ? t(kind === 'ble' ? 'zmk.help.silentBle' : 'zmk.help.silentUsb') : t('err.connect', { msg: e.message });
  const ul = $('#zmkHelpList');
  ul.innerHTML = '';
  for (const line of t(e.busy ? 'zmk.help.busy' : e.bleOff ? 'zmk.help.bleOff' : kind === 'ble' ? 'zmk.help.ble' : 'zmk.help.usb').split('\n')) {
    const li = document.createElement('li');
    li.textContent = line;
    ul.appendChild(li);
  }
  const dlg = $('#zmkHelp');
  $('#zmkHelpRetry').onclick = () => { dlg.close(); requestZmk(kind); };
  if (!dlg.open) dlg.showModal();
}

/** ZMK のロック解除: キーマップに割り当てた &studio_unlock のキーが押されるのを待つ */
function zmkUnlock() {
  if (unlockSession) return unlockSession.promise;
  const dev = state.zmk;
  $('#unlockWhy').textContent = t('zmk.unlockWhy');
  $('#unlockBody').innerHTML = t('zmk.unlockBody');
  $('#unlockKeys').textContent = '';
  $('#unlockState').textContent = t('zmk.unlockWait');
  $('.unlock-progress').classList.add('waiting');
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  unlockSession = { promise, resolve, active: true, zmk: true };
  $('#unlockDialog').show();
  (async () => {
    const s = unlockSession;
    while (s.active) {
      await sleep(800);
      if (!s.active) break;
      try { if (await dev.isUnlocked()) { closeUnlock(true); toast(t('unlock.done')); } } catch (_) { /* 応答待ち */ }
    }
  })();
  return promise;
}

async function disconnect(silent) {
  stopTester();
  closePicker();
  const dev = state.dev;
  if (dev && dev.isZmk && dev.hasUnsaved()) { // ZMK: 保存待ちの変更があれば、切る前に保存する
    try { await dev.flushSave(); } catch (e) { toast(t('zmk.saveError', { msg: e.message }), true); }
  }
  if (dev) { try { await dev.close(); } catch (_) {} }
  if (state.dev !== dev) return; // 閉じている間に、別のキーボードにつながった
  closeUnlock(false);
  Object.assign(state, { dev: null, def: null, keymap: null, sel: null, layer: 0, keys: [], vial: null, defSource: '', zmk: null });
  state.tested.clear();
  setStatus();
  if (!silent) toast(t('disconnected'));
}

/** 保存済み → definitions/ フォルダ の順に配列定義を探す */
async function findDefinition(vid, pid) {
  const key = devKey(vid, pid);
  const saved = localStorage.getItem('kmdef:' + key);
  if (saved) { try { return JSON.parse(saved); } catch (_) {} }
  try {
    const index = await (await fetch('definitions/index.json', { cache: 'no-store' })).json();
    const file = index[key] || index[key.toLowerCase()];
    if (file) return await (await fetch('definitions/' + file, { cache: 'no-store' })).json();
  } catch (_) { /* file:// で開いた場合など */ }
  return null;
}

function validateDefinition(def) {
  if (!def || !def.matrix || !def.layouts || !Array.isArray(def.layouts.keymap)) throw new Error(t('err.notVia'));
  const keys = KLE.parse(def.layouts.keymap);
  if (!keys.length) throw new Error(t('err.noKeys'));
  return def;
}

function saveDefinition(def) {
  const d = state.dev;
  if (d && !d.isMock) localStorage.setItem('kmdef:' + devKey(d.vendorId, d.productId), JSON.stringify(def));
}

/** 定義ファイルの読み込みダイアログ（Promise で定義 or null を返す） */
function askDefinition(dev) {
  const dlg = $('#defDialog');
  $('#defDevice').textContent = t('def.device', { name: dev.name, id: devKey(dev.vendorId, dev.productId) });
  return new Promise(resolve => {
    let done = false;
    const finish = def => {
      if (done) return;
      done = true;
      cleanup();
      if (dlg.open) dlg.close();
      resolve(def);
    };
    const useText = text => {
      try {
        const def = validateDefinition(JSON.parse(text));
        const vid = parseInt(def.vendorId, 16), pid = parseInt(def.productId, 16);
        if (def.vendorId && (vid !== dev.vendorId || pid !== dev.productId)) {
          if (!confirm(t('def.idMismatch', { id: `${def.vendorId}:${def.productId}` }))) return;
        }
        saveDefinition(def);
        finish(def);
      } catch (e) { toast(t('err.load', { msg: e.message }), true); }
    };
    const onPick = () => pickFile().then(txt => txt && useText(txt));
    const drop = $('#defDrop');
    const onOver = e => { e.preventDefault(); drop.classList.add('over'); };
    const onLeave = () => drop.classList.remove('over');
    const onDrop = async e => {
      e.preventDefault(); onLeave();
      const f = e.dataTransfer.files[0];
      if (f) useText(await f.text());
    };
    const onGrid = () => {
      const rows = +$('#gridRows').value, cols = +$('#gridCols').value;
      if (!(rows > 0 && cols > 0)) return;
      const def = {
        name: t('def.gridName', { name: dev.name }),
        vendorId: hex4(dev.vendorId), productId: hex4(dev.productId),
        matrix: { rows, cols }, layouts: { keymap: KLE.grid(rows, cols) },
      };
      saveDefinition(def);
      finish(def);
    };
    const onClose = () => finish(null);
    $('#defPick').addEventListener('click', onPick);
    drop.addEventListener('dragover', onOver);
    drop.addEventListener('dragleave', onLeave);
    drop.addEventListener('drop', onDrop);
    $('#gridMake').addEventListener('click', onGrid);
    dlg.addEventListener('close', onClose);
    function cleanup() {
      $('#defPick').removeEventListener('click', onPick);
      drop.removeEventListener('dragover', onOver);
      drop.removeEventListener('dragleave', onLeave);
      drop.removeEventListener('drop', onDrop);
      $('#gridMake').removeEventListener('click', onGrid);
      dlg.removeEventListener('close', onClose);
    }
    dlg.showModal();
  });
}

async function loadDefinition(def) {
  state.def = def;
  state.rows = def.matrix.rows;
  state.cols = def.matrix.cols;
  state.keys = def.keys || KLE.parse(def.layouts.keymap);
  state.layers = await state.dev.getLayerCount();
  state.layer = Math.min(state.layer, state.layers - 1);
  const optKey = 'kmopt:' + devKey(state.dev.vendorId, state.dev.productId);
  state.options = JSON.parse(localStorage.getItem(optKey) || '{}');
  progress(0, t('progress.keymap'));
  try {
    state.keymap = await state.dev.readKeymap(state.layers, state.rows, state.cols, p => progress(p, t('progress.keymap')));
  } finally { progress(null); }
  state.sel = null;
  setStatus();
  renderAll();
  const name = def.name || state.dev.name;
  toast(t(state.defSource === 'vial' ? 'recognizedVial' : state.defSource === 'zmk' ? 'recognizedZmk' : 'recognized', { name }));
}

/* ================= 描画 ================= */
function renderAll() {
  renderLayerTabs();
  renderLayoutOptions();
  renderKeyboard();
  renderInspector();
  renderPalette();
}

function renderLayerTabs() {
  const el = $('#layerTabs');
  el.innerHTML = '';
  for (let l = 0; l < state.layers; l++) {
    const b = document.createElement('button');
    const zl = state.zmk && state.zmk.layers[l];
    b.textContent = zl && zl.name ? `${l}: ${zl.name}` : `Layer ${l}`;
    b.className = l === state.layer ? 'active' : '';
    b.onclick = () => { state.layer = l; renderLayerTabs(); renderKeyboard(); renderInspector(); syncBuilderFromSelection(); };
    el.appendChild(b);
  }
}

function renderLayoutOptions() {
  const el = $('#layoutOptions');
  el.innerHTML = '';
  if (state.zmk) {
    const z = state.zmk;
    if (z.layouts.length < 2) return;
    const label = document.createElement('label');
    label.append(t('zmk.layout') + ' ');
    const sel = document.createElement('select');
    sel.id = 'zmkLayout';
    z.layouts.forEach((l, i) => sel.add(new Option(l.name || `#${i}`, i)));
    sel.value = z.activeLayout;
    sel.onchange = () => switchZmkLayout(+sel.value);
    label.append(sel);
    el.appendChild(label);
    return;
  }
  const labels = (state.def.layouts && state.def.layouts.labels) || [];
  labels.forEach((lab, g) => {
    const label = document.createElement('label');
    if (Array.isArray(lab)) {
      const [name, ...choices] = lab;
      label.append(name + ' ');
      const sel = document.createElement('select');
      choices.forEach((c, i) => sel.add(new Option(c, i)));
      sel.value = state.options[g] || 0;
      sel.onchange = () => setOption(g, +sel.value);
      label.append(sel);
    } else {
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !!state.options[g];
      cb.onchange = () => setOption(g, cb.checked ? 1 : 0);
      label.append(cb, ' ' + lab);
    }
    el.appendChild(label);
  });
}
async function switchZmkLayout(i) {
  try {
    const def = await zmkRetry(() => state.zmk.setActiveLayout(i));
    state.def = def;
    state.keys = def.keys;
    state.cols = def.matrix.cols;
    state.keymap = await state.zmk.readKeymap(state.layers, state.rows, state.cols);
    state.sel = null;
    setStatus();
    renderAll();
  } catch (e) { toast(t('err.generic', { msg: e.message }), true); renderLayoutOptions(); }
}

function setOption(g, v) {
  state.options[g] = v;
  localStorage.setItem('kmopt:' + devKey(state.dev.vendorId, state.dev.productId), JSON.stringify(state.options));
  renderKeyboard();
}

function visibleKeys() {
  return KLE.visibleKeys(state.keys, state.options)
    .filter(k => k.row < state.rows && k.col < state.cols);
}

function renderKeyboard() {
  const kb = $('#kb');
  kb.innerHTML = '';
  kb.classList.toggle('has-sel', !!state.sel);
  const keys = visibleKeys();
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const k of keys) for (const [x, y] of KLE.corners(k)) {
    minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  kb.style.width = (maxX - minX) * U + 'px';
  kb.style.height = (maxY - minY) * U + 'px';

  for (const k of keys) {
    const code = codeAt(k.row, k.col);
    const d = describe(code);
    const el = document.createElement('div');
    const pos = `${k.row},${k.col}`;
    el.className = `key k-${d.kind}`;
    if (state.sel && state.sel.row === k.row && state.sel.col === k.col) el.classList.add('selected');
    if (state.pressed.has(pos)) el.classList.add('pressed');
    if (state.tester && state.tested.has(pos)) el.classList.add('tested');
    el.dataset.pos = pos;
    el.dataset.badge = t('selected');
    Object.assign(el.style, {
      left: (k.x - minX) * U + 'px', top: (k.y - minY) * U + 'px',
      width: k.w * U + 'px', height: k.h * U + 'px',
    });
    if (k.r) {
      el.style.transformOrigin = `${(k.rx - k.x) * U}px ${(k.ry - k.y) * U}px`;
      el.style.transform = `rotate(${k.r}deg)`;
    }
    const cap = document.createElement('div');
    cap.className = 'cap';
    const main = document.createElement('div');
    main.className = 'main';
    const len = Math.max(...d.main.split('\n').map(s => s.length));
    if (len > 7 * k.w) main.classList.add('tiny');
    else if (len > 4 * k.w) main.classList.add('small');
    main.textContent = d.main;
    cap.appendChild(main);
    if (d.sub) {
      const sub = document.createElement('div');
      sub.className = 'sub';
      sub.textContent = d.sub;
      cap.appendChild(sub);
    }
    el.title = `${d.expr}\n${state.zmk ? `#${k.col}` : t('key.title', { row: k.row, col: k.col })}`;
    el.appendChild(cap);

    el.addEventListener('click', () => select(k.row, k.col));
    el.draggable = true;
    el.addEventListener('dragstart', e => {
      e.dataTransfer.setData('text/x-key', pos);
      e.dataTransfer.effectAllowed = 'move';
    });
    el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('drop-over'); });
    el.addEventListener('dragleave', () => el.classList.remove('drop-over'));
    el.addEventListener('drop', e => {
      e.preventDefault();
      el.classList.remove('drop-over');
      const kc = e.dataTransfer.getData('text/x-kc');
      const from = e.dataTransfer.getData('text/x-key');
      if (kc !== '') { select(k.row, k.col); assign(k.row, k.col, +kc); }
      else if (from && from !== pos) {
        const [fr, fc] = from.split(',').map(Number);
        swap(fr, fc, k.row, k.col);
      }
    });
    kb.appendChild(el);
  }
}

function select(row, col) {
  state.sel = row == null ? null : { row, col };
  $$('.key.selected').forEach(e => e.classList.remove('selected'));
  if (state.sel) { const el = $(`.key[data-pos="${row},${col}"]`); el && el.classList.add('selected'); }
  $('#kb').classList.toggle('has-sel', !!state.sel);
  renderInspector();
  syncBuilderFromSelection();
}

function selectNext() {
  if (!state.sel) return;
  const keys = visibleKeys().slice().sort((a, b) => (a.line - b.line) || (a.x - b.x));
  const i = keys.findIndex(k => k.row === state.sel.row && k.col === state.sel.col);
  const n = keys[i + 1];
  if (n) select(n.row, n.col);
}

function renderInspector() {
  const has = !!state.sel;
  ['#inspExpr', '#inspApply', '#inspTrns', '#inspNone'].forEach(s => { $(s).disabled = !has; });
  const input = $('#inspExpr');
  input.classList.remove('error');
  const hint = $('#inspHint');
  hint.classList.remove('error');
  hint.textContent = t('insp.hint');
  const capBox = $('#inspCap');
  capBox.innerHTML = '';
  $('#inspector').classList.toggle('active', has);
  if (!has) { $('#inspPos').textContent = t('insp.none'); input.value = ''; return; }
  const code = codeAt(state.sel.row, state.sel.col);
  const d = describe(code);
  capBox.appendChild(miniCap(code, 'insp-mini'));
  const pos = state.zmk ? t('zmk.pos', { layer: state.layer, n: state.sel.col }) : t('insp.pos', { layer: state.layer, row: state.sel.row, col: state.sel.col });
  const raw = state.zmk && code >= ZMK.RAW_BASE ? state.zmk.raw[code - ZMK.RAW_BASE] : null;
  $('#inspPos').innerHTML = `<span class="sel-badge">${escapeHtml(t('selected'))}</span> ${escapeHtml(pos)}<br>`
    + `<b>${escapeHtml(d.main.replace('\n', ' ') || t('insp.empty'))}</b> <span class="muted">${raw ? escapeHtml(d.title || '') : hex4(code)}</span>`;
  input.value = d.expr;
  if (state.zmk) hint.textContent = t('zmk.inspHint');
}

/* ================= 書き込み ================= */
/**
 * キーを割り当てる（書き込めたら true）。
 * advance: 割り当て後に選択を次のキーへ移すか（設定で ON にしたときだけ） / checked: 上書きしてよいか確認済み
 */
async function assign(row, col, code, { advance = false, checked = false, layer = state.layer } = {}) {
  const dev = state.dev;
  if (!dev) return false;
  if (code === QK_BOOT && !(await ensureUnlocked(t('unlock.why.boot')))) return false;
  const i = idx(layer, row, col);
  if (dev.isZmk && !checked && state.keymap[i] !== code && !(await zmkMayOverwrite(layer, col))) return false;
  if (state.dev !== dev) return false; // 待っている間に切断された
  const old = state.keymap[i];
  state.keymap[i] = code;
  renderKeyboard();
  renderInspector();
  try {
    await zmkRetry(() => dev.setKeycode(layer, row, col, code));
  } catch (e) {
    if (state.dev !== dev) return false;
    if (state.keymap[i] === code) state.keymap[i] = old;
    renderKeyboard(); renderInspector();
    if (e.extKey) renderPalette(); // 書き込めないと分かったキーは、押せないようにする
    toast(t('err.write', { msg: e.message }), true);
    return false;
  }
  if (advance) selectNext();
  return true;
}

/** ZMK: 上書きするとこの画面からは元に戻せない割り当て（.keymap にしか書けないもの）は、確認してから */
async function zmkMayOverwrite(layer, col) {
  const dev = state.zmk;
  try {
    if (await zmkRetry(() => dev.canWriteBack(layer, col))) return true;
  } catch (e) { toast(t('err.write', { msg: e.message }), true); return false; }
  if (state.zmk !== dev) return false;
  const d = describe(codeAt(0, col, layer));
  return confirm(t('zmk.confirmOverwrite', { key: (d.main || d.expr).replace('\n', ' ') }));
}

/** ZMK: 操作中に再びロックされた（しばらく触らないと自動でロックされる）ときは、解除してからやり直す */
async function zmkRetry(fn) {
  try { return await fn(); } catch (e) {
    if (!(state.zmk && e.locked)) throw e;
    if (!(await zmkUnlock())) throw e;
    return fn();
  }
}

async function swap(r1, c1, r2, c2) {
  const layer = state.layer, z = state.zmk;
  const a = codeAt(r1, c1), b = codeAt(r2, c2);
  if (z && a !== b) {
    // ZMK には、.keymap には書けても Studio からは書き込めない割り当てがある。片方が消えてしまわないよう、先に確かめる
    try {
      const ok = await zmkRetry(async () => (await z.canWriteBack(layer, c1)) && (await z.canWriteBack(layer, c2)));
      if (!ok) { toast(t('zmk.cantSwap'), true); return; }
    } catch (e) { toast(t('err.write', { msg: e.message }), true); return; }
  }
  if (!(await assign(r1, c1, b, { layer, checked: true }))) return;
  if (!(await assign(r2, c2, a, { layer, checked: true }))) { await assign(r1, c1, a, { layer, checked: true }); return; } // 片方だけ変わったままにしない
  select(r2, c2);
  toast(t('swapped'));
}

function applyExpr() {
  if (!state.sel) return;
  const input = $('#inspExpr');
  try {
    const code = parseExpr(input.value);
    assign(state.sel.row, state.sel.col, code);
  } catch (e) {
    input.classList.add('error');
    $('#inspHint').textContent = e.message;
    $('#inspHint').classList.add('error');
  }
}

/** 入力欄・読み込んだファイルの式 → コード（ZMK のときは ZMK(動作, 引数1, 引数2) も使える） */
function parseExpr(text, current) {
  const str = String(text).trim();
  if (state.zmk && /^ZMK\s*\(/i.test(str)) {
    const m = str.match(/^ZMK\s*\(\s*(-?\w+)\s*,\s*(\w+)\s*,\s*(\w+)\s*\)$/i);
    if (!m) throw new Error(t('zmk.exprHelp'));
    return zmkCode(Number(m[1]), Number(m[2]), Number(m[3]));
  }
  const code = KC.parse(str);
  if (code === current) return code; // 今と同じなら書き込まないので、確かめなくてよい
  const why = state.zmk && state.zmk.whyNot(code);
  if (why) throw new Error(`${why} (${str})`);
  return code;
}

/** ZMK の割り当て（動作 ID, 引数1, 引数2）→ この画面で使うコード */
function zmkCode(b, p1, p2) {
  if (!state.zmk.behaviors.has(b)) throw new Error(t('zmk.unknownBehavior', { id: b }));
  const code = state.zmk.toCode({ b, p1: p1 >>> 0, p2: p2 >>> 0 });
  if (code == null) throw new Error(t('zmk.unsupported'));
  return code;
}

/** パレットから割り当て（選択は動かさない。設定で「次のキーへ移す」を ON にした場合のみ移動） */
function assignFromPalette(code) {
  if (!state.sel) { toast(t('selectFirst')); return; }
  const why = state.zmk && state.zmk.whyNot(code);
  if (why) { toast(why, true); return; }
  assign(state.sel.row, state.sel.col, code, { advance: !!settings.advance });
}

/* ================= パレット ================= */
const TABS = ['basic', 'shifted', 'fn', 'mod', 'layer', 'builder', 'jis', 'numpad', 'media', 'special'];
const paletteTabIds = () => (state.zmk ? [...TABS.filter(x => x !== 'special'), 'special', 'zmk'] : TABS);

function paletteButton(code, opts = {}) {
  const d = describe(code);
  const b = document.createElement('button');
  b.className = 'pk k-' + d.kind;
  b.textContent = opts.label || d.main || '✕';
  if (opts.small || d.sub) { const s = document.createElement('small'); s.textContent = opts.small || d.sub; b.appendChild(s); }
  b.title = (opts.title || d.title ? (opts.title || d.title) + '\n' : '') + d.expr;
  b.dataset.code = code;
  b.draggable = true;
  b.addEventListener('dragstart', e => { e.dataTransfer.setData('text/x-kc', String(code)); e.dataTransfer.effectAllowed = 'copy'; });
  b.addEventListener('click', () => assignFromPalette(code));
  const why = state.zmk && state.zmk.whyNot(code);
  if (why) {
    // ZMK にない機能（QMK のマクロなど）や、書き込めないと分かっているキーは押せないように
    b.disabled = true;
    b.draggable = false;
    b.classList.add('unsupported');
    b.title = why + '\n' + d.expr;
    b.dataset.why = why;
  }
  return b;
}

function group(title, codes, opts) {
  const g = document.createElement('div');
  g.className = 'pal-group';
  if (title) { const h = document.createElement('h4'); h.textContent = title; g.appendChild(h); }
  const box = document.createElement('div');
  box.className = 'pal-keys';
  for (const c of codes) box.appendChild(typeof c === 'object' ? paletteButton(c.code, c) : paletteButton(c, opts));
  g.appendChild(box);
  return g;
}
const codesOf = cat => KC.listByCat(cat).map(e => e.code);
const isFKey = c => (c >= 0x3a && c <= 0x45) || (c >= 0x68 && c <= 0x73);
/** Fn キー（MO）: レイヤー 1 以降。押している間だけそのレイヤーになる */
const fnKeys = () => Array.from({ length: Math.max(0, state.layers - 1) }, (_, i) => KC.LAYER_FN.MO + i + 1);

function renderPalette() {
  const tabs = $('#paletteTabs');
  tabs.innerHTML = '';
  if (!paletteTabIds().includes(state.tab)) state.tab = 'basic';
  for (const id of paletteTabIds()) {
    const b = document.createElement('button');
    b.textContent = t('tab.' + id);
    b.dataset.tab = id;
    b.className = id === state.tab ? 'active' : '';
    b.onclick = () => { state.tab = id; closePicker(); renderPalette(); };
    tabs.appendChild(b);
  }
  const body = $('#paletteBody');
  body.innerHTML = '';
  const add = el => body.appendChild(el);
  switch (state.tab) {
    case 'basic': {
      const all = codesOf('basic');
      add(group(t('g.letters'), all.filter(c => c >= 0x04 && c <= 0x1d)));
      add(group(t('g.numbers'), all.filter(c => c >= 0x1e && c <= 0x27)));
      add(group(t('g.symbols'), all.filter(c => c >= 0x28)));
      const row = document.createElement('div');
      row.className = 'pal-row';
      if (state.layers > 1) row.appendChild(group(t('g.fnkeys'), fnKeys()));
      row.appendChild(group(t('g.special'), [{ code: 0x01, small: t('small.trns') }, { code: 0x00, label: '✕', small: t('small.none') }]));
      add(row);
      break;
    }
    case 'shifted': add(group(t('g.shifted'), codesOf('shifted'))); break;
    case 'fn': {
      const fn = codesOf('fn');
      add(group(t('g.function'), fn.filter(isFKey)));
      add(group(t('g.nav'), fn.filter(c => !isFKey(c))));
      break;
    }
    case 'mod': {
      add(group(t('g.mods'), codesOf('mod')));
      add(group(t('g.osm'), [0x01, 0x02, 0x04, 0x08, 0x11, 0x12, 0x14, 0x18].map(m => 0x52a0 | m)));
      add(group(t('g.combos'), ['LCTL(KC_C)', 'LCTL(KC_V)', 'LCTL(KC_X)', 'LCTL(KC_Z)', 'LCTL(KC_Y)', 'LGUI(KC_C)', 'LGUI(KC_V)', 'LALT(KC_TAB)', 'LCTL(LSFT(KC_TAB))', 'LCTL(KC_TAB)'].map(KC.parse)));
      break;
    }
    case 'layer': {
      for (const fn of state.zmk ? ['MO', 'TG', 'TO', 'OSL'] : ['MO', 'TG', 'TO', 'TT', 'OSL', 'DF']) {
        const codes = [];
        for (let l = 0; l < state.layers; l++) codes.push(KC.LAYER_FN[fn] + l);
        add(group(t('lf.' + fn), codes));
      }
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = t('g.layerHint');
      add(p);
      break;
    }
    case 'builder': renderBuilder(body); break;
    case 'jis': add(group(t('g.jis'), codesOf('jis'))); break;
    case 'numpad': add(group(t('g.numpad'), codesOf('numpad'))); break;
    case 'media': {
      add(group(t('g.media'), codesOf('media')));
      add(group(t('g.mouse'), codesOf('mouse')));
      break;
    }
    case 'zmk': renderZmkTab(body); break;
    case 'special': {
      add(group(t('g.specialKeys'), codesOf('special')));
      if (state.zmk) break; // マクロ・独自キーコードは ZMK Studio では扱えない
      add(group(t('g.macros'), Array.from({ length: 16 }, (_, i) => 0x7700 + i)));
      const ck = state.def && Array.isArray(state.def.customKeycodes) ? state.def.customKeycodes.length : 0;
      add(group(t(ck ? 'g.custom' : 'g.customGeneric'), Array.from({ length: ck || 8 }, (_, i) => 0x7e00 + i)));
      break;
    }
  }
  // 選べないキーがあるときは、その理由を下に書く（マウスを重ねなくても分かるように）
  for (const why of new Set([...body.querySelectorAll('.pk.unsupported')].map(b => b.dataset.why))) {
    const p = document.createElement('p');
    p.className = 'muted pal-why';
    p.textContent = t('zmk.dimmed', { why });
    add(p);
  }
}

/* ---- ZMK の動作（Bluetooth の切り替えなど、QMK にない機能） ---- */
const zmkb = { b: null, p1: 0, p2: 0 };

function renderZmkTab(body) {
  const z = state.zmk;
  const known = new Set(Object.values(z.roles));
  const groups = document.createElement('div');
  groups.className = 'zmk-groups';
  for (const beh of [...z.behaviors.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    if (known.has(beh.id)) continue; // 普通のキー・レイヤー操作などは他のタブにある
    const list = ZMK.combos(z, beh);
    if (!list) continue; // キーを選ぶもの（独自のホールドタップなど）は下の「ZMK の動作」で
    const codes = list.map(c => z.toCode({ b: beh.id, p1: c.p1 >>> 0, p2: c.p2 >>> 0 })).filter(c => c != null);
    groups.appendChild(group(beh.name, codes));
  }
  if (groups.childElementCount) body.appendChild(groups);
  renderZmkBuilder(body);
}

/** 動作と引数を自分で選ぶカード（どの動作でも割り当てられる） */
function renderZmkBuilder(body) {
  const z = state.zmk;
  const all = [...z.behaviors.values()].sort((a, b) => a.name.localeCompare(b.name));
  if (!all.length) return;
  if (!z.behaviors.has(zmkb.b)) Object.assign(zmkb, { b: (all.find(b => b.id !== z.roles.trans) || all[0]).id, p1: 0, p2: 0 });
  const beh = z.behaviors.get(zmkb.b);
  const set = beh.sets.find(s => ZMK.matches(z, s.param1, zmkb.p1)) || beh.sets[0] || { param1: [], param2: [] };

  const c = document.createElement('section');
  c.className = 'b-card zmk-card';
  c.innerHTML = `<h3>${escapeHtml(t('zmk.b.title'))}</h3><p class="muted">${escapeHtml(t('zmk.b.desc'))}</p>`;
  const row = (label, control) => {
    const r = document.createElement('div');
    r.className = 'b-row';
    const l = document.createElement('span');
    l.className = 'b-label';
    l.textContent = label;
    r.append(l, control);
    c.appendChild(r);
  };
  const textBtn = (main, sub) => {
    const el = document.createElement('div');
    el.className = 'pick-label';
    el.innerHTML = `<b>${escapeHtml(main)}</b>${sub ? `<small>${escapeHtml(sub)}</small>` : ''}`;
    return el;
  };
  row(t('zmk.b.behavior'), pickButton('zmkB', textBtn(beh.name, `#${beh.id}`), a => openPicker(a, {
    title: t('zmk.b.behavior'), value: zmkb.b,
    sections: [{ title: '', items: all.map(b => ({ value: b.id, main: b.name, sub: `#${b.id}`, kind: 'zmk', search: b.name })) }],
    onPick: v => { zmkb.b = +v; zmkb.p1 = firstValue(z.behaviors.get(+v), 'param1'); zmkb.p2 = firstValue(z.behaviors.get(+v), 'param2'); renderPalette(); },
  })));
  const p1opts = [].concat(...beh.sets.map(s => ZMK.paramOptions(z, s.param1)));
  if (beh.sets.length && beh.sets.some(s => s.param1.length)) row(paramName(beh.sets.map(s => s.param1)), paramButton('zmkP1', p1opts, zmkb.p1, v => {
    zmkb.p1 = v;
    const s2 = beh.sets.find(s => ZMK.matches(z, s.param1, v));
    if (s2 && !ZMK.matches(z, s2.param2, zmkb.p2)) zmkb.p2 = firstValue({ sets: [s2] }, 'param2');
  }));
  if (set.param2.length) row(paramName([set.param2]), paramButton('zmkP2', ZMK.paramOptions(z, set.param2), zmkb.p2, v => { zmkb.p2 = v; }));

  const ar = document.createElement('div');
  ar.className = 'b-apply';
  const code = z.toCode({ b: zmkb.b, p1: zmkb.p1 >>> 0, p2: zmkb.p2 >>> 0 });
  const pv = miniCap(code, 'preview-cap');
  pv.id = 'pvZmk';
  pv.draggable = true;
  pv.addEventListener('dragstart', e => { e.dataTransfer.setData('text/x-kc', String(code)); e.dataTransfer.effectAllowed = 'copy'; });
  const ex = document.createElement('code');
  ex.className = 'preview';
  ex.textContent = describe(code).expr;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'primary';
  btn.id = 'zmkApply';
  btn.textContent = t('b.apply');
  btn.disabled = !state.sel;
  btn.onclick = () => { if (!state.sel) { toast(t('selectFirst')); return; } assign(state.sel.row, state.sel.col, code); };
  ar.append(pv, ex, btn);
  c.appendChild(ar);
  body.appendChild(c);

  function firstValue(b, which) {
    const s = b.sets[0];
    if (!s || !s[which].length) return 0;
    const o = ZMK.paramOptions(z, s[which])[0];
    return o.hid ? ZMK.qmkToUsage(0x04) : o.number ? o.min : o.value;
  }
  function paramName(lists) {
    const names = [...new Set([].concat(...lists).map(d => d.name).filter(Boolean))];
    return names.length === 1 ? names[0] : t('zmk.b.param');
  }
  function paramButton(role, opts, value, onPick) {
    const range = opts.find(o => o.number);
    if (range && opts.length === 1) { // 選択肢が多すぎるもの（明るさ 0〜100 など）は数値で入力
      const el = document.createElement('input');
      Object.assign(el, { type: 'number', id: role, min: range.min, max: range.max, value });
      el.title = `${range.min} – ${range.max}`;
      el.onchange = () => { onPick(Math.min(range.max, Math.max(range.min, Math.round(+el.value) || 0))); renderPalette(); };
      return el;
    }
    const hid = opts.some(o => o.hid);
    const fixed = opts.filter(o => !o.hid && !o.number);
    const cur = fixed.find(o => o.value === value);
    const q = ZMK.usageToQmk(value);
    const content = cur ? textBtn(cur.label, cur.sub || '') : hid && q != null ? miniCap(q) : textBtn(String(value));
    return pickButton(role, content, a => openPicker(a, {
      title: paramName([opts.map(o => ({ name: o.group || '' }))]) || t('zmk.b.param'),
      value: cur ? 'v:' + value : q != null ? 'k:' + q : '',
      sections: [
        ...(fixed.length ? [{ title: '', items: fixed.map(o => ({ value: 'v:' + o.value, main: o.label, sub: o.sub || (o.label === String(o.value) ? '' : String(o.value)), kind: o.layer ? 'layer' : 'zmk', search: `${o.label} ${o.group || ''}` })) }] : []),
        ...(hid ? keySections().map(sec => ({ ...sec, items: sec.items.filter(i => ZMK.qmkToUsage(+i.value) != null).map(i => ({ ...i, value: 'k:' + i.value })) })).filter(sec => sec.items.length) : []),
      ],
      onPick: v => { const [k, n] = [v.slice(0, 1), +v.slice(2)]; onPick(k === 'k' ? ZMK.qmkToUsage(n) : n); renderPalette(); },
    }));
  }
}

/* ================= 選択ポップアップ（ドロップダウン／ドロップアップ） ================= */
/*
 * 選べるものをすべてタイル状に並べたポップアップ。
 * 下に十分な余白がなければ上向き（ドロップアップ）に開く。
 */
let picker = null;

function closePicker() {
  if (!picker) return;
  picker.el.remove();
  picker.anchor.classList.remove('open');
  document.removeEventListener('mousedown', picker.onDown, true);
  document.removeEventListener('keydown', picker.onKey, true);
  window.removeEventListener('resize', picker.onResize);
  picker = null;
}

/**
 * @param anchor  開いたボタン
 * @param opts    { title, sections: [{ title, items: [{ value, main, sub, kind, search, title }] }], value, onPick }
 */
function openPicker(anchor, opts) {
  if (picker && picker.anchor === anchor) { closePicker(); return; }
  closePicker();
  const el = document.createElement('div');
  el.className = 'picker';
  el.innerHTML = `<div class="picker-head"><b></b><input type="search" spellcheck="false"><button type="button" class="picker-x">✕</button></div><div class="picker-body"></div>`;
  $('b', el).textContent = opts.title;
  const search = $('input', el);
  search.placeholder = t('pick.search');
  $('.picker-x', el).onclick = closePicker;
  const body = $('.picker-body', el);

  const draw = q => {
    body.innerHTML = '';
    q = q.trim().toLowerCase();
    let shown = 0;
    for (const sec of opts.sections) {
      const items = q ? sec.items.filter(it => (it.search || `${it.main} ${it.sub || ''}`).toLowerCase().includes(q)) : sec.items;
      if (!items.length) continue;
      const g = document.createElement('div');
      g.className = 'pal-group';
      if (sec.title) { const h = document.createElement('h4'); h.textContent = sec.title; g.appendChild(h); }
      const box = document.createElement('div');
      box.className = 'pal-keys';
      for (const it of items) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `pk k-${it.kind || 'basic'}` + (String(it.value) === String(opts.value) ? ' cur' : '');
        b.textContent = it.main || '✕';
        if (it.sub) { const s = document.createElement('small'); s.textContent = it.sub; b.appendChild(s); }
        if (it.title) b.title = it.title;
        b.dataset.value = it.value;
        b.onclick = () => { closePicker(); opts.onPick(it.value); };
        box.appendChild(b);
        shown++;
      }
      g.appendChild(box);
      body.appendChild(g);
    }
    if (!shown) body.innerHTML = `<p class="muted">${escapeHtml(t('pick.noMatch'))}</p>`;
  };
  draw('');
  search.addEventListener('input', () => draw(search.value));
  search.addEventListener('keydown', e => {
    if (e.key === 'Enter') { const first = $('.pk', body); if (first) first.click(); }
  });

  document.body.appendChild(el);
  anchor.classList.add('open');
  const place = () => {
    const r = anchor.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight, gap = 6, margin = 10;
    const w = Math.min(720, vw - margin * 2);
    el.style.width = w + 'px';
    el.style.left = Math.min(Math.max(margin, r.left), vw - w - margin) + 'px';
    el.style.maxHeight = '';
    el.style.top = el.style.bottom = '';
    const natural = el.scrollHeight;
    const below = vh - r.bottom - gap - margin, above = r.top - gap - margin;
    const up = natural > below && above > below;
    el.classList.toggle('up', up);
    el.style.maxHeight = Math.max(160, up ? above : below) + 'px';
    if (up) el.style.bottom = (vh - r.top + gap) + 'px';
    else el.style.top = (r.bottom + gap) + 'px';
  };
  place();
  const cur = $('.pk.cur', body);
  if (cur) cur.scrollIntoView({ block: 'nearest' });
  search.focus({ preventScroll: true });

  picker = {
    el, anchor,
    onDown: e => { if (!el.contains(e.target) && !anchor.contains(e.target)) closePicker(); },
    onKey: e => { if (e.key === 'Escape') { e.stopPropagation(); closePicker(); } },
    onResize: () => closePicker(),
  };
  document.addEventListener('mousedown', picker.onDown, true);
  document.addEventListener('keydown', picker.onKey, true);
  window.addEventListener('resize', picker.onResize);
}

/** 選択ボタン（押すとポップアップが開く） */
function pickButton(role, content, onOpen) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'pick-btn';
  b.dataset.role = role;
  b.append(content);
  const arrow = document.createElement('span');
  arrow.className = 'pick-arrow';
  arrow.textContent = '▾';
  b.appendChild(arrow);
  b.onclick = () => onOpen(b);
  return b;
}

/* ---- 選択肢の一覧 ---- */
const MOD_LEFT = [0x01, 0x02, 0x04, 0x08];
const MOD_RIGHT = [0x11, 0x12, 0x14, 0x18];
const MOD_COMBOS = [0x03, 0x05, 0x06, 0x09, 0x0a, 0x0c, 0x0e, 0x0d, 0x0b, 0x07, 0x0f];

function modItem(m) {
  const label = KC.modsLabel(m);
  return { value: 'm:' + m, main: label.replace(/\+/g, '+\n'), sub: '', kind: 'mod', search: `${label} ${KC.modsExpr(m)}`, title: KC.modsExpr(m) };
}
function modSections(prefix = 'm:') {
  const fix = it => Object.assign(it, { value: prefix + it.value.slice(2) });
  return [
    { title: t('pick.modsL'), items: MOD_LEFT.map(modItem).map(fix) },
    { title: t('pick.modsR'), items: MOD_RIGHT.map(modItem).map(fix) },
    { title: t('pick.combos'), items: MOD_COMBOS.map(modItem).map(fix) },
  ];
}
function layerSection() {
  const n = Math.min(16, state.layers);
  return {
    title: t('pick.layers'),
    items: Array.from({ length: n }, (_, l) => ({ value: 'l:' + l, main: 'Fn', sub: `L${l}`, kind: 'layer', search: `fn layer L${l} ${l}` })),
  };
}

/** タップに使えるキー（基本キー = 0x00〜0xFF）を種類ごとに */
function keySections() {
  const item = e => { const d = describe(e.code); return { value: e.code, main: d.main, sub: d.sub, kind: d.kind, search: `${d.main} ${e.name}`, title: e.name }; };
  const basic = e => e.code >= 0x04 && e.code <= 0xff;
  const cat = c => KC.listByCat(c).filter(basic);
  const b = cat('basic');
  const fn = cat('fn');
  return [
    { title: t('g.letters'), items: b.filter(e => e.code <= 0x1d).map(item) },
    { title: t('g.numbers'), items: b.filter(e => e.code >= 0x1e && e.code <= 0x27).map(item) },
    { title: t('g.symbols'), items: b.filter(e => e.code >= 0x28).map(item) },
    { title: t('g.function'), items: fn.filter(e => isFKey(e.code)).map(item) },
    { title: t('g.nav'), items: fn.filter(e => !isFKey(e.code)).map(item) },
    { title: t('g.mods'), items: cat('mod').map(item) },
    { title: t('g.jis'), items: cat('jis').map(item) },
    { title: t('g.numpad'), items: cat('numpad').map(item) },
    { title: t('g.media'), items: cat('media').map(item) },
    { title: t('g.mouse'), items: cat('mouse').map(item) },
    { title: t('g.special'), items: [{ value: 0, main: '✕', sub: t('small.none'), kind: 'none', search: 'KC_NO none 無効', title: 'KC_NO' }] },
  ].filter(s => s.items.length);
}

/* ---- 長押し・タップ ビルダー ---- */
const builder = { hold: 'm:1', tap: 0x04, comboMods: 0x01, comboKey: 0x06, osm: 0x02 };

function holdTapCode() {
  const [type, v] = builder.hold.split(':');
  if (type === 'm') return 0x2000 | (+v << 8) | builder.tap;
  if (type === 'l') return 0x4000 | (+v << 8) | builder.tap;
  return builder.tap;
}
const comboCode = () => (builder.comboMods << 8) | builder.comboKey;
const osmCode = () => 0x52a0 | builder.osm;

function holdContent() {
  const [type, v] = builder.hold.split(':');
  const box = document.createElement('span');
  box.className = 'pick-label';
  if (type === 'm') box.innerHTML = `<b>${escapeHtml(KC.modsLabel(+v))}</b><small>Mod-Tap</small>`;
  else if (type === 'l') box.innerHTML = `<b>Fn ・ Layer ${+v}</b><small>Layer-Tap</small>`;
  else box.innerHTML = `<b>${escapeHtml(t('b.holdNone'))}</b>`;
  return box;
}
function keyContent(code) {
  const d = describe(code);
  const box = document.createElement('span');
  box.className = 'pick-label';
  box.innerHTML = `<b>${escapeHtml((d.main || '✕').replace('\n', ' '))}</b><small>${escapeHtml(d.expr)}</small>`;
  return box;
}
function modsContent(m) {
  const box = document.createElement('span');
  box.className = 'pick-label';
  box.innerHTML = `<b>${escapeHtml(KC.modsLabel(m))}</b><small>${escapeHtml(KC.modsExpr(m))}</small>`;
  return box;
}

function renderBuilder(body) {
  const wrap = document.createElement('div');
  wrap.className = 'builder';

  // 長押し・タップ（Mod-Tap / Layer-Tap）
  const main = card('b.th.title', 'b.th.desc', 'main-card');
  const holdBtn = pickButton('hold', holdContent(), a => openPicker(a, {
    title: t('pick.title.hold'),
    value: builder.hold,
    sections: [
      { title: '', items: [{ value: 'none', main: t('b.holdNone'), kind: 'none', search: 'none なし' }] },
      ...modSections(),
      layerSection(),
    ],
    onPick: v => { builder.hold = v; renderPalette(); },
  }));
  const tapBtn = pickButton('tap', keyContent(builder.tap), a => openPicker(a, {
    title: t('pick.title.tap'), value: builder.tap, sections: keySections(),
    onPick: v => { builder.tap = +v; renderPalette(); },
  }));
  main.append(
    fieldRow('b.hold', holdBtn, 'hold'),
    fieldRow('b.tap', tapBtn, 'tap'),
    applyRow(holdTapCode, 'pvHT'),
  );

  // 修飾 ＋ キー
  const combo = card('b.combo.title', 'b.combo.desc');
  combo.append(
    fieldRow('b.mods', pickButton('comboMods', modsContent(builder.comboMods), a => openPicker(a, {
      title: t('pick.title.mods'), value: 'm:' + builder.comboMods, sections: modSections(),
      onPick: v => { builder.comboMods = +v.slice(2); renderPalette(); },
    }))),
    fieldRow('b.key', pickButton('comboKey', keyContent(builder.comboKey), a => openPicker(a, {
      title: t('pick.title.key'), value: builder.comboKey, sections: keySections().filter(s => s.items[0].value !== 0),
      onPick: v => { builder.comboKey = +v; renderPalette(); },
    }))),
    applyRow(comboCode, 'pvCombo'),
  );

  // ワンショット修飾
  const osm = card('b.osm.title', 'b.osm.desc');
  osm.append(
    fieldRow('b.mods', pickButton('osm', modsContent(builder.osm), a => openPicker(a, {
      title: t('pick.title.mods'), value: 'm:' + builder.osm, sections: modSections(),
      onPick: v => { builder.osm = +v.slice(2); renderPalette(); },
    }))),
    applyRow(osmCode, 'pvOsm'),
  );

  const side = document.createElement('div');
  side.className = 'builder-side';
  side.append(combo, osm);
  wrap.append(main, side);
  body.appendChild(wrap);
  const tip = document.createElement('p');
  tip.className = 'muted builder-tip';
  tip.innerHTML = t('b.tip');
  body.appendChild(tip);

  function card(titleKey, descKey, cls = '') {
    const c = document.createElement('section');
    c.className = 'b-card ' + cls;
    c.innerHTML = `<h3>${escapeHtml(t(titleKey))}</h3><p class="muted">${escapeHtml(t(descKey))}</p>`;
    return c;
  }
  function fieldRow(labelKey, control, cls = '') {
    const row = document.createElement('div');
    row.className = 'b-row ' + cls;
    const l = document.createElement('span');
    l.className = 'b-label';
    l.textContent = t(labelKey);
    row.append(l, control);
    return row;
  }
  function applyRow(getCode, id) {
    const row = document.createElement('div');
    row.className = 'b-apply';
    const code = getCode();
    const pv = miniCap(code, 'preview-cap');
    pv.id = id;
    pv.title = describe(code).expr;
    pv.draggable = true;
    pv.addEventListener('dragstart', e => { e.dataTransfer.setData('text/x-kc', String(getCode())); e.dataTransfer.effectAllowed = 'copy'; });
    const expr = document.createElement('code');
    expr.className = 'preview';
    expr.textContent = describe(code).expr;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'primary';
    btn.textContent = t('b.apply');
    btn.disabled = !state.sel;
    btn.onclick = () => {
      if (!state.sel) { toast(t('selectFirst')); return; }
      assign(state.sel.row, state.sel.col, getCode());
    };
    row.append(pv, expr, btn);
    return row;
  }
}

/** 選択したキーの今の設定を、ビルダーに読み込む */
function syncBuilderFromSelection() {
  if (state.sel) {
    const c = codeAt(state.sel.row, state.sel.col);
    if (c >= 0x2000 && c <= 0x3fff) { builder.hold = 'm:' + ((c >> 8) & 0x1f); builder.tap = c & 0xff; }
    else if (c >= 0x4000 && c <= 0x4fff) { builder.hold = 'l:' + ((c >> 8) & 0x0f); builder.tap = c & 0xff; }
    else if (c >= 0x04 && c <= 0xff) { builder.tap = c; builder.comboKey = c; }
    else if (c >= 0x0100 && c <= 0x1fff) { builder.comboMods = (c >> 8) & 0x1f; builder.comboKey = c & 0xff; }
    else if ((c & 0xffe0) === 0x52a0) builder.osm = c & 0x1f;
    if (state.zmk) {
      const z = state.zmk;
      const r = c >= ZMK.RAW_BASE ? z.raw[c - ZMK.RAW_BASE] : z.fromCode(c);
      if (r) Object.assign(zmkb, { b: r.b, p1: r.p1, p2: r.p2 });
    }
    if (builder.hold.startsWith('l:') && +builder.hold.slice(2) >= state.layers) builder.hold = 'l:' + (state.layers - 1);
  }
  if ((state.tab === 'builder' || state.tab === 'zmk') && state.def) renderPalette();
}

/* ================= Vial のロック解除 ================= */
/*
 * Vial は安全のため、QK_BOOT の割り当てとキーテスト（押したキーの読み取り）をロックしている。
 * 解除には、ファームウェアで決めたキー（VIAL_UNLOCK_COMBO）を数秒間押し続ける必要がある。
 */
const QK_BOOT = 0x7c00;
let unlockSession = null;

async function ensureUnlocked(why) {
  if (!state.vial || !state.dev) return true;
  let st;
  try { st = await state.dev.getUnlockStatus(); } catch (_) { return true; }
  if (st.unlocked) return true;
  return runUnlock(st.keys, why);
}

function runUnlock(keys, why) {
  if (unlockSession) return unlockSession.promise;
  const dlg = $('#unlockDialog');
  $('#unlockWhy').textContent = t('unlock.why', { why });
  $('#unlockBody').innerHTML = t('unlock.body');
  $('.unlock-progress').classList.remove('waiting');
  const names = keys.map(k => {
    const d = describe(codeAt(k.row, k.col, 0));
    return t('unlock.keyName', { label: (d.main || '').replace('\n', ' ') || t('insp.empty'), row: k.row, col: k.col });
  });
  $('#unlockKeys').textContent = names.length ? names.join(' ＋ ') : t('unlock.fwKeys');
  $('#unlockBar').style.width = '0%';
  $('#unlockState').textContent = t('unlock.hold');
  for (const k of keys) { const el = $(`.key[data-pos="${k.row},${k.col}"]`); el && el.classList.add('unlock-key'); }
  if (state.layer !== 0 && keys.length) toast(t('unlock.layer0'));

  let resolve;
  const promise = new Promise(r => { resolve = r; });
  unlockSession = { promise, resolve, active: true };
  dlg.show();
  (async () => {
    const s = unlockSession;
    try {
      await state.dev.unlockStart();
      let max = 0;
      while (s.active) {
        const st = await state.dev.unlockPoll();
        if (st.unlocked) { closeUnlock(true); toast(t('unlock.done')); return; }
        max = Math.max(max, st.counter);
        if (max) $('#unlockBar').style.width = Math.round((1 - st.counter / max) * 100) + '%';
        if (max && st.counter < max) $('#unlockState').textContent = t('unlock.keep');
        await sleep(100);
      }
    } catch (e) {
      if (s.active) { toast(t('unlock.failed', { msg: e.message }), true); closeUnlock(false); }
    }
  })();
  return promise;
}

function closeUnlock(ok) {
  const s = unlockSession;
  if (!s) return;
  s.active = false;
  unlockSession = null;
  $$('.key.unlock-key').forEach(el => el.classList.remove('unlock-key'));
  const dlg = $('#unlockDialog');
  if (dlg.open) dlg.close();
  s.resolve(ok);
}

/* ================= キーテスト ================= */
let testerRunning = false;
async function startTester() {
  if (!state.dev || testerRunning) return;
  state.tester = true;
  testerRunning = true;
  if (state.dev.isMock) toast(t('tester.demo'));
  let failures = 0;
  while (state.tester && state.dev) {
    try {
      const list = await state.dev.getMatrixState(state.rows, state.cols);
      updatePressed(new Set(list));
      failures = 0;
    } catch (e) {
      if (++failures > 3) { toast(t('err.tester', { msg: e.message }), true); break; }
    }
    await sleep(35);
  }
  testerRunning = false;
  state.tester = false;
  $('#chkTester').checked = false;
  updatePressed(new Set());
  if (state.def) renderKeyboard();
}
function stopTester() { state.tester = false; }
function updatePressed(set) {
  const changed = [...set].some(p => !state.pressed.has(p)) || [...state.pressed].some(p => !set.has(p));
  if (!changed) return;
  state.pressed = set;
  for (const p of set) state.tested.add(p);
  $$('.key').forEach(el => {
    el.classList.toggle('pressed', set.has(el.dataset.pos));
    el.classList.toggle('tested', state.tester && state.tested.has(el.dataset.pos));
  });
}

// デモ用: PC キーボードの押下を仮想マトリクスに反映
const DOM_TO_HID = (() => {
  const m = {};
  for (let i = 0; i < 26; i++) m['Key' + String.fromCharCode(65 + i)] = 0x04 + i;
  '1234567890'.split('').forEach((d, i) => { m['Digit' + d] = 0x1e + i; });
  Object.assign(m, {
    Enter: 0x28, Escape: 0x29, Backspace: 0x2a, Tab: 0x2b, Space: 0x2c, Minus: 0x2d, Equal: 0x2e,
    BracketLeft: 0x2f, BracketRight: 0x30, Backslash: 0x31, Semicolon: 0x33, Quote: 0x34, Backquote: 0x35,
    Comma: 0x36, Period: 0x37, Slash: 0x38, Delete: 0x4c, ArrowRight: 0x4f, ArrowLeft: 0x50, ArrowDown: 0x51, ArrowUp: 0x52,
    ControlLeft: 0xe0, ShiftLeft: 0xe1, AltLeft: 0xe2, MetaLeft: 0xe3, ControlRight: 0xe4, ShiftRight: 0xe5, AltRight: 0xe6, MetaRight: 0xe7,
    Lang1: 0x90, Lang2: 0x91, Convert: 0x8a, NonConvert: 0x8b, IntlRo: 0x87, IntlYen: 0x89,
  });
  return m;
})();
function demoKey(e, down) {
  const d = state.dev;
  if (!d || !d.isMock || !state.tester) return;
  const ae = document.activeElement;
  if (ae && (ae.tagName === 'SELECT' || ae.tagName === 'TEXTAREA' || (ae.tagName === 'INPUT' && ae.type !== 'checkbox'))) return;
  const hid = DOM_TO_HID[e.code];
  if (hid == null) return;
  e.preventDefault();
  for (const k of visibleKeys()) {
    const c = codeAt(k.row, k.col, 0);
    const base = c <= 0xff ? c : (c >= 0x2000 && c <= 0x4fff ? c & 0xff : -1);
    if (base === hid) { const p = `${k.row},${k.col}`; down ? d.held.add(p) : d.held.delete(p); }
  }
}

/* ================= 書き出し・読み込み ================= */
function pickFile() {
  return new Promise(resolve => {
    const fi = $('#fileInput');
    fi.value = '';
    fi.onchange = async () => resolve(fi.files[0] ? await fi.files[0].text() : null);
    fi.click();
  });
}
function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function exportKeymap() {
  const layers = [];
  for (let l = 0; l < state.layers; l++) {
    const rows = [];
    for (let r = 0; r < state.rows; r++) {
      const row = [];
      for (let c = 0; c < state.cols; c++) row.push(describe(codeAt(r, c, l)).expr);
      rows.push(row);
    }
    layers.push(rows);
  }
  const data = {
    format: 'keymap-editor/1',
    name: state.def.name || state.dev.name,
    vendorId: hex4(state.dev.vendorId), productId: hex4(state.dev.productId),
    matrix: { rows: state.rows, cols: state.cols },
    layers,
  };
  const safe = (data.name || 'keymap').replace(/[^\w\-]+/g, '_');
  download(`${safe}-keymap.json`, JSON.stringify(data, null, 2));
}

async function importKeymap() {
  const text = await pickFile();
  if (!text) return;
  const dev = state.dev, z = state.zmk;
  let writing = false;
  try {
    const data = JSON.parse(text);
    if (!Array.isArray(data.layers)) throw new Error(t('err.noLayers'));
    const codes = state.keymap.slice();
    let skipped = 0;
    data.layers.slice(0, state.layers).forEach((rows, l) => rows.slice(0, state.rows).forEach((row, r) => row.slice(0, state.cols).forEach((e, c) => {
      const i = idx(l, r, c);
      try { codes[i] = typeof e === 'number' && !z ? e : parseExpr(e, codes[i]); }
      catch (err) { if (!z) throw err; skipped++; } // ZMK で使えない割り当ては飛ばして、残りを読み込む
    })));
    let lost = 0; // 上書きすると、この画面からは元に戻せなくなるキーの数
    if (z) {
      for (let i = 0; i < codes.length; i++) {
        const l = Math.floor(i / state.cols), c = i % state.cols;
        if (codes[i] !== state.keymap[i] && !(await zmkRetry(() => z.canWriteBack(l, c)))) lost++;
      }
    }
    if (!confirm(t('confirm.import') + (lost ? '\n\n' + t('zmk.importLost', { n: lost }) : ''))) return;
    if (codes.some((c, i) => c === QK_BOOT && state.keymap[i] !== QK_BOOT) && !(await ensureUnlocked(t('unlock.why.import')))) return;
    progress(0, t('progress.writing'));
    writing = true;
    const rejected = await zmkRetry(() => dev.writeKeymap(codes, p => progress(p, t('progress.writing'))));
    writing = false;
    state.keymap = codes;
    if (z) { skipped += rejected.length; state.keymap = await z.readKeymap(state.layers, state.rows, state.cols); }
    renderKeyboard(); renderInspector();
    if (z) renderPalette();
    toast(skipped ? t('zmk.importSkipped', { n: skipped }) : t('imported'), !!skipped);
  } catch (e) {
    toast(t('err.import', { msg: e.message }), true);
    if (writing && state.dev === dev) { // 途中まで書き込んだ → 実際の状態を読み直して表示する
      try { state.keymap = await dev.readKeymap(state.layers, state.rows, state.cols); renderKeyboard(); renderInspector(); } catch (_) {}
    }
  } finally { progress(null); }
}

/** QMK の keymap.c 用テキスト（KLE のキー順 = 多くの場合 LAYOUT マクロの引数順） */
function exportKeymapC() {
  const keys = visibleKeys().slice().sort((a, b) => (a.line - b.line) || (a.x - b.x));
  const lines = [];
  lines.push('const uint16_t PROGMEM keymaps[][MATRIX_ROWS][MATRIX_COLS] = {');
  for (let l = 0; l < state.layers; l++) {
    lines.push(`    [${l}] = LAYOUT(`);
    let cur = null, buf = [];
    const flush = () => { if (buf.length) lines.push('        ' + buf.join(', ') + ','); buf = []; };
    for (const k of keys) {
      if (cur !== null && k.line !== cur) flush();
      cur = k.line;
      buf.push(describe(codeAt(k.row, k.col, l)).expr.replace(/^KC_TRNS$/, '_______').replace(/^KC_NO$/, 'XXXXXXX'));
    }
    flush();
    lines[lines.length - 1] = lines[lines.length - 1].replace(/,$/, '');
    lines.push(l === state.layers - 1 ? '    )' : '    ),');
  }
  lines.push('};');
  const text = lines.join('\n');
  navigator.clipboard.writeText(text).then(
    () => toast(t('copiedC')),
    () => { console.log(text); toast(t('err.copy'), true); },
  );
}

async function resetKeymap() {
  if (!confirm(t(state.zmk ? 'zmk.confirmReset' : 'confirm.reset'))) return;
  try {
    await zmkRetry(() => state.dev.resetKeymap());
    if (state.zmk) { // レイヤーの数や名前も初期状態に戻る
      state.layers = state.zmk.getLayerCount();
      state.layer = Math.min(state.layer, state.layers - 1);
    }
    state.keymap = await state.dev.readKeymap(state.layers, state.rows, state.cols);
    setStatus();
    renderAll();
    toast(t('resetDone'));
  } catch (e) { toast(t('err.generic', { msg: e.message }), true); }
}

/* ================= イベント ================= */
function bindUI() {
  $('#btnConnect').onclick = requestDevice;
  $('#btnDemo').onclick = $('#btnDemo2').onclick = () => connect(new MockDevice());
  $('#btnMenu').onclick = e => { e.stopPropagation(); $('#zmkMenu').hidden = true; $('#menuList').hidden = !$('#menuList').hidden; };
  $('#btnZmk').onclick = e => { e.stopPropagation(); $('#menuList').hidden = true; $('#zmkMenu').hidden = !$('#zmkMenu').hidden; };
  $('#zmkMenu').addEventListener('click', e => {
    const b = e.target.closest('button[data-zmk]');
    if (b) { $('#zmkMenu').hidden = true; requestZmk(b.dataset.zmk); }
  });
  $('#btnZmkUsb').onclick = () => requestZmk('usb');
  $('#btnZmkBle').onclick = () => requestZmk('ble');
  document.addEventListener('click', () => { $('#menuList').hidden = true; $('#zmkMenu').hidden = true; });
  $('#menuList').addEventListener('click', async e => {
    const a = e.target.dataset.action;
    if (!a) return;
    $('#menuList').hidden = true;
    if (!(state.dev && state.def)) { toast(t('err.noDevice')); return; }
    if (a === 'export') exportKeymap();
    if (a === 'import') importKeymap();
    if (a === 'exportC') exportKeymapC();
    if (a === 'reset') resetKeymap();
    if (a === 'disconnect') disconnect();
    if (a === 'forgetDef') {
      localStorage.removeItem('kmdef:' + devKey(state.dev.vendorId, state.dev.productId));
      toast(t('forgotDef'));
    }
    if (a === 'loadDef') {
      const txt = await pickFile();
      if (!txt) return;
      try { const def = validateDefinition(JSON.parse(txt)); saveDefinition(def); await loadDefinition(def); }
      catch (err) { toast(t('err.load', { msg: err.message }), true); }
    }
  });

  // 設定
  $('#btnSettings').onclick = () => { renderSettings(); $('#setDialog').showModal(); };
  $('#setLang').onchange = e => setLanguage(e.target.value);
  $('#setDim').oninput = e => { settings.dim = +e.target.value; saveSettings(); applyWallpaper(); };
  $('#setAdvance').onchange = e => { settings.advance = e.target.checked; saveSettings(); };
  $('#wpPick').onclick = () => $('#imageInput').click();
  $('#wpRemove').onclick = () => {
    try { localStorage.removeItem('kmwallpaper'); } catch (_) {}
    if (settings.wallpaper === 'custom') settings.wallpaper = 'default';
    saveSettings(); applyWallpaper(); renderSettings();
  };
  $('#imageInput').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) setCustomImage(f); };

  $('#inspApply').onclick = applyExpr;
  $('#unlockCancel').onclick = () => closeUnlock(false);
  $('#inspExpr').addEventListener('keydown', e => { if (e.key === 'Enter') applyExpr(); e.stopPropagation(); });
  $('#inspTrns').onclick = () => state.sel && assign(state.sel.row, state.sel.col, 0x01);
  $('#inspNone').onclick = () => state.sel && assign(state.sel.row, state.sel.col, 0x00);

  $('#chkTester').onchange = async e => {
    if (e.target.checked) {
      if (!(await ensureUnlocked(t('unlock.why.tester')))) { e.target.checked = false; return; }
      state.tested.clear(); startTester();
    }
    else stopTester();
  };

  document.addEventListener('keydown', e => {
    demoKey(e, true);
    if (state.tester || picker) return;
    if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || document.querySelector('dialog[open]:modal')) return;
    if (e.key === 'Escape') select(null);
    if ((e.key === 'Delete' || e.key === 'Backspace') && state.sel) { e.preventDefault(); assign(state.sel.row, state.sel.col, 0x00); }
  });
  document.addEventListener('keyup', e => demoKey(e, false));

  // 自動認識: 一度許可したキーボードは、挿すだけで接続
  if ('hid' in navigator) {
    navigator.hid.addEventListener('connect', e => {
      if (VIA.isViaDevice(e.device) && (!state.dev || state.dev.isMock)) {
        toast(t('plugged', { name: e.device.productName }));
        connect(new ViaDevice(e.device));
      }
    });
    navigator.hid.addEventListener('disconnect', e => {
      if (state.dev && !state.dev.isMock && state.dev.hid === e.device) {
        disconnect(true);
        toast(t('unplugged', { name: e.device.productName }));
      }
    });
  } else {
    $('#btnConnect').disabled = true;
  }
  // ZMK（USB）: 挿すだけで接続（ブラウザ版は、一度許可したキーボードだけ）
  if (ZMK.hasSerial()) {
    navigator.serial.addEventListener('connect', e => { if (isKnownZmkPort(e.target)) autoConnectZmk([e.target]); });
  }

  // ZMK: 変更は少し待ってからまとめて保存する。その前に閉じようとしたら、保存してから閉じる
  let closing = false;
  window.addEventListener('beforeunload', e => {
    const z = state.zmk;
    if (closing || !z || !z.hasUnsaved()) return;
    e.preventDefault();
    e.returnValue = '';
    const saved = z.flushSave().catch(() => {});
    if (!IS_DESKTOP) return; // ブラウザ版は「このサイトを離れますか？」の確認が出る
    closing = true; // デスクトップ版は確認が出ないので、保存できしだい閉じる（2回目は止めない）
    Promise.race([saved, sleep(5000)]).then(() => window.close());
  });
}

/** ZMK の標準の USB ID のポートか、前に接続したことのあるポートか */
function isKnownZmkPort(port) {
  if (ZMK.isZmkPort(port)) return true;
  let key = null;
  try { key = localStorage.getItem('kmzmkport'); } catch (_) {}
  const info = port.getInfo ? port.getInfo() : {};
  return !!key && !!info.usbVendorId && devKey(info.usbVendorId, info.usbProductId) === key;
}

async function autoConnect() {
  if ('hid' in navigator) {
    const devices = (await navigator.hid.getDevices()).filter(VIA.isViaDevice);
    if (devices.length) { await connect(new ViaDevice(devices[0])); return; }
  }
  if (ZMK.hasSerial()) {
    await autoConnectZmk((await navigator.serial.getPorts()).filter(isKnownZmkPort));
  }
}

if (window.desktop && window.desktop.setLanguage) window.desktop.setLanguage(I18N.lang);
bindUI();
applyWallpaper();
applyTexts();
autoConnect();
