# Pinwright — design spec

Date: 2026-12-05 · Status: approved in chat, waiting for review of this file

## 1. Job

A person describes a product that uses a microcontroller, in plain words: a leverless controller with macro keys, a plant monitor that waters itself, a motion alarm, a weather station. An agent asks follow-up questions until the spec is complete. Then Pinwright gives 2–3 board variants. Each variant has an MCU that fits, a pin map, a netlist, a placed KiCad PCB, starter firmware, a Wokwi export and a simulator in the browser.

It is a pitch demo for a job application. A full demo takes about 2 minutes: type one sentence, answer a few chips, get boards, press keys and move sliders on the board, download the KiCad file.

## 2. Rules

- **The LLM decides intent only.** Claude fills a `Spec`. Code makes every electrical decision: MCU choice, pins, nets, placement, checks, firmware. A design never uses a pin that the chip does not have.
- **Any MCU product.** The spec is a list of blocks from a part catalog. It is not limited to keys or controllers.
- **Never invent a part.** If a requested part is not in the catalog, the agent uses the closest part and records an assumption, or it records the part as "not supported yet".
- **One source of geometry.** The SVG board and the `.kicad_pcb` come from the same placement data.
- **Honest simulator.** It shows what the MCU reads and drives at each pin. It does not run firmware in v1 and it does not model analog circuits.

## 3. Architecture

```
Browser (one page)                        Node server
┌─────────────────────┐   POST /api/chat ┌──────────────────────────────┐
│ Chat + answer chips │ ───────────────▶ │ agent.js (Claude Agent SDK,  │
│                     │ ◀─────────────── │ local Claude Code login)     │
│ Variant tabs        │  ask | designs   │ actions: ask_user,           │
│ Board (SVG)         │                  │          submit_spec         │
│ Simulator + pins    │                  └──────────────┬───────────────┘
│ Checks              │                                 │ Spec (validated)
│ Downloads           │                  ┌──────────────▼───────────────┐
└─────────────────────┘                  │ solver/ (pure, tested)       │
                                         │ needs → mcu → pins → netlist │
                                         │ → place → checks → outputs   │
                                         └──────────────────────────────┘
```

Stack: Node 26, ES modules, no build step. Browser code is plain HTML/JS/SVG. Dependencies: `@anthropic-ai/claude-agent-sdk`, `zod`. Tests: `node:test`.

### Files

| File | Job |
| --- | --- |
| `src/catalog.js` | Parts and MCUs: needs, pins, footprints, cost, current, voltage |
| `src/spec.js` | `Spec` zod schema, `normalizeSpec`, offline keyword parser |
| `src/agent.js` | Claude chat turn → `ask_user` or `submit_spec` action |
| `src/solver/needs.js` | Spec → total needs (GPIO, ADC, PWM, I²C, SPI, radio, USB HID) |
| `src/solver/mcu.js` | Needs → candidate MCUs → variants |
| `src/solver/pins.js` | Pin assignment, key matrix, shared buses |
| `src/solver/netlist.js` | Parts + pin map → nets |
| `src/solver/place.js` | Footprint positions, board outline |
| `src/solver/checks.js` | Electrical and fit checks |
| `src/solver/index.js` | `solve(spec) → Design[]` |
| `src/out/kicad.js` | `.kicad_pcb` and `.net` writers |
| `src/out/firmware.js` | Arduino sketch from the pin map (templates, no LLM) |
| `src/out/wokwi.js` | Wokwi `diagram.json` |
| `server.js` | Static files, `POST /api/chat`, `POST /api/solve` |
| `cli.js` | `node cli.js "<text>" [--json]` with the offline parser |
| `public/` | `index.html`, `app.js`, `board.js`, `sim.js`, `style.css` |

## 4. Catalog

Each part says what it needs from the MCU, not which pin it uses.

