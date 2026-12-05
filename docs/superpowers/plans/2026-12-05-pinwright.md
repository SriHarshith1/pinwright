# Pinwright Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A person describes any microcontroller product in a chat, a Claude agent asks follow-up questions with answer chips, and Pinwright returns 2–3 board variants, each with a pin map, netlist, placed KiCad PCB, Arduino firmware, Wokwi export and an in-browser pin-level simulator.

**Architecture:** Claude only fills a `Spec`, through one structured action per turn (`ask_user` or `submit_spec`). A pure, tested solver turns the spec into `Design[]`: it chooses the MCU, assigns pins, builds nets, places footprints and runs checks. Writers turn each design into `.kicad_pcb`, `.net`, `firmware.ino` and `diagram.json`. A plain-JS page shows the chat, the board SVG (same placement data as the KiCad file) and the simulator.

**Tech Stack:** Node 26 (ES modules, no build step), `@anthropic-ai/claude-agent-sdk`, `zod` (import from `zod/v4`), `node:test`, plain HTML/JS/SVG.

**Spec:** `docs/superpowers/specs/2026-12-05-pinwright-design.md`

## Global Constraints

- The LLM decides intent only. Code makes every electrical decision. A design never uses a pin the chip does not have.
- Never invent a part. Unknown parts go to `spec.unsupported`.
- The SVG board and `.kicad_pcb` come from the same `placement` object.
- Units: millimetres, KiCad axes (x right, y down), footprint origin at its centre.
- Model default `claude-haiku-5-5`, env `PINWRIGHT_MODEL`. Local Claude Code login, no API key.
- Claude JSON schema: `z.toJSONSchema(schema, { target: "draft-7" })` (the CLI rejects 2020-12).
- Agent safety cap: 10 questions. Chip `"Design it now"` is always present on an ask.
- Count per block: 1–64.
- Server port 5173 (`PORT` env overrides).
- Commits: author is the repo's local identity. No Co-Authored-By trailer (user rule).

## Shared types

Every task uses these names. A task's Interfaces block refers to them.

```js
// catalog.PARTS[id]
Part = { id, label, kind: "input"|"output"|"power", refPrefix,
         pinout: string[],               // pad names; pad number = index + 1
         signals: [{ name, cap: "gpio"|"adc"|"pwm"|"i2c"|"spi"|"cs" }],
         i2cAddrs?: number[], volts: 3.3|5, currentMa, cost,
         footprint,                      // id for footprints.footprint()
         wokwi: { type, standIn?: true } | null,
         sim: { control: "button"|"slider"|"toggle"|"output", min?, max?, unit? } }
// catalog.MCUS[id]
Mcu = { id, label, module, cost, radio: ("wifi"|"ble")[], usbHid, logicV: 3.3|5, adcBits,
        footprint, pins: [{ name, pad, caps: ("gpio"|"adc"|"pwm")[] }],
        i2c: { sda, scl }, spi: { sck, mosi, miso },     // pin names
        power: { gnd: number[], v3: number, vin: number }, // pad numbers
        wokwi: { type, note? } }
Footprint = { w, h, pads: [{ num, x, y, w, h, shape: "circle"|"rect"|"oval", drill: number|null }] }
Instance = { ref, part, index, purpose }
Assignment = { ok: true, entries: [{ ref, signal, pin, pad, cap }], used: number,
               matrix: null | { rows, cols, rowPins, colPins, cells: [{ ref, row, col }] },
               mux: null | { count, selectPins, adcPins, channels: [{ ref, mux, ch }] } }
           | { ok: false, reason }
BoardPart = { ref, part, value, footprint }        // part = catalog id or support id
Net = { name, nodes: [{ ref, pad }] }              // pad = pad number as string
Placement = { items: [{ ref, x, y, rot }], board: { w, h } }
Check = { id, level: "pass"|"warn"|"fail", message }
Design = { id, label, mcu, spec, assignment, parts: BoardPart[], nets: Net[], placement,
           bom: [{ part, value, qty, cost }], cost, checks: Check[],
           files: { kicadPcb, netlist, firmware, wokwi } }
```

## Review Focus

1. **No MCU fits** (e.g. 40 Hall keys + Wi-Fi + USB HID): `solve` returns `{ designs: [], unmet: "<reason>" }` and the UI shows the reason, not an empty panel. Test in Task 9.
2. **Empty or nonsense text** ("hello", "asdf"): the offline parser returns zero blocks, and `solve` still returns a design with only the MCU and a `warn` check `no-parts`. Tests in Tasks 2 and 9.
3. **64 buttons:** an 8×8 matrix with 64 diodes, placement inside the board with no overlaps. Tests in Tasks 4 and 6.
4. **Malformed request body** (invalid JSON, a body over 200 KB): the server answers 400 and keeps running. Test in Task 11.
5. **Double send while Claude thinks (~6 s):** the chips and the send button are disabled until the reply comes, so one click sends one turn. Test in Task 12.

