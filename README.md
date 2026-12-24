# Keymap Editor

Pro Micro（ATmega32U4）や Seeed XIAO RP2040 などで作った QMK キーボードのキーマップを、画面上でマウス操作で書き換えるツールです。
Seeed XIAO BLE（nRF52840）などの **ZMK** キーボードにも、ZMK Studio の通信方式で対応しています（USB / Bluetooth）。
**デスクトップアプリ版**（Windows / macOS / Linux）と、**ブラウザ版**（Chrome / Edge）の両方で動きます。中身のコードは共通です。

![画面](screenshot.png)

```
 ┌──────────── PC ────────────┐          ┌──── キーボード (Pro Micro) ────┐
 │  Keymap Editor (ブラウザ)   │  USB HID  │  QMK ファームウェア             │
 │   WebHID ── VIA プロトコル ─┼──────────┼─ Raw HID (0xFF60/0x61)         │
 │   配列定義 JSON で描画      │          │  キーマップは EEPROM に保存     │
 └────────────────────────────┘          └────────────────────────────────┘
```

## できること

| 機能 | 内容 |
|---|---|
| 自動認識 | USB に挿すだけで接続（デスクトップ版は許可操作も不要、ブラウザ版は初回のみ許可）。<br>**Vial** と **ZMK** のキーボードは配列データをキーボード自身から読み込むので、初めて挿す機種でもすぐ表示。VIA のキーボードは VID/PID で機種を判別し、保存済みの配列を表示 |
| 配列表示 | VIA 形式の配列定義（KLE 形式）を描画。分割・回転した親指キー、レイアウトオプションにも対応 |
| マウスで編集 | ① キーをクリック → ② パレットのキーをクリック（選択はそのキーのまま。設定で「次のキーへ移す」も選べます）<br>パレットからキーへドラッグ＆ドロップ／キー同士をドラッグで入れ替え<br>選択中のキーは色・光・「選択中」ラベルで強調表示 |
| 長押し・タップ | 「長押し・タップ」タブで、**長押し**（なし／Ctrl・Shift などの修飾キー／Fn レイヤー）と**タップ**（すべての基本キー）を一覧ポップアップから選ぶだけで Mod-Tap（`LCTL_T(KC_A)`）・Layer-Tap（`LT(1, KC_SPC)`）を作成。検索もできます。修飾＋キー（`LCTL(KC_C)`）、One-Shot も同様 |
| Fn キー | 「基本」タブと「レイヤー・Fn」タブから Fn キー（`MO(n)`）を選択可能。ほかに TG/TO/TT/OSL/DF |
| 直接入力 | `LT(2, KC_ENT)` や `MT(MOD_LCTL \| MOD_LSFT, KC_ESC)` のような QMK 表記で入力可能 |
| キーテスト | 押したキーが画面で光る（配線やマトリクスの確認用） |
| 保存 | キーマップの JSON 書き出し／読み込み、QMK `keymap.c` 形式でコピー |
| デモ | 実機なしで仮想キーボードを使って操作を試せる |
| ZMK | XIAO BLE（nRF52840）などの ZMK キーボードを **ZMK Studio** の方式で接続（USB シリアル / Bluetooth）。配列はキーボードから読み込み、変更は自動で保存。Bluetooth のプロファイル切り替えなど ZMK だけの動作は「ZMK」タブから |
| 言語 | 日本語 / English（⚙ 設定から切り替え） |
| 背景 | 標準・かわいい・歯車・メカの 4 種類と、好きな画像（16:9 / 1920×1080 推奨。自動で切り抜き）から選択。画面の配色も背景に合わせて変わります |

変更はその場でキーボードに書き込まれ、抜き差ししても保持されます（書き込みボタンは不要）。

## デスクトップアプリ版（Electron）

### 使う