| Part id | Needs | Notes |
| --- | --- | --- |
| `button` | 1 GPIO (or matrix cell) | MX switch footprint; diode when in matrix |
| `hall_key` | 1 ADC | Analog Hall sensor under a magnetic switch |
| `encoder` | 2 GPIO (+1 GPIO push) | EC11 |
| `potentiometer` | 1 ADC | |
| `pir` | 1 GPIO | HC-SR501 header |
| `ultrasonic` | 2 GPIO | HC-SR04, 5 V, echo needs divider on 3.3 V MCU |
| `soil_moisture` | 1 ADC | Capacitive probe header |
| `light` | 1 ADC | LDR + resistor divider |
| `temp_humidity` | I²C (0x76/0x77) | BME280 breakout |
| `imu` | I²C (0x68/0x69) | MPU-6050 breakout |
| `led` | 1 GPIO | LED + resistor |
| `rgb_strip` | 1 GPIO | WS2812B, 60 mA per LED at full white |
| `buzzer` | 1 PWM | |
| `relay` | 1 GPIO | Module with transistor driver |
| `servo` | 1 PWM | 5 V supply |
| `oled` | I²C (0x3C/0x3D) | SSD1306 128×64 |
| `microsd` | SPI + 1 CS | |
| `battery` | power block | LiPo + charger + regulator; enables low-power variant |

MCU modules (dev-board footprints, pin data from their datasheets):

| MCU id | Module | Radio | USB HID | ADC pins | Logic |
| --- | --- | --- | --- | --- | --- |
| `rp2040` | Raspberry Pi Pico | — | yes | 3 | 3.3 V |
| `esp32s3` | ESP32-S3-DevKitC-1 | Wi-Fi + BLE | yes | many | 3.3 V |
| `esp32c3` | ESP32-C3 SuperMini | Wi-Fi + BLE | no | 5 | 3.3 V |
| `atmega32u4` | Pro Micro | — | yes | ~9 | 5 V |

All four modules have USB on board, so the board needs no separate USB connector. Support parts the solver adds itself: key-matrix diodes, analog mux, pull-up resistors for I²C, level shifter or divider when the checks need one.

## 5. Spec

```js
{
  product: "plant monitor",              // short name
  blocks: [{ part: "soil_moisture", count: 2, purpose: "two pots" }, ...],
  power: "usb" | "battery",
  wireless: "none" | "wifi" | "ble",
  usbHid: boolean,                       // controller or keyboard
  socd: "none" | "neutral" | "last_win", // controllers only
  assumptions: ["..."],
  unsupported: ["..."]
}
```

`normalizeSpec` clamps counts (1–64 per block), drops unknown parts into `unsupported`, and fills defaults.

## 6. Agent

- Each turn the browser sends the full chat. The server keeps no state.
- Claude returns one structured action (JSON schema, draft-7 target):
  - `ask_user { question, chips: string[2..5], allowText }`
  - `submit_spec { spec }`
- **Question rule:** ask until the spec is complete, one question per turn, never about something already said. Required: kind and count of every part, power, wireless. Optional: anything that changes the board (matrix vs direct pins, a screen, a status LED).
- **"Design it now"** is always offered as a chip. When chosen, the next action must be `submit_spec`, with defaults listed in `assumptions`.
- **Safety cap:** after 10 questions the server forces `submit_spec`.
- **Edits after design:** the chat stays open. "Add an OLED" or "make it battery powered" produces a new `submit_spec` that starts from the last spec, and the boards are solved again.
- Model: `claude-haiku-5-5` by default, `PINWRIGHT_MODEL` overrides. Uses the local Claude Code login, no API key.
- **Offline fallback:** if Claude fails, the keyword parser builds the spec in one step, and the page shows "offline parser".

## 7. Solver

1. **Needs:** add up GPIO, ADC, PWM, I²C devices, SPI devices + CS lines, radio, USB HID, 5 V parts, current.
2. **Buttons:** ≤ free GPIO → direct pins. Otherwise a key matrix (rows × cols, diode per key). Hall keys never go in a matrix; they need ADC pins, and when the MCU has too few, the solver adds a CD74HC4067 analog mux (4 select GPIO + 1 ADC per 16 keys).
3. **MCU candidates:** every MCU whose pins, ADC, radio and USB HID satisfy the needs.
4. **Variants** (2–3, no duplicates):
   - **Best fit:** the MCU with the most spare pins that meets every need.
   - **Budget:** the cheapest MCU that meets every need.
   - **Wireless / Low-power:** the radio MCU, when wireless or battery is asked for or the spec allows it.
   If only one MCU fits, show one variant and say why.