---

### Task 1: Project scaffold, footprints and catalog

**Files:**
- Create: `package.json`, `.gitignore`, `src/footprints.js`, `src/catalog.js`
- Test: `test/catalog.test.js`

**Interfaces:**
- Produces: `footprint(id: string) → Footprint`; `PARTS: Record<string, Part>`; `MCUS: Record<string, Mcu>`; `SUPPORT: Record<string, Part>` for `diode`, `resistor`, `mux`, `level_shifter`.

- [ ] **Step 1: Write `package.json`** — name `pinwright`, `"type": "module"`, scripts `start: node server.js`, `test: node --test`, deps `@anthropic-ai/claude-agent-sdk` and `zod` (same majors as `../boardsmith/package.json`). `.gitignore`: `node_modules/`. Run `npm install`.

- [ ] **Step 2: Write the failing tests** in `test/catalog.test.js`:

```js
test("pico footprint", () => {
  const f = footprint("module_pico");
  assert.equal(f.pads.length, 40);
  assert.equal(f.pads[1].y - f.pads[0].y, 2.54);           // pin pitch
});
test("mx switch pads match KiCad SW_Cherry_MX", () => {
  const p = footprint("mx_switch").pads;
  assert.deepEqual([p[0].x, p[0].y, p[1].x, p[1].y], [-3.81, -2.54, 2.54, -5.08]);
});
test("generic header", () => assert.equal(footprint("header_1x7").pads.length, 7));
test("rp2040 ADC pins", () => {
  const adc = MCUS.rp2040.pins.filter(p => p.caps.includes("adc"));
  assert.deepEqual(adc.map(p => [p.name, p.pad]), [["GP26",31],["GP27",32],["GP28",34]]);
});
test("ADC counts per spec", () => {
  assert.equal(adcCount("esp32c3"), 5); assert.equal(adcCount("atmega32u4"), 9);
});
test("every part pinout covers its signals and has a footprint", () => {
  for (const p of [...Object.values(PARTS), ...Object.values(SUPPORT)]) {
    for (const s of p.signals) assert.ok(p.pinout.includes(s.name), `${p.id}.${s.name}`);
    assert.ok(footprint(p.footprint).pads.length >= p.pinout.length, p.id);
  }
});
test("all 18 spec parts exist", () => assert.equal(Object.keys(PARTS).length, 18));
```

- [ ] **Step 3: Run** `npm test` — Expected: FAIL (modules missing).

- [ ] **Step 4: Implement `src/footprints.js`.** `footprint(id)` returns from a table, and resolves `header_1xN` / `header_2xN` (2.54 pitch, oval pads 1.7×1.7, drill 1.0) on the fly. Fixed entries:
  - `module_pico`: 2×20 header, rows 17.78 apart, pad 1 top-left, pads 1–20 down the left side, 21–40 up the right side (Pico pinout order).
  - `module_esp32s3_devkitc` (2×22), `module_esp32c3_supermini` (2×8), `module_promicro` (2×12, rows 15.24): row spacing from each module's drawing. Put the source in a comment.
  - `mx_switch`: pads 1/2 as in the test, circle 2.2, drill 1.5. Also a centre hole 4.0 and pegs at (±5.08, 0) drill 1.7 with `num: ""`. `w`/`h` 14.
  - `ec11`: A/C/B at (−2.5, 7), (0, 7), (2.5, 7), S1/S2 at (−2.5, −7), (2.5, −7), drill 1.0.
  - `led_5mm` (2 pads, 2.54 apart), `buzzer_12mm` (2 pads, 7.6 apart), `diode_do35` (2 pads, 7.62 apart, pad 1 rect = cathode), `r_axial` (2 pads, 10.16 apart).

- [ ] **Step 5: Implement `src/catalog.js`.** `PARTS` holds the 18 spec parts with these pinouts (signal caps as spec §4):

