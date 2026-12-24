'use strict';
/*
 * ZMK Studio 対応（XIAO BLE / nRF52840 などの ZMK キーボード）
 *
 *  - 通信: USB シリアル（Web Serial）または Bluetooth（Web Bluetooth の GATT）
 *  - メッセージ: protobuf（zmk-studio-messages の studio.proto）を
 *    0xAB(開始) / 0xAC(エスケープ) / 0xAD(終了) で区切って送受信
 *  - ZMK のキー割り当て（動作 ID + 引数2つ）は、できるものは QMK のキーコードに変換して
 *    今の画面でそのまま扱う。変換できないもの（Bluetooth 切替など）は 0x8000 以降の番号を割り当てる
 */
const { ZPB, ZFRAME, ZMK, ZmkDevice } = (() => {
const trz = (key, vars) => (typeof I18N !== 'undefined' ? I18N.t(key, vars) : key);
const sleep = ms => new Promise(r => setTimeout(r, ms));
/** 画面側が原因を見分けられるように印（locked / noResponse / busy など）を付けたエラー */
const zerr = (key, props = {}, vars) => Object.assign(new Error(trz(key, vars)), props);
const SLOW = { timeout: 30000, retry: 0 }; // 保存・初期化はフラッシュに書き込むので、長めに待つ
const noResponse = () => zerr('via.noResponse', { noResponse: true });

/* ================= protobuf（必要な分だけの最小実装） ================= */
const ZPB = (() => {
  /** 64bit varint を (hi, lo) の 32bit 2つで書く */
  function pushVarint64(out, hi, lo) {
    while (hi || lo > 0x7f) {
      out.push((lo & 0x7f) | 0x80);
      lo = ((lo >>> 7) | (hi << 25)) >>> 0;
      hi >>>= 7;
    }
    out.push(lo);
  }
  function pushVarint(out, n) {
    if (n < 0) { pushVarint64(out, 0xffffffff, n >>> 0); return; } // 負の int32 は 10 バイト
    while (n > 0x7f) { out.push((n % 128) | 0x80); n = Math.floor(n / 128); }
    out.push(n);
  }
  const zigzag = n => (n >= 0 ? n * 2 : -n * 2 - 1);
  const unzigzag = n => (n % 2 ? -(n + 1) / 2 : n / 2);
  const utf8 = new TextEncoder();
  const utf8d = new TextDecoder();

  /**
   * fields: [[番号, 型, 値], ...]
   *   型 'v' = varint, 's' = sint32, 'str' = 文字列, 'b' = bytes, 'm' = 入れ子（値も fields）, 'pk' = packed varint 配列
   */
  function encode(fields) {
    const out = [];
    for (const [no, type, val] of fields) {
      if (val == null) continue;
      if (type === 'v' || type === 's') {
        pushVarint(out, no << 3);
        pushVarint(out, type === 's' ? zigzag(val) : (typeof val === 'boolean' ? +val : val));
      } else {
        let bytes;
        if (type === 'str') bytes = utf8.encode(val);
        else if (type === 'b') bytes = val;
        else if (type === 'm') bytes = encode(val);
        else if (type === 'pk') { const a = []; val.forEach(v => pushVarint(a, v)); bytes = a; }
        pushVarint(out, (no << 3) | 2);
        pushVarint(out, bytes.length);
        for (const b of bytes) out.push(b);
      }
    }
    return Uint8Array.from(out);
  }

  /** → { 番号: [値...] }（varint は Number、長さ付きは Uint8Array） */
  function decode(buf) {
    const d = {};
    let i = 0;
    const varint = () => {
      let n = 0, lo = 0, shift = 0, len = 0, b;
      do {
        if (i >= buf.length) throw new Error('protobuf: truncated');
        b = buf[i++];
        if (shift < 32) lo = (lo | ((b & 0x7f) << shift)) >>> 0;
        n += (b & 0x7f) * Math.pow(2, shift);
        shift += 7; len++;
      } while (b & 0x80);
      return len >= 10 ? lo | 0 : n; // 10 バイト = 負の数 → 下位 32bit を符号付きで
    };
    while (i < buf.length) {
      const key = varint();
      const no = Math.floor(key / 8), wt = key & 7;
      let v;
      if (wt === 0) v = varint();
      else if (wt === 2) { const len = varint(); v = buf.subarray(i, i + len); i += len; }
      else if (wt === 5) { v = buf[i] | (buf[i + 1] << 8) | (buf[i + 2] << 16) | (buf[i + 3] << 24); i += 4; }
      else if (wt === 1) { i += 8; continue; }
      else throw new Error('protobuf: wire type ' + wt);
      (d[no] = d[no] || []).push(v);
    }
    return d;
  }
  const has = (d, no) => !!(d && d[no]);
  const num = (d, no, def = 0) => (d && d[no] ? d[no][d[no].length - 1] : def);
  const int32 = (d, no) => num(d, no) | 0;
  const sint = (d, no) => unzigzag(num(d, no));
  const str = (d, no) => (d && d[no] ? utf8d.decode(d[no][d[no].length - 1]) : '');
  const msg = (d, no) => (d && d[no] ? decode(d[no][d[no].length - 1]) : null);
  const msgs = (d, no) => (d && d[no] ? d[no].map(decode) : []);
  /** repeated uint32（packed でもそうでなくても読む） */
  function nums(d, no) {
    const out = [];
    for (const v of (d && d[no]) || []) {
      if (typeof v === 'number') out.push(v);
      else out.push(...unpack(v));
    }
    return out;
  }
  function unpack(bytes) {
    const out = [];
    let i = 0;
    while (i < bytes.length) {
      let n = 0, shift = 0, b;
      do { b = bytes[i++]; n += (b & 0x7f) * Math.pow(2, shift); shift += 7; } while (b & 0x80);
      out.push(n);
    }
    return out;
  }

  return { encode, decode, has, num, int32, sint, str, msg, msgs, nums, zigzag, unzigzag };
})();

/* ================= フレーミング ================= */
const ZFRAME = (() => {
  const SOF = 0xab, ESC = 0xac, EOF = 0xad;
  function encode(payload) {
    const out = [SOF];
    for (const b of payload) {
      if (b === SOF || b === ESC || b === EOF) out.push(ESC);
      out.push(b);
    }
    out.push(EOF);
    return Uint8Array.from(out);
  }
  /** 受信したバイト列を少しずつ渡すと、1 フレーム揃うたびに onFrame を呼ぶ */
  function decoder(onFrame) {
    let state = 0, data = []; // 0: 待機, 1: データ中, 2: エスケープ直後
    return chunk => {
      for (const b of chunk) {
        if (state === 0) { if (b === SOF) { state = 1; data = []; } }
        else if (state === 2) { data.push(b); state = 1; }
        else if (b === ESC) state = 2;
        else if (b === EOF) { state = 0; onFrame(Uint8Array.from(data)); }
        else if (b === SOF) data = [];
        else data.push(b);
      }
    };
  }
  // キーボード側の受信がどこで止まっていても、これを先に送れば次のフレームの先頭から読み直せる
  const RESYNC = [EOF, SOF, EOF];
  return { encode, decoder, RESYNC };
})();

/* ================= 通信路 ================= */
/** USB シリアル（ZMK の studio-rpc-usb-uart） */
class ZmkSerialTransport {
  constructor(port) {
    this.port = port;
    const info = port.getInfo ? port.getInfo() : {};
    this.vendorId = info.usbVendorId || 0;
    this.productId = info.usbProductId || 0;
    this.kind = 'usb';
    this.label = 'USB';
  }
  async open(onData, onClose) {
    if (!this.port.readable) {
      try { await this.port.open({ baudRate: 12500 }); } catch (e) {
        if (e && e.name === 'NetworkError') throw zerr('zmk.portBusy', { busy: true, cause: e }); // 使用中か、権限がない
        throw e;
      }
    }
    this.reader = this.port.readable.getReader();
    this.writer = this.port.writable.getWriter();
    (async () => {
      try {
        for (;;) {
          const { value, done } = await this.reader.read();
          if (done) break;
          if (value) onData(value);
        }
      } catch (_) { /* 切断 */ }
      if (!this.closing) onClose();
    })();
  }
  /**
   * ZMK の受信バッファは標準で 30 バイトしかなく、一度に届くとあふれた分は捨てられる。
   * 長いものは分けて、キーボードが読み終わるだけの間をあけて送る
   */
  async write(bytes) {
    for (let i = 0; i < bytes.length; i += 28) {
      if (i) await sleep(12);
      await this.writer.write(bytes.slice(i, i + 28));
    }
  }
  async close() {
    this.closing = true;
    try { await this.reader.cancel(); } catch (_) {}
    try { this.reader.releaseLock(); } catch (_) {}
    try { this.writer.releaseLock(); } catch (_) {}
    try { await this.port.close(); } catch (_) {}
  }
}

/** Bluetooth（GATT） */
class ZmkGattTransport {
  constructor(device) {
    this.device = device;
    this.vendorId = 0;
    this.productId = 0;
    this.kind = 'ble';
    this.label = 'Bluetooth';
  }
  async open(onData, onClose) {
    const gatt = this.device.gatt.connected ? this.device.gatt : await this.device.gatt.connect();
    let svc;
    try { svc = await gatt.getPrimaryService(ZMK.BLE_SERVICE); } catch (e) {
      if (e && e.name === 'NotFoundError') throw zerr('zmk.bleNoStudio', { noStudio: true, cause: e });
      throw e;
    }
    this.chr = await svc.getCharacteristic(ZMK.BLE_RPC_CHR);
    this.onValue = ev => { const v = ev.target.value; if (v) onData(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)); };
    this.onDisc = () => { if (!this.closing) onClose(); };
    try { await this.chr.stopNotifications(); } catch (_) {}
    await this.chr.startNotifications();
    this.chr.addEventListener('characteristicvaluechanged', this.onValue);
    this.device.addEventListener('gattserverdisconnected', this.onDisc);
  }
  async write(bytes) {
    // 1 回に送るのは 20 バイトまで（分けて送っても、キーボード側はフレームの区切りでつなげ直す）。
    // ZMK 側は「応答つきの書き込み」だけに対応。応答を待ってから次を送るので、受信バッファもあふれない
    const c = this.chr;
    const withResponse = !!c.writeValueWithResponse && (!c.properties || c.properties.write);
    for (let i = 0; i < bytes.length; i += 20) {
      const part = bytes.slice(i, i + 20);
      await (withResponse ? c.writeValueWithResponse(part) : c.writeValueWithoutResponse(part));
    }
  }
  async close() {
    this.closing = true;
    try { this.chr.removeEventListener('characteristicvaluechanged', this.onValue); } catch (_) {}
    try { this.device.removeEventListener('gattserverdisconnected', this.onDisc); } catch (_) {}
    try { this.device.gatt.disconnect(); } catch (_) {}
  }
}

/* ================= キーコードの変換表 ================= */
// QMK のメディアキー → HID Consumer ページ（ZMK の C_xxx）
const QMK_TO_CONSUMER = {
  0xa5: 0x30, 0xa6: 0x32, 0xa8: 0xe2, 0xa9: 0xe9, 0xaa: 0xea, 0xab: 0xb5, 0xac: 0xb6, 0xad: 0xb7,
  0xae: 0xcd, 0xb2: 0x192, 0xb4: 0x221, 0xb6: 0x224, 0xb7: 0x225, 0xb9: 0x227, 0xbd: 0x6f, 0xbe: 0x70,
};
const CONSUMER_TO_QMK = Object.fromEntries(Object.entries(QMK_TO_CONSUMER).map(([q, c]) => [c, +q]));
// QMK のマウスボタン → ZMK &mkp の値
const QMK_TO_MKP = { 0xd1: 1, 0xd2: 2, 0xd3: 4 };
const MKP_TO_QMK = { 1: 0xd1, 2: 0xd2, 4: 0xd3 };
// よく使う動作（表示名 → 役割）
const ZMK_ROLES = {
  'Key Press': 'kp', 'Mod-Tap': 'mt', 'Layer-Tap': 'lt', 'Momentary Layer': 'mo', 'Toggle Layer': 'tog',
  'To Layer': 'to', 'Sticky Layer': 'sl', 'Sticky Key': 'sk', 'Transparent': 'trans', 'None': 'none',
  'Bootloader': 'boot', 'Reset': 'reset', 'Caps Word': 'cw', 'Key Repeat': 'rep', 'Grave/Escape': 'gresc',
  'Mouse Key Press': 'mkp',
};
const QMK_FIXED = { trans: 0x01, none: 0x00, boot: 0x7c00, reset: 0x7c01, cw: 0x7c73, rep: 0x7c79, gresc: 0x7c16 };
const RAW_BASE = 0x8000;

const HID = {
  make: (page, id, mods = 0) => mods * 0x1000000 + page * 0x10000 + id,
  page: u => Math.floor(u / 0x10000) & 0xff,
  id: u => u % 0x10000,
  mods: u => Math.floor(u / 0x1000000) & 0xff,
};
const isHidKey = c => (c >= 0x04 && c <= 0xa4) || (c >= 0xe0 && c <= 0xe7);
// F13〜F24 や日本語キー（変換・無変換・かな・¥ など）。標準設定の ZMK は、これらの書き込みを Studio からは受け付けない
const isExtUsage = u => HID.page(u) === 0x07 && HID.id(u) > 0x67 && HID.id(u) < 0xe0;
// QMK の修飾 5bit（bit4 = 右）⇔ ZMK の修飾 8bit（下位4bit = 左、上位4bit = 右）
const qmkModsToZmk = m => ((m & 0x10) ? (m & 0x0f) << 4 : m & 0x0f);
const zmkModsToQmk = z => {
  const lo = z & 0x0f, hi = z >> 4;
  if (lo && hi) return null;
  return hi ? hi | 0x10 : lo;
};
/** 修飾キーだけの割り当て（Mod-Tap の長押し側など）→ HID 用途（LSHIFT など + 暗黙の修飾） */
function modsToUsage(zmods) {
  if (!zmods) return null;
  let i = 0;
  while (!(zmods & (1 << i))) i++;
  return HID.make(0x07, 0xe0 + i, zmods & ~(1 << i));
}
function usageToMods(u) {
  if (HID.page(u) !== 0x07) return null;
  const id = HID.id(u);
  if (id < 0xe0 || id > 0xe7) return null;
  return (1 << (id - 0xe0)) | HID.mods(u);
}

/* ================= ZMK キーボード ================= */
class ZmkDevice {
  constructor(transport) {
    this.t = transport;
    this.isZmk = true;
    this.isMock = false;
    this.vendorId = transport.vendorId;
    this.productId = transport.productId;
    this.name = 'ZMK';
    this.reqId = Math.floor(Math.random() * 127); // 前回の接続への応答が遅れて届いても取り違えないように
    this.pending = new Map();
    this.queue = Promise.resolve();
    this.writing = Promise.resolve();
    this.timeout = transport.kind === 'ble' ? 6000 : 2500;
    this.synced = false;      // キーボード側の受信が、フレームの途中で止まっていないと分かっているか
    this.closed = false;
    this.onNotify = null;     // (type, value) => void
    this.onDisconnect = null;
    this.onSaveError = null;
    this.behaviors = new Map(); // id → { id, name, sets }
    this.roles = {};            // 役割 → 動作 ID
    this.raw = [];              // RAW_BASE + n → { b, p1, p2 }
    this.rawIndex = new Map();
    this.extKeys = null;        // F13〜・日本語キーを書き込めるか（null = まだ試していない）
    this.probed = new Map();    // 書き戻せるか試した結果
    this.saveTimer = null;
    this.saving = null;
    this.dirty = false;
  }

  /* ---- RPC ---- */
  async open() {
    const feed = ZFRAME.decoder(f => this.onFrame(f));
    await this.t.open(feed, () => this.lost());
    // 挿した直後はまだ応答できないことがあるため、何度か試す
    let info = null;
    for (let i = 0; !info; i++) {
      try { info = await this.call({ core: [[1, 'v', true]] }, { timeout: this.t.kind === 'ble' ? 4000 : 1200, retry: 0 }); }
      catch (e) { if (!e.noResponse || this.closed || i >= 3) throw e; }
    }
    const di = ZPB.msg(info.core, 1);
    this.name = ZPB.str(di, 1) || 'ZMK Keyboard';
    this.serial = Array.from((di && di[2] && di[2][0]) || []).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  onFrame(frame) {
    let resp;
    try { resp = ZPB.decode(frame); } catch (_) { return; }
    if (ZPB.has(resp, 1)) {
      const rr = ZPB.msg(resp, 1);
      const id = ZPB.num(rr, 1);
      const p = this.pending.get(id);
      if (!p) return;
      this.pending.delete(id);
      clearTimeout(p.timer);
      this.synced = true;
      const meta = ZPB.msg(rr, 2);
      if (meta && ZPB.has(meta, 2)) {
        const cond = ZPB.num(meta, 2);
        p.reject(cond === 1 ? zerr('zmk.locked', { locked: true }) : zerr('zmk.rpcError', {}, { code: cond }));
      } else if (meta && ZPB.has(meta, 1)) p.reject(noResponse());
      else p.resolve({ core: ZPB.msg(rr, 3), behaviors: ZPB.msg(rr, 4), keymap: ZPB.msg(rr, 5) });
    } else if (ZPB.has(resp, 2)) {
      const n = ZPB.msg(resp, 2);
      const core = ZPB.msg(n, 2), km = ZPB.msg(n, 5);
      if (core && ZPB.has(core, 1) && this.onNotify) this.onNotify('lock', ZPB.num(core, 1) === 1);
      if (km && ZPB.has(km, 1) && this.onNotify) this.onNotify('unsaved', !!ZPB.num(km, 1));
    }
  }
  /**
   * 要求を送って応答を待つ。sub: { core | behaviors | keymap: fields }
   * キーボードの受信バッファは小さく、続けて送ると取りこぼすので、必ず前の応答を待ってから次を送る。
   * 応答がないときは1回だけ送り直す（どの要求も、2回届いて困ることはない）
   */
  call(sub, { timeout = this.timeout, retry = 1 } = {}) {
    const job = this.queue.then(async () => {
      for (let i = 0; ; i++) {
        try { return await this.send(sub, timeout); }
        catch (e) { if (!e.noResponse || this.closed || i >= retry) throw e; }
      }
    });
    this.queue = job.catch(() => {});
    return job;
  }
  send(sub, timeout) {
    if (this.closed) return Promise.reject(noResponse());
    const id = this.reqId = (this.reqId % 127) + 1; // 127 までなら 1 バイトで送れる
    const fields = [[1, 'v', id]];
    if (sub.core) fields.push([3, 'm', sub.core]);
    if (sub.behaviors) fields.push([4, 'm', sub.behaviors]);
    if (sub.keymap) fields.push([5, 'm', sub.keymap]);
    let bytes = ZFRAME.encode(ZPB.encode(fields));
    if (!this.synced) bytes = Uint8Array.from([...ZFRAME.RESYNC, ...bytes]); // 前の通信が途中で切れているかもしれない
    return new Promise((resolve, reject) => {
      const fail = e => { clearTimeout(timer); this.pending.delete(id); this.synced = false; reject(e); };
      const timer = setTimeout(() => fail(noResponse()), timeout);
      this.pending.set(id, { resolve, reject, timer });
      // 返事は「書き込みが終わった」という知らせより先に届くことがある。Bluetooth では書き込みが
      // 重なるとエラーになるので、前の書き込みが終わるのを待つ（待つ間にあきらめた要求は送らない）
      this.writing = this.writing.then(() => (this.pending.has(id) ? this.t.write(bytes) : undefined)).catch(fail);
    });
  }
  failAll(err) {
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(err); }
    this.pending.clear();
  }
  /** ケーブルが抜けた・Bluetooth が切れた */
  lost() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.saveTimer);
    this.failAll(noResponse());
    if (this.onDisconnect) this.onDisconnect();
  }
  async close() {
    if (!this.closed) await this.flushSave().catch(() => {});
    this.closed = true;
    clearTimeout(this.saveTimer);
    this.failAll(noResponse());
    await this.t.close();
  }

  /* ---- ロック ---- */
  async isUnlocked() {
    const r = await this.call({ core: [[2, 'v', true]] });
    return ZPB.num(r.core, 2) === 1;
  }

  /* ---- 読み込み ---- */
  /** 動作の一覧・物理配列・キーマップを読み込み、配列定義（VIA 形式に近い形）を返す */
  async load(progress) {
    const list = await this.call({ behaviors: [[1, 'v', true]] });
    const ids = ZPB.nums(ZPB.msg(list.behaviors, 1), 1);
    let n = 0;
    this.behaviors.clear();
    this.roles = {};
    for (const id of ids) {
      let d = null;
      try { d = ZPB.msg((await this.call({ behaviors: [[2, 'm', [[1, 'v', id]]]] })).behaviors, 2); }
      catch (e) { if (e.locked || e.noResponse) throw e; } // 説明を返せない動作が混ざっていても、ほかは使えるように続ける
      const sets = ZPB.msgs(d, 3).map(s => ({ param1: ZPB.msgs(s, 1).map(parseValue), param2: ZPB.msgs(s, 2).map(parseValue) }));
      const b = { id, name: ZPB.str(d, 2) || `#${id}`, sets };
      this.behaviors.set(id, b);
      const role = ZMK_ROLES[b.name];
      if (role && this.roles[role] == null) this.roles[role] = id;
      if (progress) progress(++n / (ids.length + 2));
    }
    const pl = await this.call({ keymap: [[6, 'v', true]] });
    const pls = ZPB.msg(pl.keymap, 6);
    this.layouts = ZPB.msgs(pls, 2).map(l => ({ name: ZPB.str(l, 1), keys: ZPB.msgs(l, 2).map(parseKey) }));
    this.activeLayout = ZPB.num(pls, 1);
    await this.readKeymapRaw();
    if (progress) progress(1);
    return this.definition();
  }
  async readKeymapRaw() {
    const r = await this.call({ keymap: [[1, 'v', true]] });
    this.setKeymapFrom(ZPB.msg(r.keymap, 1));
  }
  setKeymapFrom(km) {
    this.layers = ZPB.msgs(km, 1).map(l => ({
      id: ZPB.num(l, 1),
      name: ZPB.str(l, 2),
      bindings: ZPB.msgs(l, 3).map(b => ({ b: ZPB.sint(b, 1), p1: ZPB.num(b, 2), p2: ZPB.num(b, 3) })),
    }));
    this.availableLayers = ZPB.num(km, 2);
  }
  definition() {
    const layout = this.layouts[this.activeLayout] || this.layouts[0] || { keys: [] };
    const count = Math.max(layout.keys.length, ...this.layers.map(l => l.bindings.length), 1);
    const keys = layout.keys.map((k, i) => ({
      row: 0, col: i, x: k.x, y: k.y, w: k.w, h: k.h, r: k.r, rx: k.rx, ry: k.ry, option: null, line: Math.round(k.y),
    }));
    return { name: this.name, zmk: true, matrix: { rows: 1, cols: count }, layouts: { keymap: [] }, keys };
  }
  async setActiveLayout(index) {
    const r = await this.call({ keymap: [[7, 'v', index]] });
    const res = ZPB.msg(r.keymap, 7);
    if (!ZPB.has(res, 1)) throw new Error(trz('zmk.rpcError', { code: ZPB.num(res, 2) }));
    this.activeLayout = index;
    this.setKeymapFrom(ZPB.msg(res, 1));
    this.scheduleSave(); // 選んだ配列も、保存しないと再起動で元に戻る
    return this.definition();
  }

  /* ---- 画面側と同じ形のインターフェース ---- */
  getProtocolVersion() { return 0; }
  getVialInfo() { return null; }
  getLayerCount() { return this.layers.length; }
  async readKeymap(layers, rows, cols, progress) {
    const out = new Uint16Array(layers * rows * cols);
    this.layers.slice(0, layers).forEach((l, li) => l.bindings.slice(0, cols).forEach((b, i) => { out[li * cols + i] = this.toCode(b); }));
    if (progress) progress(1);
    return out;
  }
  async setKeycode(layer, row, col, code) {
    const b = this.fromCode(code);
    if (!b) throw zerr('zmk.unsupported', { rejected: true });
    const res = await this.sendBinding(layer, col, b);
    if (res !== 0) {
      if (res === 3 && this.extKeyIn(b)) throw zerr('zmk.extKey', { rejected: true, extKey: true });
      throw zerr(['zmk.badLocation', 'zmk.badBehavior', 'zmk.badParams'][res - 1] || 'zmk.rpcError', { rejected: true }, { code: res });
    }
    this.layers[layer].bindings[col] = b;
    this.scheduleSave();
  }
  /** → 0: 成功 / 1: 位置が不正 / 2: 動作が不正 / 3: 引数が不正 */
  async sendBinding(layer, col, b) {
    const nz = f => f.filter(x => x[2] !== 0); // 0 は省略できる（protobuf の既定値）
    const r = await this.call({ keymap: [[2, 'm', [
      ...nz([[1, 'v', this.layers[layer].id], [2, 'v', col]]),
      [3, 'm', nz([[1, 's', b.b], [2, 'v', b.p1], [3, 'v', b.p2]])],
    ]]] });
    const res = ZPB.num(r.keymap, 2);
    if (this.extKeyIn(b) && (res === 0 || res === 3)) this.extKeys = res === 0;
    return res;
  }
  /** 違うキーだけを書き込む。受け付けられなかったキーは飛ばして続け、その番号の一覧を返す */
  async writeKeymap(codes, progress) {
    const cols = codes.length / this.layers.length;
    const rejected = [];
    let n = 0;
    for (let l = 0; l < this.layers.length; l++) {
      for (let c = 0; c < cols; c++) {
        const code = codes[l * cols + c];
        const cur = this.layers[l].bindings[c];
        if (cur && code !== this.toCode(cur)) {
          try { await this.setKeycode(l, 0, c, code); }
          catch (e) { if (!e.rejected) throw e; rejected.push(l * cols + c); }
        }
        if (progress) progress(++n / codes.length);
      }
    }
    await this.flushSave();
    return rejected;
  }
  /** Studio で変更・保存した内容を消して、ファームウェアに書いた初期のキーマップに戻す（すぐに反映される） */
  async resetKeymap() {
    const reset = async () => {
      const r = await this.call({ core: [[4, 'v', true]] }, SLOW);
      if (!ZPB.num(r.core, 4)) throw zerr('zmk.resetFailed');
      clearTimeout(this.saveTimer);
      this.dirty = false;
      await this.readKeymapRaw(); // レイヤーの数や順番も初期状態に戻る
    };
    await this.flushSave().catch(e => { if (e.locked || e.noResponse) throw e; });
    const before = new Map(this.layers.map(l => [l.id, l.bindings.slice()]));
    await reset();
    // ZMK には、動作はそのままで引数だけを変えたキー（LSFT_T(A) → LSFT_T(B) など）の保存が初期化で消えず、
    // 再起動すると元の変更が復活してしまう不具合がある。そのキーを別の動作にしてから初期化し直すと、きちんと消える
    const R = this.roles;
    if (R.none == null || R.trans == null) return;
    let again = false;
    for (let l = 0; l < this.layers.length; l++) {
      const old = before.get(this.layers[l].id) || [];
      for (let i = 0; i < this.layers[l].bindings.length; i++) {
        const o = old[i], n = this.layers[l].bindings[i];
        if (!o || o.b !== n.b || (o.p1 === n.p1 && o.p2 === n.p2)) continue;
        await this.sendBinding(l, i, { b: R.none, p1: 0, p2: 0 });
        again = true;
      }
    }
    if (again) await reset();
  }
  getMatrixState() { return Promise.reject(new Error(trz('zmk.noTester'))); }

  /* ---- 書き込めるかどうか ---- */
  extKeyIn({ b, p1, p2 }) {
    const beh = this.behaviors.get(b);
    return !!beh && beh.sets.some(s => (isExtUsage(p1) && s.param1.some(d => d.type === 'hid')) || (isExtUsage(p2) && s.param2.some(d => d.type === 'hid')));
  }
  /** ZMK がこの割り当ての書き込みを受け付けるか（ファームウェア側の検査と同じ規則）。null = 試さないと分からない */
  accepts({ b, p1, p2 }) {
    const beh = this.behaviors.get(b);
    if (!beh) return false;
    if (!beh.sets.length) return p1 || p2 ? false : null; // 引数の説明を持たない動作
    let r = false;
    for (const s of beh.sets) {
      const a = this.paramOk(s.param1, p1), c = this.paramOk(s.param2, p2);
      if (a && c) return true;
      if (a !== false && c !== false) r = null;
    }
    return r;
  }
  paramOk(descs, v) {
    if (!descs.length) return v === 0;
    let r = false;
    for (const d of descs) {
      const ok = d.type === 'constant' ? d.value === v
        : d.type === 'range' ? v >= d.min && v <= d.max
        : d.type === 'layer' ? this.layerIndex(v) >= 0
        : d.type === 'hid' ? this.usageOk(d, v)
        : v === 0;
      if (ok) return true;
      if (ok === null) r = null;
    }
    return r;
  }
  usageOk(d, u) {
    const page = HID.page(u), id = HID.id(u);
    if (page === 0x0c) return id <= (d.consumerMax || 0xfff);
    if (page !== 0x07 || !id || id > 0xe7) return false;
    if (!isExtUsage(u)) return true;
    // 標準設定（HKRO）の ZMK は上限を 0xFF と答えるが、実際には受け付けない。試した結果があればそれを使う
    return d.keyboardMax && d.keyboardMax < 0xff ? id <= d.keyboardMax : this.extKeys;
  }
  /**
   * 今の割り当てを、あとで同じ内容に書き戻せるか。
   * .keymap に書いた割り当てには、Studio からは書き込めないものがある（上書きすると、初期化するまで元に戻せない）
   */
  async canWriteBack(layer, col) {
    const b = this.layers[layer].bindings[col];
    if (!b) return true;
    const known = this.accepts(b);
    if (known !== null) return known;
    const key = `${b.b}:${b.p1}:${b.p2}`;
    // 同じ内容の書き込みを頼んでみる（受け付けられても中身は変わらない）
    if (!this.probed.has(key)) this.probed.set(key, (await this.sendBinding(layer, col, b)) === 0);
    return this.probed.get(key);
  }

  /* ---- 保存 ---- */
  /** 変更をキーボードのフラッシュに保存（ZMK は保存操作をしないと再起動で戻るため、少し待ってまとめて保存） */
  scheduleSave() {
    clearTimeout(this.saveTimer);
    this.dirty = true;
    this.saveTimer = setTimeout(() => this.flushSave().catch(e => { if (!this.closed && this.onSaveError) this.onSaveError(e); }), 800);
  }
  hasUnsaved() { return !this.closed && (this.dirty || !!this.saving); }
  /** まだ保存していない変更を保存する。失敗したら「未保存」のまま残し、次の機会にやり直す */
  flushSave() {
    clearTimeout(this.saveTimer);
    if (!this.saving) {
      this.saving = (async () => {
        while (this.dirty) { // 保存中にさらに変更されたら、もう一度保存する
          this.dirty = false;
          try {
            const res = ZPB.msg((await this.call({ keymap: [[4, 'v', true]] }, SLOW)).keymap, 4);
            if (!ZPB.has(res, 1)) throw zerr('zmk.saveFailed', {}, { code: ZPB.num(res, 2) });
          } catch (e) { this.dirty = true; throw e; }
        }
      })().finally(() => { this.saving = null; });
    }
    return this.saving;
  }

  /* ---- 変換 ---- */
  layerIndex(id) { return this.layers.findIndex(l => l.id === id); }
  rawCode(b, p1, p2) {
    const key = `${b}:${p1}:${p2}`;
    if (!this.rawIndex.has(key)) {
      if (this.raw.length >= 0x7fff) return null;
      this.rawIndex.set(key, RAW_BASE + this.raw.length);
      this.raw.push({ b, p1, p2 });
    }
    return this.rawIndex.get(key);
  }
  /** ZMK の割り当て → 16bit コード */
  toCode({ b, p1, p2 }) {
    const R = this.roles;
    const role = Object.keys(R).find(k => R[k] === b);
    const tap = u => (HID.page(u) === 0x07 && HID.mods(u) === 0 && isHidKey(HID.id(u)) ? HID.id(u) : null);
    const layer = id => { const i = this.layerIndex(id); return i >= 0 && i < 32 ? i : null; };
    let c = null;
    switch (role) {
      case 'kp': {
        const page = HID.page(p1), id = HID.id(p1), m = zmkModsToQmk(HID.mods(p1));
        if (m == null) break;
        if (page === 0x07 && isHidKey(id)) c = m ? (m << 8) | id : id;
        else if (page === 0x0c && !m && CONSUMER_TO_QMK[id] != null) c = CONSUMER_TO_QMK[id];
        break;
      }
      case 'mt': {
        const zm = usageToMods(p1), m = zm == null ? null : zmkModsToQmk(zm), t = tap(p2);
        if (m && t != null) c = 0x2000 | (m << 8) | t;
        break;
      }
      case 'lt': { const l = layer(p1), t = tap(p2); if (l != null && l < 16 && t != null) c = 0x4000 | (l << 8) | t; break; }
      case 'mo': { const l = layer(p1); if (l != null) c = 0x5220 + l; break; }
      case 'tog': { const l = layer(p1); if (l != null) c = 0x5260 + l; break; }
      case 'to': { const l = layer(p1); if (l != null) c = 0x5200 + l; break; }
      case 'sl': { const l = layer(p1); if (l != null) c = 0x5280 + l; break; }
      case 'sk': { const zm = usageToMods(p1), m = zm == null ? null : zmkModsToQmk(zm); if (m) c = 0x52a0 | m; break; }
      case 'mkp': if (MKP_TO_QMK[p1]) c = MKP_TO_QMK[p1]; break;
      default: if (role && QMK_FIXED[role] != null) c = QMK_FIXED[role];
    }
    return c != null ? c : this.rawCode(b, p1, p2);
  }
  /** 16bit コード → ZMK の割り当て（使えないものは null） */
  fromCode(code) {
    if (code >= RAW_BASE) { const r = this.raw[code - RAW_BASE]; return r ? { ...r } : null; }
    const R = this.roles;
    const B = (role, p1 = 0, p2 = 0) => (R[role] != null ? { b: R[role], p1, p2 } : null);
    const lid = n => (this.layers[n] ? this.layers[n].id : null);
    for (const [role, c] of Object.entries(QMK_FIXED)) if (c === code) return B(role);
    if (code <= 0xff) {
      if (isHidKey(code)) return B('kp', HID.make(0x07, code));
      if (QMK_TO_CONSUMER[code] != null) return B('kp', HID.make(0x0c, QMK_TO_CONSUMER[code]));
      if (QMK_TO_MKP[code] != null) return B('mkp', QMK_TO_MKP[code]);
      return null;
    }
    if (code <= 0x1fff) { const k = code & 0xff; return isHidKey(k) ? B('kp', HID.make(0x07, k, qmkModsToZmk((code >> 8) & 0x1f))) : null; }
    if (code <= 0x3fff) {
      const k = code & 0xff, u = modsToUsage(qmkModsToZmk((code >> 8) & 0x1f));
      return isHidKey(k) && u != null ? B('mt', u, HID.make(0x07, k)) : null;
    }
    if (code <= 0x4fff) { const k = code & 0xff, l = lid((code >> 8) & 0x0f); return isHidKey(k) && l != null ? B('lt', l, HID.make(0x07, k)) : null; }
    const fn = { 0x5220: 'mo', 0x5260: 'tog', 0x5200: 'to', 0x5280: 'sl' };
    const base = code & 0xffe0;
    if (fn[base]) { const l = lid(code & 0x1f); return l != null ? B(fn[base], l) : null; }
    if (base === 0x52a0) { const u = modsToUsage(qmkModsToZmk(code & 0x1f)); return u != null ? B('sk', u) : null; }
    return null;
  }
  canEncode(code) { return !this.whyNot(code); }
  /** 割り当てられない理由（割り当てられるなら null） */
  whyNot(code) {
    const b = this.fromCode(code);
    if (b && this.accepts(b) !== false) return null;
    return trz(b && this.extKeyIn(b) ? 'zmk.extKey' : 'zmk.unsupported');
  }

  /** 0x8000 以降（QMK で表せない ZMK の割り当て）の表示 */
  describeRaw(code) {
    const r = this.raw[code - RAW_BASE];
    if (!r) return null;
    const b = this.behaviors.get(r.b);
    if (!b) return { expr: `ZMK(${r.b}, ${hex(r.p1)}, ${hex(r.p2)})`, main: '?', sub: '', kind: 'unknown', title: trz('zmk.unknownBinding') };
    const name = b.name;
    const [v1, v2] = this.paramLabels(r);
    let main;
    if (MOVERS[name]) main = `${MOVERS[name]} ${moveArrow(name, r.p1)}`;
    else if (name === 'Bluetooth') main = btLabel(v1, r.p2);
    else if (name === 'Output Selection') main = { 'USB Output': 'USB', 'BLE Output': 'BLE', 'Toggle Outputs': 'USB⇔\nBLE', 'No Output': 'Out ✕' }[v1] || v1;
    else if (this.isHidPair(r)) return { expr: `ZMK(${r.b}, ${hex(r.p1)}, ${hex(r.p2)})`, main: v2, sub: v1, kind: 'zmk', title: `${name}: ${v1} / ${v2}` };
    else main = [v1, v2].filter(Boolean).join(' ') || shortName(name);
    return { expr: `ZMK(${r.b}, ${hex(r.p1)}, ${hex(r.p2)})`, main, sub: main === shortName(name) ? '' : shortName(name), kind: 'zmk', title: name };
  }
  /** 長押し・タップ型（引数が2つともキー）の独自動作か */
  isHidPair({ b }) {
    const beh = this.behaviors.get(b);
    return !!(beh && beh.sets.length === 1 && beh.sets[0].param1.some(d => d.type === 'hid') && beh.sets[0].param2.some(d => d.type === 'hid'));
  }
  /** 引数の値を、動作の説明（metadata）に照らして文字にする */
  paramLabels({ b, p1, p2 }) {
    const beh = this.behaviors.get(b);
    if (!beh) return [hex(p1), hex(p2)];
    const lab = (descs, v) => {
      if (!descs.length) return '';
      for (const d of descs) {
        if (d.type === 'constant' && d.value === v) return d.name;
        if (d.type === 'range' && v >= d.min && v <= d.max) return String(v);
        if (d.type === 'layer') { const i = this.layerIndex(v); return i >= 0 ? `L${i}` : `#${v}`; }
        if (d.type === 'hid') return usageLabel(this, v);
      }
      return String(v);
    };
    const set = beh.sets.find(s => matches(this, s.param1, p1) && matches(this, s.param2, p2)) || beh.sets[0] || { param1: [], param2: [] };
    return [lab(set.param1, p1), lab(set.param2, p2)];
  }
}

