# Pinwright

Describe a microcontroller product in a chat: a leverless controller with macro keys, a plant monitor that waters itself, a motion alarm. An agent asks the follow-up questions it needs, with answer chips. Then Pinwright gives 2–3 board variants. Each variant has a chip that fits, a pin map, a netlist, a placed KiCad PCB, starter firmware, a Wokwi export and a simulator you can press in the browser.

```
"plant monitor that waters itself and sends a phone alert"
        │
        ▼  agent.js — Claude asks until the spec is complete (chips, "Design it now", 10-question cap)
      Spec   { blocks: [soil_moisture ×1, relay ×1], power, wireless: wifi, usbHid, socd, assumptions }
        │
        ▼  solver/ — code only, tested
   needs → MCU candidates → pins (ADC, I²C/SPI buses, PWM, key matrix, analog mux)
         → netlist (+ diodes, pull-ups, dividers, level shifter) → checks → placement
        │
        ▼  out/
   .kicad_pcb (KiCad 8, placed, ratsnest) · .net · firmware.ino · Wokwi diagram.json
        │
        ▼  public/
   board SVG (same placement as the KiCad file) · pin-level simulator · USB HID report
```

The LLM only fills the spec. Code makes every electrical decision, so a design never uses a pin the chip does not have.

![How Pinwright works: the tech flowchart](docs/architecture/architecture.svg)

The full flowchart is in [docs/architecture/architecture.svg](docs/architecture/architecture.svg). To rebuild it after a change, run `node docs/architecture/build.mjs`.

## Run

```sh
npm install
npm start            # http://localhost:5173  (PORT=5174 npm start for another port)
npm test             # 119 tests: catalog, parser, pins, netlist, checks, placement, writers, solve, agent, server, chat, simulator
node cli.js "motion alarm"            # offline parser + solver, one line per variant
node cli.js "macropad with 12 keys and 2 knobs" --json
```

The agent uses the Claude Agent SDK, which runs your local Claude Code login: no API key. The default model is `claude-haiku-5-5`, and `PINWRIGHT_MODEL` changes it. If Claude is not reachable, the offline keyword parser fills the spec and the page shows "offline parser".

## Models

The chat runs on any of these. Pick one with the **Model** button in the page, or set server defaults with env vars.

| Provider | How it signs in |
|---|---|
| Claude (your Claude Code login) | The Claude Agent SDK and your local Claude Code login. For your own machine only. |
| Claude (API key) | The Claude Agent SDK with an `ANTHROPIC_API_KEY`. |
| OpenAI, Gemini, OpenRouter | Their OpenAI-compatible endpoint and your API key. |
| Ollama, other OpenAI-compatible URL | A local server, for example `http://localhost:11434/v1`. |

Server defaults: `PINWRIGHT_PROVIDER`, `PINWRIGHT_MODEL`, `PINWRIGHT_API_KEY`, `PINWRIGHT_BASE_URL`.
A key typed in the page stays in that browser tab and goes to the server with each message only.

**Hosting for other people:** set `PINWRIGHT_HOSTED=1`. This turns off the Claude Code login, Ollama and custom URLs.
Anthropic does not allow third-party apps to offer claude.ai login to their users without approval, so other people
must use an API key (yours on the server, or their own in the page).

## Evals

`npm run eval` runs the agent against `evals/cases.json` (20 devices). A second model plays the person: it knows a
hidden persona and answers only what the agent asks. The finished spec is scored field by field (part counts,
power, wireless, USB HID, SOCD, unsupported parts) and then solved. The offline parser is the baseline.

```bash
npm run eval -- --limit 3
npm run eval -- --provider claude --model claude-sonnet-5-5
npm run eval -- --provider ollama --model qwen3
```

Results go to `evals/results/` as JSON (with transcripts) and a markdown table.

Latest run (2026-12-05, 20 cases, Claude Haiku 5.5 as the simulated user):

| Metric | Sonnet 5.5 | Haiku 5.5 | Offline parser |
|---|---|---|---|
| Specs exact (pass) | 14 of 20 (70%) | 13 of 20 (65%) | 2 of 20 (10%) |
| Field score | 95% | 95% | 71% |
| Questions per case | 2.4 | 4.0 | 0 |
| Specs that gave a board | 20 of 20 | 20 of 20 | – |

Both models miss the same 4 cases: `plant-monitor` (they never ask how many pots, so they assume 1 probe),
`hitbox-plain` (neutral SOCD instead of last-input-wins), `desk-lamp` (no knob) and `door-beeper-vague`.

### Board evals

`npm run eval:board` checks that each board works, with no LLM. It builds boards from the 20 cases, 10 templates
and random specs (`--random 300 --seed 1`), and checks every variant. With `--random 2000` it checks 3,109 boards
from 2,030 specs with 0 findings (60 specs fit no chip).

- **Stimulus:** press each button, press direction pairs, sweep each analog part, switch each output, turn each encoder.
- **Oracle:** sources that must agree. The netlist is traced by pads (never by net names). The firmware is parsed
  as text. The simulator must move the same MCU pin that the copper reaches.
- **Checks:** wiring and pin capability, matrix diodes and their direction, mux channels, firmware `#define`s,
  unique keys, scan rows and columns, SOCD rules, HID reports, analog sweeps 0 to max, quadrature steps.

`test/board-eval.test.js` plants bugs (a swapped wire, a reversed diode, a duplicate key, missing SOCD,
a pin map that disagrees with the copper) and proves the checker catches each one.

## Catalog

- **MCUs:** RP2040 (Pico), ESP32-S3 (DevKitC-1), ESP32-C3 (SuperMini), ATmega32U4 (Pro Micro)
- **Inputs:** key switch, Hall-effect key, rotary encoder, potentiometer, PIR motion, ultrasonic distance, soil moisture, light (LDR), temp/humidity (BME280), IMU (MPU-6050)
- **Outputs:** LED, RGB strip (WS2812B), buzzer, relay, servo, OLED (SSD1306), microSD
- **Power:** USB, or LiPo battery + charger

Variants: **Best fit** (most spare pins), **Budget** (cheapest chip), **Wireless** (cheapest radio chip, when you did not ask for wireless). One chip can hold more than one role.

## Files

| Path | Job |
| --- | --- |
| `src/catalog.js`, `src/footprints.js` | Parts, MCU pin data, footprint geometry |
| `src/spec.js` | Spec schema, normalizer, offline parser |
| `src/agent.js` | One chat turn: `ask_user` or `submit_spec` |
| `src/solver/` | needs, pins, netlist, checks, place, mcu (variants), index (`solve`) |
| `src/out/` | KiCad PCB + netlist, Arduino sketch, Wokwi diagram |
| `src/names.js` | Button names and HID keys (LEFT/DOWN/RIGHT/UP first on controllers) |
| `server.js` | Static files, `POST /api/chat`, `POST /api/solve` |
| `public/` | Chat, board view, simulator |
| `docs/architecture/` | Tech flowchart (`build.mjs` writes the SVG and a page) |

## Limits

- The PCB is placed, not routed: KiCad shows ratsnest lines, and no copper traces exist. There is no schematic file.
- Footprints are simplified. The ESP32-S3/C3 header row spacing must be checked against the module drawings before you order a board.
- The simulator shows pin values. It does not run firmware. To run the real firmware, paste `firmware.ino` and `diagram.json` into wokwi.com (matrix keys and the BME280 are not wired there).
- Phase 2: run the RP2040 firmware in the page with `rp2040js` + MicroPython.