| id | refPrefix | pinout | footprint |
| --- | --- | --- | --- |
| button | SW | SW, COM | mx_switch |
| hall_key | HK | VCC, OUT, GND | header_1x3 |
| encoder | ENC | A, C, B, S1, S2 | ec11 |
| potentiometer | RV | VCC, WIPER, GND | header_1x3 |
| pir | J | VCC, OUT, GND | header_1x3 |
| ultrasonic | J | VCC, TRIG, ECHO, GND | header_1x4 |
| soil_moisture, light | J | VCC, GND, SIG | header_1x3 |
| temp_humidity, imu, oled | J / U | VCC, GND, SCL, SDA | header_1x4 |
| led | D | A, K | led_5mm |
| rgb_strip | J | VCC, DIN, GND | header_1x3 |
| buzzer | BZ | SIG, GND | buzzer_12mm |
| relay | K | VCC, GND, IN | header_1x3 |
| servo | J | GND, VCC, PWM | header_1x3 |
| microsd | J | CS, SCK, MOSI, MISO, VCC, GND | header_1x6 |
| battery | BT | B+, B-, OUT+, OUT- | header_1x4 |

Encoder signals: A, B (gpio), S1 (gpio = push), C and S2 → GND. I²C addresses: temp_humidity `[0x76,0x77]`, imu `[0x68,0x69]`, oled `[0x3C,0x3D]`. 5 V parts: ultrasonic, rgb_strip, relay, servo. `rgb_strip.currentMa` is per LED (60). Costs in USD, rough market prices.

`SUPPORT`: `diode` (D, 1N4148, diode_do35, pinout K, A), `resistor` (R, r_axial, pinout 1, 2), `mux` (U, CD74HC4067 breakout, header_1x24, pinout SIG, S0, S1, S2, S3, EN, VCC, GND, C0…C15), `level_shifter` (U, header_1x4, pinout LV, HV, GND, OUT).

`MCUS` (usable pins only; leave out flash, strap, USB and UART pins):
- `rp2040` Pico, $4, no radio, usbHid, 3.3 V, 12-bit. GP0–GP22 + GP26–28 with Pico pads. ADC GP26–28. PWM on all. I²C GP4/GP5, SPI GP18/GP19/GP16. Power: GND pads 3,8,13,18,23,28,33,38. v3 = 36, vin = 39.
- `esp32s3` DevKitC-1, $15, wifi+ble, usbHid, 3.3 V, 12-bit. GPIO 1,2,4–18,21,38–42,47,48. ADC GPIO1–10 (ADC1 only, because ADC2 cannot work with Wi-Fi). PWM all. I²C 8/9, SPI 12/11/13.
- `esp32c3` SuperMini, $3, wifi+ble, no usbHid, 3.3 V, 12-bit. GPIO 0–7, 10, 20, 21 (8 and 9 left out as straps). ADC 0–4. I²C 8 is a strap, so use SDA 5 / SCL 6. SPI 4/6/5 conflicts, so SPI = SCK 4, MOSI 7, MISO 2.
- `atmega32u4` Pro Micro, $6, no radio, usbHid, 5 V, 10-bit. D0–D10, D14–D16, A0–A3. ADC A0–A3, D4(A6), D6(A7), D8(A8), D9(A9), D10(A10). PWM D3, D5, D6, D9, D10. I²C D2/D3, SPI D15/D16/D14.
- Wokwi types: `wokwi-pi-pico`, `board-esp32-s3-devkitc-1`, `board-esp32-c3-devkitm-1`, and for the 32U4 the nearest board with `note`. Check every Wokwi type name against docs.wokwi.com/parts before you use it.

- [ ] **Step 6: Run** `npm test` — Expected: PASS.
- [ ] **Step 7: Commit** `git commit -m "Add footprints and part catalog"`

### Task 2: Spec schema, normalizer and offline parser

**Files:** Create `src/spec.js` · Test `test/spec.test.js`

**Interfaces:**
- Consumes: `PARTS`.
- Produces: `SpecSchema` (zod), `normalizeSpec(raw) → Spec`, `parseOffline(text: string) → Spec`, `PART_IDS: string[]`.

- [ ] **Step 1: Write failing tests:**

```js
test("clamps counts and moves unknown parts", () => {
  const s = normalizeSpec({ blocks: [{ part: "button", count: 0 }, { part: "led", count: 500 }, { part: "gps", count: 1 }] });
  assert.deepEqual(s.blocks.map(b => b.count), [1, 64]);
  assert.deepEqual(s.unsupported, ["gps"]);
  assert.equal(s.power, "usb"); assert.equal(s.wireless, "none");
});
test("leverless + macros", () => {
  const s = parseOffline("leverless controller with 4 macro buttons");
  assert.equal(count(s, "button"), 16); assert.equal(s.usbHid, true); assert.equal(s.socd, "neutral");
});
test("plant monitor with phone alert", () => {
  const s = parseOffline("plant monitor that waters itself and sends a phone alert");
  assert.ok(count(s, "soil_moisture") >= 1 && count(s, "relay") === 1); assert.equal(s.wireless, "wifi");
});
test("motion alarm", () => { const s = parseOffline("motion alarm"); assert.ok(count(s,"pir") && count(s,"buzzer")); });
test("weather station with oled", () => { const s = parseOffline("weather station with an oled screen"); assert.ok(count(s,"temp_humidity") && count(s,"oled")); });
test("macropad 12 keys 2 knobs", () => { const s = parseOffline("macropad with 12 keys and 2 knobs"); assert.equal(count(s,"button"),12); assert.equal(count(s,"encoder"),2); });
test("nonsense gives zero blocks", () => assert.equal(parseOffline("asdf").blocks.length, 0));
test("battery", () => assert.equal(parseOffline("battery powered motion alarm").power, "battery"));
```