function parseValue(d) {
  const name = ZPB.str(d, 1);
  if (ZPB.has(d, 3)) return { name, type: 'constant', value: ZPB.num(d, 3) };
  if (ZPB.has(d, 4)) { const r = ZPB.msg(d, 4); return { name, type: 'range', min: ZPB.int32(r, 1), max: ZPB.int32(r, 2) }; }
  if (ZPB.has(d, 5)) { const h = ZPB.msg(d, 5); return { name, type: 'hid', keyboardMax: ZPB.num(h, 1), consumerMax: ZPB.num(h, 2) }; }
  if (ZPB.has(d, 6)) return { name, type: 'layer' };
  return { name, type: 'nil' };
}
function parseKey(k) {
  return {
    w: ZPB.sint(k, 1) / 100, h: ZPB.sint(k, 2) / 100, x: ZPB.sint(k, 3) / 100, y: ZPB.sint(k, 4) / 100,
    r: ZPB.sint(k, 5) / 100, rx: ZPB.sint(k, 6) / 100, ry: ZPB.sint(k, 7) / 100,
  };
}
function matches(dev, descs, v) {
  if (!descs.length) return v === 0;
  return descs.some(d => (d.type === 'constant' && d.value === v) || (d.type === 'range' && v >= d.min && v <= d.max)
    || (d.type === 'layer' && dev.layerIndex(v) >= 0) || d.type === 'hid' || (d.type === 'nil' && v === 0));
}
function usageLabel(dev, u) {
  const page = HID.page(u), id = HID.id(u), z = HID.mods(u);
  if (page === 0x07 && isHidKey(id)) {
    const words = ['LC', 'LS', 'LA', 'LG', 'RC', 'RS', 'RA', 'RG'].filter((_, i) => z & (1 << i));
    return ((words.length ? words.join('+') + ' ' : '') + KC.labelOf(id)).replace('\n', ' ');
  }
  if (page === 0x0c && CONSUMER_TO_QMK[id] != null) return KC.labelOf(CONSUMER_TO_QMK[id]).replace('\n', ' ');
  return hex(u);
}
function btLabel(v1, p2) {
  return {
    'Select Profile': `BT ${p2}`, 'Disconnect Profile': `BT ✕${p2}`, 'Next Profile': 'BT →', 'Previous Profile': 'BT ←',
    'Clear Selected Profile': 'BT Clr', 'Clear All Profiles': 'BT Clr\nAll',
  }[v1] || `BT ${v1}`;
}
// マウスの移動・スクロール（引数 = 横 16bit | 縦 16bit）。表示のみで、Studio からは割り当てられない
const MOVERS = { mouse_move: 'Mouse', mouse_scroll: 'Wheel' };
function moveArrow(name, p) {
  const x = p >> 16, y = ((p << 16) >> 16) * (name === 'mouse_scroll' ? -1 : 1); // スクロールは正の数が上
  return (x < 0 ? '←' : x > 0 ? '→' : '') + (y < 0 ? '↑' : y > 0 ? '↓' : '');
}
const SHORT = {
  'Bluetooth': 'Bluetooth', 'Output Selection': 'Output', 'Underglow': 'RGB', 'Backlight': 'Backlight', 'External Power': 'Ext Pwr',
  'Studio Unlock': 'Unlock', 'Key Toggle': 'Key Togg', 'Mouse Key Press': 'Mouse', 'Sticky Key': 'Sticky', 'Soft Off': 'Soft Off',
};
const shortName = n => SHORT[n] || (n.length > 10 ? n.slice(0, 9) + '…' : n);
const hex = n => '0x' + (n >>> 0).toString(16).toUpperCase();