5. **Pins:** ADC parts → ADC pins first; I²C → the module's default SDA/SCL, shared by all I²C parts; SPI → default bus, one CS each; PWM parts → PWM-capable pins; the rest → free GPIO. No pin twice.
6. **Netlist:** GND, 3V3, 5V/VBUS nets, one net per signal, I²C SDA/SCL nets with pull-ups, matrix row/col nets.
7. **Placement:** MCU module on the left or top; inputs in a grid by kind (buttons on 19.05 mm key pitch); outputs and sensor headers along the edge; board outline = bounding box + 5 mm margin.
8. **Checks** (pass / warn / fail, with a reason):
   - pins fit, no pin used twice
   - analog parts on ADC pins
   - I²C address clash (second identical part uses the alternate address, a third fails)
   - current budget: total vs 500 mA USB (or battery rating)
   - voltage level: 5 V parts on a 3.3 V MCU (WS2812 data, HC-SR04 echo) → warn + add shifter/divider
   - USB HID asked for but MCU lacks it → that MCU is not a candidate

`solve(spec)` returns `Design[]`:
`{ id, label, mcu, pinMap, matrix?, mux?, parts[], nets[], placement, board:{w,h}, bom[], cost, checks[], files:{ kicadPcb, netlist, firmware, wokwi } }`

## 8. Outputs

- **`.kicad_pcb`** — KiCad 8 format. Board outline on `Edge.Cuts`, footprints with pads at real positions, a net on every pad, reference labels on silkscreen. KiCad shows ratsnest lines. No copper traces.
- **`.net`** — KiCad netlist (s-expression): components with value and footprint, nets with nodes.
- **`firmware.ino`** — Arduino sketch from templates: pin defines from the pin map, setup per part, a loop that reads inputs and prints them on serial. Controllers get a HID report from the buttons (with SOCD). Library names are listed in a header comment.
- **`diagram.json`** — Wokwi diagram: nearest Wokwi board and parts, wired from the pin map. Parts with no Wokwi equivalent are left out and listed in a comment field. Paste it with `firmware.ino` into wokwi.com to run real firmware on an emulated chip.
- **`design.json`** — the whole `Design`.

## 9. UI

- **Left:** chat column. User messages, agent questions with chips, the "Design it now" chip, a text box. A small "Claude" or "offline parser" badge.
- **Right:** workspace, empty with three example prompts until the first design.
  - **Variant tabs:** label, MCU, cost, check summary.
  - **Board (SVG):** PCB look: outline, footprints, pads, silkscreen refs, ratsnest lines. Hover on a part lights its nets and its pin-table rows.
  - **Simulator:** one control per part — button (press), slider (soil moisture, light, potentiometer, Hall key travel, distance, temperature), toggle (PIR). Output parts show state and can be toggled. A live **pin table**: pin → part → value (HIGH/LOW, ADC 0–4095 or 0–1023, I²C reading, PWM duty). Controllers also show a USB HID report line with SOCD applied.
  - **Checks** with reasons. **Downloads:** `.kicad_pcb`, `.net`, `firmware.ino`, `diagram.json`, `design.json`.
- Visual direction: dark electronics workbench. Details are set during the build.

## 10. Testing

- **Solver unit tests:** needs sum, MCU choice, ADC placement, I²C sharing and address clash, matrix and mux, every check.
- **Golden examples** (offline parser → solve → assertions): leverless controller + 4 macro keys, plant monitor, PIR motion alarm, weather station with OLED, 12-key macropad with 2 encoders.
- **KiCad tests:** balanced s-expressions, every pad net exists in the net list, every signal net touches ≥ 2 pads, footprint count = BOM count.
- **Firmware / Wokwi tests:** every used pin appears in the sketch; `diagram.json` parses and every connection names an existing part.
- **Agent tests with a fake model:** ask action, spec action, "Design it now", the 10-question cap, invalid output → offline fallback.
- **Live checks:** one real Claude chat run; full demo flow in the browser preview.

## 11. Phase 2 (not in v1)

In-page firmware emulation for the RP2040 variant: `rp2040js` running a MicroPython image with a generated `main.py`, plus fake I²C sensor models. Starts with a spike to confirm ADC and I²C support.

## 12. Out of scope for v1

Copper trace routing, schematic (`.kicad_sch`) export, custom footprints beyond the catalog, real analog simulation, ESP32 or AVR emulation in the page, public hosting with an API key.