- [ ] **Step 2: Run** `npm test test/spec.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement.** Spec shape as spec §5. `normalizeSpec` also merges blocks with the same part. `parseOffline` steps: (1) product templates — leverless/hitbox → 12 buttons + usbHid + socd neutral; macropad/keypad → 9 buttons + usbHid; plant → soil_moisture 1 + relay 1; weather → temp_humidity 1 + light 1; motion alarm/alarm → pir 1 + buzzer 1 + led 1. (2) Keyword synonyms per part, with a number before the keyword taken as count ("4 macro buttons" adds 4 buttons; "12 keys" sets 12 when no template set it). (3) wireless: bluetooth/ble/wireless → ble, wifi/phone/alert/app/internet → wifi. battery → power battery. (4) Each template default goes in `assumptions` as one sentence.
- [ ] **Step 4: Run** — Expected: PASS. **Step 5: Commit** `"Add spec schema and offline parser"`

### Task 3: Needs and pin assignment

**Files:** Create `src/solver/needs.js`, `src/solver/pins.js` · Test `test/pins.test.js`

**Interfaces:**
- Produces: `expandParts(spec) → Instance[]` (refs numbered per prefix in block order: SW1…, J1…); `assignPins(mcu: Mcu, spec, instances) → Assignment`.

- [ ] **Step 1: Write failing tests:**

```js
test("ADC parts get ADC pins", () => {
  const a = assign("rp2040", { blocks: [{ part: "soil_moisture", count: 2 }] });
  assert.ok(a.entries.every(e => e.cap === "adc" && ["GP26","GP27","GP28"].includes(e.pin)));
});
test("I2C parts share one bus", () => {
  const a = assign("rp2040", { blocks: [{ part: "oled", count: 1 }, { part: "temp_humidity", count: 1 }] });
  assert.equal(new Set(a.entries.filter(e => e.signal === "SDA").map(e => e.pin)).size, 1);
});
test("no non-bus pin used twice", () => { const a = assign("rp2040", { blocks: [{ part: "button", count: 8 }, { part: "oled", count: 1 }, { part: "microsd", count: 1 }, { part: "servo", count: 2 }, { part: "soil_moisture", count: 2 }] });
  const solo = a.entries.filter(e => !["i2c", "spi"].includes(e.cap)).map(e => e.pin);
  assert.equal(solo.length, new Set(solo).size); });
test("16 buttons on pico are direct", () => assert.equal(assign("rp2040", btn(16)).matrix, null));
test("64 buttons make an 8x8 matrix", () => { const a = assign("rp2040", btn(64)); assert.deepEqual([a.matrix.rows, a.matrix.cols], [8, 8]); });
test("hall keys over ADC count use a mux", () => { const a = assign("rp2040", { blocks: [{ part: "hall_key", count: 12 }] });
  assert.equal(a.mux.count, 1); assert.equal(a.mux.selectPins.length, 4); });
test("too many pins fails with a reason", () => { const a = assign("esp32c3", { blocks: [{ part: "relay", count: 20 }] });
  assert.equal(a.ok, false); assert.match(a.reason, /GPIO/); });
test("PWM parts only on PWM pins (32u4)", () => { const a = assign("atmega32u4", { blocks: [{ part: "servo", count: 2 }] });
  assert.ok(a.entries.every(e => ["D3","D5","D6","D9","D10"].includes(e.pin))); });