const ZMK = {
  /** ZMK の標準の USB ID（1D50:615E）のポートか */
  isZmkPort(port) {
    const i = port.getInfo ? port.getInfo() : {};
    return i.usbVendorId === 0x1d50 && i.usbProductId === 0x615e;
  },
  BLE_SERVICE: '00000000-0196-6107-c967-c5cfb1c2482a',
  BLE_RPC_CHR: '00000001-0196-6107-c967-c5cfb1c2482a',
  RAW_BASE, HID, ROLES: ZMK_ROLES,
  hasSerial: () => typeof navigator !== 'undefined' && 'serial' in navigator,
  hasBluetooth: () => typeof navigator !== 'undefined' && 'bluetooth' in navigator,
  async requestSerial() {
    const port = await navigator.serial.requestPort({});
    return new ZmkDevice(new ZmkSerialTransport(port));
  },
  async requestBluetooth() {
    const dev = await navigator.bluetooth.requestDevice({ filters: [{ services: [ZMK.BLE_SERVICE] }], optionalServices: [ZMK.BLE_SERVICE] });
    return new ZmkDevice(new ZmkGattTransport(dev));
  },
  fromPort: port => new ZmkDevice(new ZmkSerialTransport(port)),
  /** 動作の引数の選択肢を並べる（画面の選択ポップアップ用） */
  paramOptions(dev, descs) {
    const out = [];
    for (const d of descs) {
      if (d.type === 'constant') out.push({ value: d.value, label: d.name });
      else if (d.type === 'range') {
        if (d.max - d.min > 64) out.push({ number: true, min: d.min, max: d.max, group: d.name }); // 多すぎるので数値で入力
        else for (let v = d.min; v <= d.max; v++) out.push({ value: v, label: String(v), group: d.name });
      }
      else if (d.type === 'layer') dev.layers.forEach((l, i) => out.push({ value: l.id, label: `L${i}`, sub: l.name, group: d.name, layer: true }));
      else if (d.type === 'hid') out.push({ hid: true, group: d.name });
      else if (d.type === 'nil') out.push({ value: 0, label: '—', group: d.name });
    }
    if (!descs.length) out.push({ value: 0, label: '—' });
    return out;
  },
  /** QMK の基本キー（0x04〜0xE7 とメディアキー）→ HID 用途 */
  qmkToUsage(q) {
    if (isHidKey(q)) return HID.make(0x07, q);
    if (QMK_TO_CONSUMER[q] != null) return HID.make(0x0c, QMK_TO_CONSUMER[q]);
    return null;
  },
  usageToQmk(u) {
    const page = HID.page(u), id = HID.id(u);
    if (HID.mods(u)) return null;
    if (page === 0x07 && isHidKey(id)) return id;
    if (page === 0x0c && CONSUMER_TO_QMK[id] != null) return CONSUMER_TO_QMK[id];
    return null;
  },
  /** 引数の組み合わせを数え上げる（キーを選ぶ引数があるとき、または多すぎるときは null） */
  combos(dev, beh, limit = 64) {
    if (MOVERS[beh.name]) return null; // 引数なしでは意味がなく、引数つきは Studio が受け付けない
    if (!beh.sets.length) return [{ p1: 0, p2: 0 }];
    const out = [];
    for (const set of beh.sets) {
      const o1 = ZMK.paramOptions(dev, set.param1), o2 = ZMK.paramOptions(dev, set.param2);
      if (o1.some(o => o.hid) || o2.some(o => o.hid)) return null;
      if (o1.some(o => o.number) || o2.some(o => o.number)) continue; // 数値で入力するものは下のカードで
      for (const a of o1) for (const b of o2) out.push({ p1: a.value, p2: b.value });
      if (out.length > limit) return null;
    }
    return out;
  },
  matches,
};

return { ZPB, ZFRAME, ZMK, ZmkDevice };
})();

if (typeof module !== 'undefined') module.exports = { ZPB, ZFRAME, ZMK, ZmkDevice };