**ダウンロード**：[Releases ページ](https://github.com/happytaan/keymap-editor/releases/latest) から、使う OS のファイルを取ってください（期限なしで置いてあります）。

| OS | ファイル | 使い方 |
|---|---|---|
| Windows | `Keymap Editor-Setup-x.y.z.exe` | インストーラー。スタートメニューに登録されます |
| Windows | `Keymap Editor-Portable-x.y.z.exe` | インストール不要。ダブルクリックで起動 |
| macOS | `Keymap Editor-x.y.z-arm64.dmg`（Apple シリコン）／ `...x.y.z.dmg`（Intel） | 開いてアプリケーションフォルダへドラッグ |
| Linux | `Keymap Editor-x.y.z.AppImage` | 実行権限を付けて起動（「ブラウザ版の起動方法」にある udev 設定も必要） |

- コード署名をしていないため、初回起動時に警告が出ます。
  - Windows：「Windows によって PC が保護されました」→「詳細情報」→「実行」
  - macOS：アプリを右クリック →「開く」（または「システム設定 → プライバシーとセキュリティ」で許可）
- ブラウザ版と違い、**キーボードを挿すだけで自動認識**します（許可ダイアログなし）。複数つないでいるときは「キーボードを接続」から選べます。

### 開発時に起動する

```bash
npm install
```

```bash
npm start
```

### 配布ファイルを作る

その OS 向けのファイルは、その OS 上で作るのが確実です。

```bash
npm run dist
```

`dist/` フォルダに出力されます。OS を指定するときは `npm run dist:win` / `dist:mac` / `dist:linux` を使います。

- Windows のインストーラー（Setup.exe）を Mac / Linux で作るには Wine が必要です（Portable.exe は不要）。
- macOS 版（.dmg）は Mac 上でしか作れません。

**3 OS 分をまとめて作る（GitHub Actions）**：`.github/workflows/build.yml` により、push するたびに Windows・macOS・Linux 版が自動でビルドされ、
実行結果ページの「Artifacts」からダウンロードできます（こちらは 90 日で消えます）。

**新しいバージョンを公開する**：`package.json` の `version` を上げて `main` に取り込んだあと、GitHub の「Releases」→「Draft a new release」で
`v1.2.0` のようなタグを付けて公開（Publish release）します。自動でビルドが走り、3 OS 分のファイルがその Release に添付されます（期限なし）。
Mac 版がビルド用マシンの混雑で止まったときは、Actions の実行結果から「Re-run failed jobs」でやり直すと、添付も行われます。

## ブラウザ版の起動方法

WebHID はセキュアな環境（`localhost` か `https`）でしか動かないため、ローカルサーバーで開きます。

```bash
cd keymap-editor
```

```bash
python3 -m http.server 8000
```

Chrome / Edge で `http://localhost:8000` を開き、「キーボードを接続」を押します。

- Firefox / Safari は WebHID 非対応です（デモは動きます）。
- **Linux** の場合は hidraw の権限が必要です。`/etc/udev/rules.d/99-keyboard.rules` に次の 1 行を書いてから再接続してください。

  ```
  KERNEL=="hidraw*", SUBSYSTEM=="hidraw", MODE="0660", TAG+="uaccess"
  ```

## キーボード側（ファームウェア）の準備

画面から書き換えるには、次のいずれかのファームウェアが必要です。

| | VIA（QMK 本家） | Vial（QMK の派生版） | ZMK Studio |
|---|---|---|---|
| 主なマイコン | Pro Micro（ATmega32U4）、XIAO RP2040 など | 同左 | XIAO BLE（nRF52840）、nice!nano など |
| キーマップの読み書き | ○ | ○ | ○ |
| 初めて挿す機種の配列表示 | 配列定義 JSON を一度読み込む必要あり | **キーボードから自動で読み込み（JSON 不要）** | **キーボードから自動で読み込み** |
| QK_BOOT の割り当て・キーテスト | そのまま使える | ロック解除が必要（下記） | 割り当ては可（接続時にロック解除）。キーテストは不可 |

QMK（VIA / Vial）では、キーマップは EEPROM（RP2040 ではフラッシュで代用）に置かれ、USB 経由で読み書きできるようになります。ZMK はフラッシュの設定領域に保存します。

### VIA の場合：既存のキーボード（Corne、Lily58 など）

多くの機種には `via` キーマップが用意されています。

```bash
qmk flash -kb crkbd/rev1 -km via
```

書き込み時は Pro Micro の RST を GND に 2 回素早く短絡してブートローダーに入れます。

### VIA の場合：自作（手配線など）のキーボード

1. `qmk new-keyboard` でキーボードを作成し、`keyboard.json` に `matrix_pins` や `layouts` を設定します。
2. `usb.vid` / `usb.pid` を機種ごとに固有の値にします（このツールはこの値で機種を見分けます）。
3. `keymaps/default/` をコピーして `keymaps/via/` を作り（初期キーマップの `keymap.c` が必要です。ないと何も作られません）、次のファイルを置きます。

   `keymaps/via/rules.mk`
   ```make
   VIA_ENABLE = yes
   LTO_ENABLE = yes        # ATmega32U4 は容量が厳しいので最適化を有効に
   ```

   `keymaps/via/config.h`（任意）
   ```c
   #pragma once
   #define DYNAMIC_KEYMAP_LAYER_COUNT 4   // 画面で編集できるレイヤー数
   #define TAPPING_TERM 200               // Mod-Tap / Layer-Tap の長押し判定 (ms)
   ```

4. `qmk flash -kb <キーボード名> -km via` で書き込みます。

**ATmega32U4 の制約**: フラッシュ 32KB（Caterina ブートローダー使用時は実質 28KB）、EEPROM 1KB です。
容量が足りないときは `rules.mk` で `CONSOLE_ENABLE = no`、`COMMAND_ENABLE = no`、`MOUSEKEY_ENABLE = no`（マウスキー不要なら）などを指定してください。
EEPROM はキーマップに `レイヤー数 × 行 × 列 × 2` バイト使うので、レイヤー数を増やしすぎないよう注意します。

### Vial にする場合（おすすめ：配列が自動で表示される）

Vial は QMK の派生版で、配列定義 JSON を **圧縮してマイコンの中（プログラム領域）に入れておけます**。
このツールは接続時にまず Vial かどうかを確かめ、Vial ならその JSON を USB 経由で読み出して展開・表示します。

1. Vial 版の QMK を取得します。

   ```bash
   git clone https://github.com/vial-kb/vial-qmk
   ```

   ```bash
   cd vial-qmk && make git-submodule
   ```

2. Corne・Lily58 など多くの既存機種には `vial` キーマップがあるので、そのまま書き込めます。

   ```bash
   make crkbd/rev1:vial:flash
   ```

3. 自作キーボードの場合は `keyboards/<キーボード名>/keymaps/vial/` を作り、次のファイルを置きます。
   - `keymap.c`：初期キーマップ（`via` キーマップと同じ内容で可）
   - `vial.json`：配列定義（下の「配列定義について」と同じ形式。これがキーボードに内蔵されます）
   - `rules.mk`

     ```make
     VIA_ENABLE = yes
     VIAL_ENABLE = yes
     LTO_ENABLE = yes
     # ATmega32U4 に収めるため、使わない Vial 機能を切る
     QMK_SETTINGS = no
     TAP_DANCE_ENABLE = no
     COMBO_ENABLE = no
     KEY_OVERRIDE_ENABLE = no
     ```

   - `config.h`

     ```c
     #pragma once
     // 機種ごとに固有の ID（python3 util/vial_generate_keyboard_uid.py で生成した値を貼る）
     #define VIAL_KEYBOARD_UID {0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00}
     // ロック解除に使うキー（この例は 行0/列0 と 行0/列11 の同時押し）
     #define VIAL_UNLOCK_COMBO_ROWS { 0, 0 }
     #define VIAL_UNLOCK_COMBO_COLS { 0, 11 }
     ```

   - `make <キーボード名>:vial:flash` で書き込みます。

**ロック解除について**：Vial は安全のため、`QK_BOOT`（ブートローダー）キーの割り当てとキーテストをロックしています。
このツールでそれらを使おうとすると案内が出るので、画面でオレンジ色に光るキーを数秒間同時に押し続けてください。
ロックが不要なら `rules.mk` に `VIAL_INSECURE = yes` と書くと、最初から解除された状態になります。

**容量**：配列定義は xz 圧縮されて数百バイト〜1KB 程度になります（EEPROM ではなくフラッシュに入ります）。
それでも足りないときは、VIA の場合と同じく不要な機能（`MOUSEKEY_ENABLE` など）を切ってください。

### Seeed XIAO RP2040 の場合（QMK / Vial）

XIAO RP2040 は QMK・Vial の **RP2040** として動きます。このツールからは Pro Micro のキーボードとまったく同じように使えます（VIA / Vial のどちらでも可）。
フラッシュが 2MB あるので、ATmega32U4 のような容量の心配はほぼありません（EEPROM はフラッシュで代用され、設定は不要です）。

**ピン対応表**（基板の印字 → QMK で書くピン名）

| 印字 | D0 | D1 | D2 | D3 | D4 | D5 | D6 | D7 | D8 | D9 | D10 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| QMK | `GP26` | `GP27` | `GP28` | `GP29` | `GP6` | `GP7` | `GP0` | `GP1` | `GP2` | `GP4` | `GP3` |
| 別名 | A0 | A1 | A2 | A3 | SDA | SCL | TX | RX | SCK | MISO | MOSI |

基板上の RGB LED（NeoPixel）はデータが `GP12`、電源が `GP11`（High で点灯）です。

`keyboards/<キーボード名>/keyboard.json` の例（3 行 × 4 列、ダイオードは COL2ROW）
```json
{
    "keyboard_name": "my_xiao_pad",
    "manufacturer": "me",
    "processor": "RP2040",
    "bootloader": "rp2040",
    "usb": { "vid": "0xFEED", "pid": "0x0001", "device_version": "1.0.0" },
    "matrix_pins": {
        "cols": ["GP26", "GP27", "GP28", "GP29"],
        "rows": ["GP6", "GP7", "GP0"]
    },
    "diode_direction": "COL2ROW",
    "features": { "bootmagic": true, "extrakey": true, "mousekey": true },
    "layouts": {
        "LAYOUT": {
            "layout": [
                {"matrix": [0, 0], "x": 0, "y": 0}, {"matrix": [0, 1], "x": 1, "y": 0}, {"matrix": [0, 2], "x": 2, "y": 0}, {"matrix": [0, 3], "x": 3, "y": 0},
                {"matrix": [1, 0], "x": 0, "y": 1}, {"matrix": [1, 1], "x": 1, "y": 1}, {"matrix": [1, 2], "x": 2, "y": 1}, {"matrix": [1, 3], "x": 3, "y": 1},
                {"matrix": [2, 0], "x": 0, "y": 2}, {"matrix": [2, 1], "x": 1, "y": 2}, {"matrix": [2, 2], "x": 2, "y": 2}, {"matrix": [2, 3], "x": 3, "y": 2}
            ]
        }
    }
}
```
キーごとに 1 ピンずつ直接つなぐ場合は、`matrix_pins` を `"direct": [["GP26", "GP27", "GP28", "GP29"]]` のように書きます。

分割キーボード（左右を TRRS ケーブル 1 本でつなぐ）の場合は、次を追加します（例は、上の例で使っていない D10 = `GP3` を通信に使用）。
右手側のキーは、行番号の続き（上の例なら `[3, 0]`〜`[5, 3]`）として `layout` に書き足します。
```json
    "split": { "enabled": true, "serial": { "driver": "vendor", "pin": "GP3" } }
```

キーマップは、VIA なら `keymaps/via/` に `keymap.c` と、`VIA_ENABLE = yes` と書いた `rules.mk` を置きます。Vial なら上の「Vial にする場合」と同じファイルを置きます（RP2040 では容量削減の設定は不要です）。

**書き込み方**：XIAO の **B（BOOT）ボタンを押したまま USB を挿す**か、挿した状態で B を押しながら R（RESET）を押すと、`RPI-RP2` というドライブが現れます。
`qmk flash -kb <キーボード名> -km via`（Vial は `make <キーボード名>:vial:flash`）を実行するか、できた `.uf2` ファイルをそのドライブにコピーすれば完了です。
上の例の設定なら、2 回目からは R ボタンを素早く 2 回押すだけでも書き込みモードに入れます。

### Seeed XIAO BLE（nRF52840）の場合（ZMK）

XIAO BLE（XIAO nRF52840 / nRF52840 Sense）は、ワイヤレス対応の **ZMK** ファームウェアで使うのが一般的です。
このツールは ZMK 公式の編集機能 **ZMK Studio** と同じ通信方式に対応しているので、Studio を有効にしてビルドすれば、配列の読み込みからキーマップの変更・保存までできます。

| | 内容 |
|---|---|
| 接続 | **USB**（おすすめ）：画面上部の **「ZMK ▾」** → 「USB で接続」。デスクトップ版は挿すだけで自動認識（ブラウザ版も 2 回目からは自動）<br>**Bluetooth**：「ZMK ▾」→「Bluetooth で接続」。実質 **Linux 用**です（下の「つながらないとき」参照） |
| 配列 | キーボードから自動で読み込み（配列定義 JSON は不要）。物理配列が複数あれば画面右上で切り替え |
| 保存 | 変更は少し待ってから自動でキーボードに保存（再起動しても残る） |
| ロック | 接続時、キーマップに置いた `&studio_unlock` のキーを押して解除（しばらく操作しないと再ロック） |
| 初期化 | メニューの「キーマップを初期状態に戻す」で、ファームウェアに書いたキーマップ（`.keymap`）に戻る（すぐに反映） |
| ZMK だけの動作 | Bluetooth のプロファイル切り替え（BT 0〜4、BT Clr）、USB/BLE の出力切り替え、RGB などは「ZMK」タブ。独自のホールドタップなども「ZMK の動作」から引数を選んで割り当て |
| 使えないもの | キーテスト、QMK のマクロ・独自キーコード、`TT` / `DF`。レイヤーの追加・名前変更は ZMK Studio 公式アプリで。F13〜F24 と日本語キーは設定が必要（下の 4.） |

**ファームウェアの準備**（GitHub の `zmk-config` リポジトリでビルドする場合）

1. `build.yaml` で Studio を有効にします（例は、ZMK に最初から入っている XIAO 用の shield `hummingbird`）。

   ```yaml
   include:
     - board: xiao_ble//zmk
       shield: hummingbird
       snippet: studio-rpc-usb-uart
       cmake-args: -DCONFIG_ZMK_STUDIO=y
   ```
   - `shield` には、XIAO 用に作られた自分のキーボードの名前を書きます。`corne_left` など **Pro Micro 用の shield は、XIAO ではビルドできません**。
   - 分割キーボードは、USB につなぐ側（ふつうは左 = セントラル側）だけに `snippet` と `cmake-args` を付けます。
   - board 名は ZMK のバージョンによって違います（2025 年 12 月以降の ZMK は `xiao_ble//zmk`、それより前は `seeeduino_xiao_ble`）。ZMK Studio は 2024 年 11 月以降の ZMK で使えます。

2. キーマップ（`.keymap`）のどこかに、ロック解除用の `&studio_unlock` を置きます。

   ```c
   bindings = <
       ... &studio_unlock ...
   >;
   ```

3. 画面で使うための予備のレイヤーがほしい場合は、キーの数だけ `&trans` を並べたレイヤーを、`.keymap` の最後のレイヤーの後ろに足しておきます。

   ```c
   extra1 {
       display-name = "Extra 1";
       bindings = <&trans &trans &trans /* … キーの数だけ … */>;
   };
   ```
   ※ ZMK の説明にある `status = "reserved";` の予備レイヤーは、ZMK Studio 公式アプリで追加するまで、このツールには表示されません。

4. **F13〜F24 や日本語キー（変換・無変換・かな・¥ など）をこのツールから割り当てたい場合**は、`.conf` に次の 2 行を足します。標準設定の ZMK は、これらのキーを Studio から受け付けません。

   ```
   CONFIG_ZMK_HID_REPORT_TYPE_NKRO=y
   CONFIG_ZMK_HID_KEYBOARD_NKRO_EXTENDED_REPORT=y
   ```
   ※ この設定にすると、Android や一部の BIOS / UEFI 画面でキーボードが動かなくなることがあります。それが困る場合は、これらのキーを `.keymap` に直接書いてください。
   直接書いたキーをこの画面で別のキーに変えると、画面からは元に戻せません（変える前に確認が出ます。戻すには「キーマップを初期状態に戻す」）。

5. 自作キーボード（自分で書いた shield）の場合は、キーの位置を書いた **物理配列**（`zmk,physical-layout`）が必要です。

   ```c
   #include <physical_layouts.dtsi>
   / {
       physical_layout0: physical_layout_0 {
           compatible = "zmk,physical-layout";
           display-name = "Default";
           transform = <&default_transform>;
           kscan = <&kscan0>;
           keys  //                     w   h    x    y  rot  rx  ry   （1/100 キー単位、回転は 1/100 度）
               = <&key_physical_attrs 100 100    0    0    0   0   0>
               , <&key_physical_attrs 100 100  100    0    0   0   0>
               /* … キーの数だけ … */
               ;
       };
       chosen { zmk,physical-layout = &physical_layout0; };
   };
   ```

6. できた `.uf2` を書き込みます。XIAO BLE は **RESET ボタンを素早く 2 回押す**と `XIAO-BOOT` や `XIAO-SENSE` という名前のドライブが現れるので、そこへコピーします。

**`.keymap` をあとから書き換えたとき**：この画面で一度変更したキーは、`.keymap` を書き換えて書き込み直しても、画面で決めた内容のままです（変更していないキーと、最後に足したレイヤーは、新しい `.keymap` のとおりになります）。
すべてを新しい `.keymap` の内容にしたいときは、書き込んだあとに、メニューの「キーマップを初期状態に戻す」を実行してください。すぐに反映されます（画面で行った変更は消えるので、残したいときは、先に「キーマップを書き出す」で保存しておいてください）。

**つながらないとき**
- USB
  - 一覧にポートが出ない：ケーブルがデータ通信対応か、Studio を有効にした側（左）を挿しているか確認してください。Linux では、ユーザーを `dialout` グループ（Arch 系は `uucp`）に追加してログインし直す必要があります。
  - ポートは出るのに応答がない：キーボードの出力先が Bluetooth になっていると、USB からは応答しません。`&out OUT_USB` のキーで USB に切り替えてください。
  - ポートを開けない：ZMK Studio 公式アプリや、ブラウザの別のタブで使っていないか確認してください。
- Bluetooth
  - **Windows / macOS では USB を使ってください**。このツールは Chrome と同じ仕組み（Web Bluetooth）を使うため、パソコンに接続済みのキーボードを見つけられないことがほとんどです（ZMK 公式の Web 版も、Bluetooth は Linux だけの対応です）。
  - Linux の Chrome では、`chrome://flags/#enable-experimental-web-platform-features` を有効にする必要があります（デスクトップ版は不要）。
  - 先に OS の設定でペアリングし、USB もつないでいるときは `&out OUT_BLE` のキーで出力先を Bluetooth にしてください。
- ブラウザ版は Chrome / Edge（Web Serial・Web Bluetooth が使えるブラウザ）が必要です。

**その他の XIAO**
- Seeeduino XIAO（SAMD21）：QMK では使えないため、ZMK（board: `seeeduino_xiao//zmk`、USB 接続のみ）で使ってください（Studio の動作は未確認）。
- XIAO ESP32C3 / ESP32C6 / ESP32S3、RP2350 など：QMK は対応しておらず、ZMK にも設定済みの board がないため、このツールでも使えません。

## 配列定義（キーの並び）について

VIA のキーボードの場合、USB からわかるのは VID/PID とマトリクス上のキーコードだけで、**キーの物理的な並びはキーボードから取得できません**。
そこで VIA と同じ「配列定義 JSON」を使います。初めて接続した機種では読み込みダイアログが出ます。
（Vial のキーボードはこの JSON を内蔵しているので、この手順は不要です）

- VIA 対応の既存キーボード → 公開されている VIA 用 JSON（`the-via/keyboards` リポジトリなど）をそのまま読み込めます。
- 自作キーボード → [Keyboard Layout Editor](http://www.keyboard-layout-editor.com/) で配列を作り、各キーの左上ラベルに `行,列` を書いて Raw data を `layouts.keymap` に入れます。

```json
{
  "name": "My Keyboard",
  "vendorId": "0xFEED",
  "productId": "0x0001",
  "matrix": { "rows": 4, "cols": 12 },
  "layouts": {
    "keymap": [
      ["0,0", "0,1", "0,2", {"x": 1}, "0,3"],
      [{"w": 1.5}, "1,0", "1,1", "1,2"]
    ]
  }
}
```

一度読み込んだ定義はブラウザに保存され、次回からはキーボードを挿すだけで同じ配列が表示されます。
定義ファイルがまだ無い場合は「行×列のグリッドで仮表示」でとりあえず編集できます。
`definitions/` フォルダに置いて `index.json` に登録しておく方法もあります（`definitions/README.md` 参照）。

## ファイル構成

```
electron/main.js    デスクトップ版の本体（ウィンドウ作成、HID / シリアルの許可、機器選択ダイアログ）
electron/preload.js デスクトップ版であることと、言語設定を本体に伝える
build/icon.png      アプリアイコン（build/icon.svg から作成）
package.json        Electron / electron-builder の設定
.github/workflows/  3 OS 分のビルド設定（GitHub Actions）
index.html          画面
css/style.css       見た目
js/i18n.js          画面の文言（日本語 / English）
js/keycodes.js      QMK キーコード表、QMK表記 ⇔ 16bit値 の変換（Mod-Tap 等のビット構造）
js/kle.js           KLE 形式の配列データ解析（回転・レイアウトオプション対応）
js/via.js           WebHID + VIA / Vial プロトコル通信、デモ用の仮想キーボード
js/zmk.js           ZMK Studio 通信（Web Serial / Web Bluetooth、protobuf）、ZMK ⇔ QMK の割り当て変換
js/vendor/          同梱ライブラリ（Vial の配列定義を展開する xz-decompress）
js/app.js           画面の描画と操作
definitions/        配列定義 JSON の置き場（任意）
assets/wallpapers/  背景画像（かわいい・歯車・メカ。1920×1080 の SVG）
```

### キーコードのビット構造（QMK 0.19 以降）

| 種類 | 範囲 | 構造 |
|---|---|---|
| 基本キー | `0x0000–0x00FF` | HID キーコード |
| 修飾＋キー `LCTL(kc)` | `0x0100–0x1FFF` | `mods(5bit) << 8 | kc` |
| Mod-Tap `MT(mods, kc)` | `0x2000–0x3FFF` | `0x2000 | mods << 8 | kc` |
| Layer-Tap `LT(l, kc)` | `0x4000–0x4FFF` | `0x4000 | layer << 8 | kc` |
| `TO / MO / DF / TG / OSL / OSM / TT` | `0x5200–0x52DF` | 各 32 個ずつ |

`mods` は下位 4bit が Ctrl / Shift / Alt / GUI、bit4 が「右側」です。

## 今後の拡張案

- タップダンス・コンボ・マクロ編集（VIA のマクロバッファ／Vial の拡張コマンド）
- Vial の QMK 設定（`TAPPING_TERM` など）を画面から変更
- 自動アップデート（electron-updater + GitHub Releases）
- ZMK のレイヤー追加・削除・名前変更（ZMK Studio の add_layer / set_layer_props）