```

- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement `assignPins`** with a greedy pass in this fixed order, so that scarce pins go first:
  1. ADC signals (non-Hall) → ADC pins. Hall keys → ADC pins while free. If more remain → mux: `count = ceil(rest/16)`, 4 shared select pins (gpio), 1 ADC pin per mux. No ADC pin left for a mux → `{ ok:false, reason:"not enough ADC pins" }`.
  2. I²C → the MCU's `i2c.sda/scl` (once, shared). SPI → `spi.*` (once) + one CS gpio per SPI part.
  3. PWM signals → free PWM-capable pins.
  4. Other gpio signals (non-button).
  5. Buttons: direct when `count ≤ free pins`. Otherwise a matrix with `rows = ceil(sqrt(n))`, `cols = ceil(n/rows)`, needing rows+cols pins. Cells in instance order, row-major.
  
  Shared-bus pins appear once per part in `entries`. Every other pin appears once. `used` = distinct pins. A failure reason names the resource: "not enough GPIO (need 20, have 11)".
- [ ] **Step 4: Run** — PASS. **Step 5: Commit** `"Add pin assignment"`

### Task 4: Netlist

**Files:** Create `src/solver/netlist.js` · Test `test/netlist.test.js`

**Interfaces:**
- Consumes: `expandParts`, `assignPins` output, `PARTS`, `SUPPORT`, `MCUS`.
- Produces: `buildNetlist(mcu, spec, instances, assignment) → { parts: BoardPart[], nets: Net[] }`. The MCU is ref `U1`. Support refs continue the numbering per prefix.

- [ ] **Step 1: Write failing tests:**

```js
test("direct button: SW to MCU pin net, COM to GND", ...);           // SW1 pad 1 shares a net with U1's pad
test("matrix: one diode per key, cathode on the row net", ...);     // 64 buttons → 64 D parts
test("LED goes through a 330R resistor", ...);
test("one pair of 4.7k I2C pull-ups for any number of I2C parts", ...);
test("ultrasonic on a 3.3V MCU gets a 1k/2k divider on ECHO", ...);
test("rgb strip on a 3.3V MCU gets a level shifter; on atmega32u4 it does not", ...);
test("battery OUT+ goes to the MCU vin pad net", ...);
test("every signal net has at least 2 nodes and no pad is in two nets", ...);
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Net names: `GND`, `3V3`, `VIN`, `I2C_SDA`, `I2C_SCL`, `SPI_SCK/MOSI/MISO`, `ROW<n>`, `COL<n>`, `MUX_S<n>`, otherwise `<REF>_<SIGNAL>` (e.g. `J2_SIG`). A `VCC` pad goes to `3V3` when `part.volts === 3.3`, otherwise `VIN`. Pad names `GND`, `COM` (direct buttons), `C`/`S2` (encoder), `K` (LED), `B-`/`OUT-` go to GND. The MCU's `power.gnd/v3/vin` pads join `GND/3V3/VIN`. Support wiring as listed in the tests. A mux channel `C<k>` takes the Hall key's OUT, and its SIG goes to the mux's ADC pin.
- [ ] **Step 4: Run** — PASS. **Step 5: Commit** `"Add netlist builder"`

### Task 5: Checks

**Files:** Create `src/solver/checks.js` · Test `test/checks.test.js`

**Interfaces:** Produces `runChecks(mcu, spec, instances, assignment, parts) → Check[]`. Check ids: `pins`, `adc`, `i2c-address`, `current`, `voltage`, `no-parts`.

- [ ] **Step 1: Write failing tests:** 2× temp_humidity → `i2c-address` pass (0x76/0x77). 3× → fail with a message that names 3 parts and 2 addresses. 10-LED strip → `current` pass, 10 LEDs × 60 mA = 600 mA > 500 → fail on USB; battery power uses 1000 mA as its limit. rgb_strip on rp2040 → `voltage` warn that names the level shifter. Zero blocks → `no-parts` warn. A normal design → every check `pass`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** — current = 50 mA MCU base + Σ part `currentMa` (strip × count). Each check returns one `Check`, and passed checks are included too. **Step 4: Run** — PASS. **Step 5: Commit** `"Add design checks"`

### Task 6: Placement

**Files:** Create `src/solver/place.js` · Test `test/place.test.js`

**Interfaces:** Produces `place(parts: BoardPart[], instances) → Placement`.

- [ ] **Step 1: Write failing tests:** for each golden spec and for 64 buttons: no two footprint bounding boxes (from `footprint(id).w/h`, rotated) overlap; every box sits inside `board` with ≥ 5 mm margin; buttons sit on a 19.05 mm pitch (x and y differences between buttons are multiples of 19.05).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** a deterministic column layout. MCU at the top-left, rotated 0. To its right: buttons and encoders in a grid on 19.05 pitch, `cols = min(8, ceil(sqrt(n·1.5)))`. Under the grid: other inputs, then outputs and sensor headers in a row with the footprint width + 2.54 gap. Supports (diodes, resistors, mux, shifter) in a strip under that, on a 5.08 × 12.7 grid. Board = bounding box + 5 mm on each side, rounded up to 0.1.
- [ ] **Step 4: Run** — PASS. **Step 5: Commit** `"Add footprint placement"`

### Task 7: KiCad writers

**Files:** Create `src/out/sexpr.js`, `src/out/kicad.js` · Test `test/kicad.test.js`

**Interfaces:**
- Produces: `parse(text) → nested arrays` (throws on unbalanced input); `q(s) → quoted string with \" and \\ escaped`; `toKicadPcb(design) → string`; `toKicadNet(design) → string`. Uses `design.parts/nets/placement`.

- [ ] **Step 1: Add `test/helpers.js`** with `buildDesign(text, mcuId) → Design` (parseOffline → expandParts → assignPins → buildNetlist → runChecks → place; `files` left empty). Tasks 7 and 8 test on it.
- [ ] **Step 2: Write failing tests** on `buildDesign("macropad with 12 keys and 2 knobs", "rp2040")` and `buildDesign("weather station with an oled screen", "esp32c3")`:
  - `parse(toKicadPcb(d))` succeeds. Its head is `kicad_pcb`, and it has `(version 20240108)`.
  - The count of `footprint` nodes equals `d.parts.length`.
  - Every `(net N "name")` used on a pad is declared at the top, and every declared net except `0` is used on ≥ 2 pads.
  - There is a `gr_rect` on `Edge.Cuts` of size `board.w × board.h`.
  - `parse(toKicadNet(d))`: head `export`, `(version "E")`, one `comp` per part, and `net` nodes match `d.nets`.
  - The output is deterministic: two runs give the same string (UUIDs come from a hash of ref + item, not random).
- [ ] **Step 3: Run** — FAIL.
- [ ] **Step 4: Implement.** The PCB needs layers F.Cu, B.Cu, F/B.SilkS, F/B.Mask, Edge.Cuts, F/B.CrtYd and F.Fab. Footprint name `"Pinwright:<footprint id>"`, `(at x y rot)`, Reference and Value properties on F.SilkS / F.Fab. Pads `thru_hole` with `(layers "*.Cu" "*.Mask")`, and `np_thru_hole` for pads with `num: ""`. The netlist uses `(export (version "E") (design …) (components …) (nets …))`.
- [ ] **Step 5: Run** — PASS. **Step 6: Commit** `"Add KiCad PCB and netlist writers"`

### Task 8: Firmware and Wokwi writers

**Files:** Create `src/out/firmware.js`, `src/out/wokwi.js` · Test `test/firmware.test.js`

**Interfaces:** Produces `toArduino(design) → string` (reads `design.spec`) and `toWokwi(design) → object` (Wokwi `diagram.json` shape: `{ version: 1, author, editor: "wokwi", parts: [{ type, id, top, left, attrs }], connections: [[from, to, color, []]] }`).

- [ ] **Step 1: Write failing tests:** every MCU pin in `design.assignment.entries` appears in the sketch as a `#define` (Arduino pin names: `26` for GP26, `A0`/`4` style for the 32U4, a GPIO number for ESP32). The sketch has `setup()` and `loop()`. A usbHid design includes `Keyboard.h` (or the core's HID header) and the SOCD function only when `spec.socd !== "none"`. A matrix design scans rows. `toWokwi`: every connection end names an existing part id or the board. Parts with `wokwi: null` are listed in `attrs.notSimulated` of the board part, and stand-ins are labelled.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** with one small template function per part kind (no LLM). Each one prints its reading on `Serial` every 200 ms. The header comment lists the libraries (Adafruit_BME280, Adafruit_SSD1306, Adafruit_NeoPixel, Servo, SD).
- [ ] **Step 4: Run** — PASS. **Step 5: Commit** `"Add firmware and Wokwi exports"`

### Task 9: `solve()`, variants, golden examples, CLI

**Files:** Create `src/solver/mcu.js`, `src/solver/index.js`, `cli.js` · Test `test/solve.test.js`

**Interfaces:**
- Produces: `pickVariants(spec) → [{ id, label, mcu }]`; `solve(spec) → { designs: Design[], unmet: string|null, note: string|null }`.

- [ ] **Step 1: Write failing tests:**

```js
test("leverless + 4 macros: HID chips only, no esp32c3", () => { const r = solve(parseOffline("leverless controller with 4 macro buttons"));
  assert.ok(r.designs.length >= 2); assert.ok(r.designs.every(d => d.mcu !== "esp32c3")); });
test("plant monitor wants wifi: every variant has a radio", ...);
test("wireless variant only when the spec has no wireless", ...);
test("variants are unique by MCU; merged labels like 'Best fit · Budget'", ...);
test("each golden design has files and passes kicad parse", ...);   // the 5 golden prompts from spec §10
test("no MCU fits → designs [] and a reason", () => {
  const r = solve(normalizeSpec({ blocks: [{ part: "hall_key", count: 64 }, { part: "relay", count: 30 }], wireless: "wifi", usbHid: true }));
  assert.equal(r.designs.length, 0); assert.match(r.unmet, /.+/); });
test("zero blocks → one MCU-only design with a no-parts warning", ...);
test("cost = MCU + parts + supports", ...);
test("only one MCU fits → one design and a note that says why", ...);   // e.g. 3 ADC + USB HID + 26 GPIO → rp2040 only
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Candidates = MCUs that have the needed radio and usbHid and where `assignPins(...).ok`. **Best fit** = most spare pins. **Budget** = lowest cost. **Wireless** = when `spec.wireless === "none"`, the cheapest candidate for `{...spec, wireless: "ble"}`. One design per MCU, with labels joined by `" · "`. `unmet` = the reason from the MCU that came closest (fewest missing pins), prefixed with its name. `solve` runs the pipeline: expand → assign → netlist → checks → place → bom → files. `cli.js "<text>" [--json]`: offline parse → solve → print one line per variant (label, MCU, cost, check summary), or the full JSON.
- [ ] **Step 4: Run** `npm test` — PASS (all suites). Run `node cli.js "motion alarm"` — Expected: 2–3 lines of variants.
- [ ] **Step 5: Commit** `"Add solve pipeline, variants and CLI"`

### Task 10: Agent turn

**Files:** Create `src/agent.js` · Test `test/agent.test.js`

**Interfaces:**
- Consumes: `SpecSchema`, `normalizeSpec`, `parseOffline`.
- Produces: `runTurn({ messages, lastSpec }, { queryFn = claudeQuery } = {}) → Promise<{ action: "ask", question, chips, allowText } | { action: "spec", spec, source: "claude"|"offline" }>`. `messages: [{ role: "user"|"agent", text }]`. `claudeQuery(system, prompt, schema) → Promise<object>` wraps the Agent SDK exactly like `../boardsmith/src/claude.js` (`tools: []`, `settingSources: []`, `persistSession: false`, `effort: "low"`, `maxTurns: 3`, `outputFormat` json_schema).

- [ ] **Step 1: Write failing tests** with a fake `queryFn`:
  - The fake returns an ask → the result is an ask whose `chips` end with `"Design it now"` (added when missing, never doubled).
  - The fake returns a spec → `action: "spec"`, normalized, `source: "claude"`.
  - The last user text is `"Design it now"` → the prompt passed to `queryFn` contains `MUST submit_spec`. If the fake still asks, the result is a spec from `parseOffline(all user text)` with `source: "offline"`.
  - The messages hold 10 agent asks → same forced behaviour.
  - The fake throws, or returns JSON that fails the schema → offline spec.
  - `lastSpec` given → the prompt contains its JSON and the words `edit this spec`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Action schema: a zod object `{ action: enum["ask","spec"], question?, chips?: string[], allowText?, spec?: SpecSchema }`, refined so that the fields match the action. The system prompt states: the part ids from `PART_IDS` with a one-line meaning each; ask one question per turn until the kind and count of every part, power and wireless are known; 2–5 short chips; never ask about something already stated; put unmet requests in `unsupported`; every default you choose goes in `assumptions`. The prompt is the chat as `User:`/`Agent:` lines, plus `lastSpec` when present.
- [ ] **Step 4: Run** — PASS. **Step 5: Live check:** `node -e` one `runTurn` with "a plant monitor" → Expected: an ask with chips (needs your Claude Code login). Record the result in the commit message body. **Step 6: Commit** `"Add Claude agent turn"`

### Task 11: Server

**Files:** Create `server.js` · Test `test/server.test.js`

**Interfaces:**
- Produces: `createApp({ runTurn, solve }) → http.Server` (exported for tests; `node server.js` listens on PORT). `POST /api/chat { messages, lastSpec? }` → the ask action, or `{ action: "spec", spec, source, designs, unmet }`. `POST /api/solve { spec }` → `{ designs, unmet }`. Static files from `public/` and `src/` (the browser imports `src/catalog.js` for sim ranges). `/` redirects to `/public/`.

- [ ] **Step 1: Write failing tests** (listen on port 0, fetch): chat with a fake `runTurn` that returns spec → the response has `designs`. Invalid JSON → 400 `{ error }`. A body over 200 KB → 400. `GET /public/../package.json` → 404. The server still answers after a bad request.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** (shape like `../boardsmith/server.js`, with the size limit and try/catch per request). **Step 4: Run** — PASS. **Step 5: Commit** `"Add HTTP server"`

### Task 12: Page shell and chat

**Files:** Create `public/index.html`, `public/style.css`, `public/app.js`, `public/chat.js` · Test `test/chat.test.js`

**Interfaces:**
- Produces: `createChat({ send }) → { state, submit(text), choose(chip) }` in `public/chat.js` (no DOM; `send(messages, lastSpec) → Promise<response>`). `state = { messages, busy, lastSpec, designs, unmet, source }`. `app.js` renders `state` into the DOM and calls `renderBoard` / `renderSim` (Tasks 13–14).

- [ ] **Step 1: Write failing tests** for `createChat` with a fake slow `send`: two `submit` calls while `busy` → `send` called once; `choose("Design it now")` appends that text as a user message; a spec response sets `lastSpec`, `designs`, `unmet` and `busy=false`; a later `submit` passes `lastSpec`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** `chat.js`, then the page: chat column on the left (messages, chips as buttons that are disabled while busy, text box), and on the right a workspace with three example-prompt buttons until the first design arrives, then the variant tabs (label, MCU, cost, ✓/!/✗ counts), the board area, the simulator area, the checks list, the assumptions and unsupported list, and download buttons (Blob URLs from `design.files`; `diagram.json` and `design.json` through `JSON.stringify`). When `unmet` is set and there are no designs, show it as the panel message. A badge shows `Claude` or `offline parser`. Style: dark electronics workbench. Use the frontend-design skill for type and colour.
- [ ] **Step 4: Run** — PASS. **Step 5: Commit** `"Add page shell and chat"`

### Task 13: Board view

**Files:** Create `public/board.js`

**Interfaces:** Produces `renderBoard(svg: SVGElement, design: Design, { onHover(ref|null) }) → { highlight(ref|null) }`. Draws from `design.placement` + `footprint()` (import `/src/footprints.js`): board outline, footprint courtyard rectangles, pads (circle/rect/oval), ref labels, and ratsnest lines (per net, a minimum spanning tree over the pad positions, thin and straight). `highlight(ref)` brightens that part's pads and its nets.

- [ ] **Step 1:** Implement it, and wire it in `app.js`. Pointing at a part highlights its pin-table rows (Task 14).
- [ ] **Step 2: Verify in the browser** (`preview_start`): for the leverless prompt, `read_page` shows an `svg` with one `g[data-ref]` per part. A JS check: the count of `[data-ref]` equals `design.parts.length`. No console errors.
- [ ] **Step 3: Commit** `"Add board view"`

### Task 14: Simulator

**Files:** Create `public/sim-core.js`, `public/sim.js` · Test `test/sim.test.js`

**Interfaces:**
- Produces: `createSim(design, spec) → { press(ref, down), set(ref, value), toggle(ref), pins() → [{ pin, ref, signal, value }], hid() → { buttons: string[], report: number[] } | null }` in `sim-core.js` (no DOM). `renderSim(el, sim, design)` in `sim.js`: one control per part from `PARTS[part].sim`, plus a live pin table and a HID line.

- [ ] **Step 1: Write failing tests:** pressing a direct button → its pin reads `LOW`, and released → `HIGH` (pull-up). In a matrix, pressing a key → `pins()` shows its row/col pair as `LOW (scan)`. A soil slider at 50 % on a 12-bit MCU → `2048`, on the 32U4 → `512`. temp_humidity `set(…, 24.5)` → value `"24.5 °C @0x76"`. Toggling a relay → `ON`. With SOCD neutral, holding LEFT and RIGHT → neither shows in `hid().buttons`. A non-HID design → `hid()` is `null`. For the leverless template, buttons 1–4 are named LEFT, DOWN, RIGHT, UP (in the template order from Task 2); the rest are B1…Bn.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** both files. Wire `renderSim` in `app.js`. **Step 4: Run** — PASS.
- [ ] **Step 5: Verify in the browser:** click a button control → its pin row changes to LOW. Move a slider → the ADC value changes. No console errors.
- [ ] **Step 6: Commit** `"Add pin-level simulator"`

### Task 15: README and full demo check

**Files:** Create `README.md`, `.claude/launch.json` (name `pinwright`, `npm start`, port 5173)

- [ ] **Step 1:** Write the README: what it is (one paragraph), the pipeline diagram from spec §3, how to run, the files table, limits (no traces, no schematic, no firmware emulation in the page, Wokwi export instead), phase 2.
- [ ] **Step 2: Live demo run** in the browser preview with real Claude: type "plant monitor that waters itself", answer the chips until designs appear, switch the variants, use the simulator, then type "add an OLED screen" → the boards update with the oled. Download the `.kicad_pcb` → it parses (`node -e` with `parse`). Note anything that failed.
- [ ] **Step 3:** `npm test` — all pass. **Step 4: Commit** `"Add README and launch config"`
- [ ] **Step 5 (only if the user agrees):** `brew install --cask kicad`, then `kicad-cli pcb drc` on one golden board, and open it to look.
