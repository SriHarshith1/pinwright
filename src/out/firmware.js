// Starter Arduino sketch from the pin map. Templates only, no LLM: every pin comes from the solver.
import { MCUS, PARTS } from "../catalog.js";
import { buttonNames } from "../names.js";

const BUS = { SDA: "I2C_SDA", SCL: "I2C_SCL", SCK: "SPI_SCK", MOSI: "SPI_MOSI", MISO: "SPI_MISO" };

export const arduinoPin = (name) => (/^A\d+$/.test(name) ? name : name.replace(/^\D+/, ""));

// The value a #define gets: Pro Micro analog pins use their analogRead() channel name (D4 -> A6).
export const pinLabel = (mcu, e) => (e.cap === "adc" && mcu.adcAlias?.[e.pin]) || arduinoPin(e.pin);

export function defineName(e) {
  if ((e.cap === "i2c" || e.cap === "spi") && BUS[e.signal]) return BUS[e.signal];
  if (e.ref === "MATRIX") return e.signal;
  if (e.ref === "MUX") return `MUX_${e.signal}`;
  return `${e.ref}_${e.signal}`;
}

export function toArduino(design) {
  const { spec, assignment } = design;
  const mcu = MCUS[design.mcu];
  const inst = design.parts.filter((p) => PARTS[p.part]);
  const of = (id) => inst.filter((p) => p.part === id);
  const esp = mcu.id.startsWith("esp32");
  const libs = new Set();
  const inc = [], glob = [], setup = ["  Serial.begin(115200);"], loop = [];

  const defines = new Map();
  for (const e of assignment.entries) defines.set(defineName(e), pinLabel(mcu, e));

  // I2C / SPI
  if (assignment.entries.some((e) => e.cap === "i2c")) {
    inc.push("#include <Wire.h>");
    if (esp) setup.push("  Wire.begin(I2C_SDA, I2C_SCL);");
    else if (mcu.id === "rp2040") setup.push("  Wire.setSDA(I2C_SDA);", "  Wire.setSCL(I2C_SCL);", "  Wire.begin();");
    else setup.push("  Wire.begin();");
  }
  of("temp_humidity").forEach((p, i) => {
    libs.add("Adafruit BME280"); inc.push("#include <Adafruit_BME280.h>");
    glob.push(`Adafruit_BME280 bme${i};`);
    setup.push(`  bme${i}.begin(0x${PARTS.temp_humidity.i2cAddrs[i % 2].toString(16)});`);
    loop.push(`  Serial.print("${p.ref} °C "); Serial.println(bme${i}.readTemperature());`);
  });
  of("imu").forEach((p, i) => {
    libs.add("Adafruit MPU6050"); inc.push("#include <Adafruit_MPU6050.h>");
    glob.push(`Adafruit_MPU6050 mpu${i};`);
    setup.push(`  mpu${i}.begin(0x${PARTS.imu.i2cAddrs[i % 2].toString(16)});`);
    loop.push(`  { sensors_event_t a, g, t; mpu${i}.getEvent(&a, &g, &t); Serial.print("${p.ref} ax "); Serial.println(a.acceleration.x); }`);
  });
  of("oled").forEach((p, i) => {
    libs.add("Adafruit SSD1306"); inc.push("#include <Adafruit_SSD1306.h>");
    glob.push(`Adafruit_SSD1306 oled${i}(128, 64, &Wire, -1);`);
    setup.push(`  oled${i}.begin(SSD1306_SWITCHCAPVCC, 0x${PARTS.oled.i2cAddrs[i % 2].toString(16)});`, `  oled${i}.clearDisplay(); oled${i}.display();`);
  });
  of("microsd").forEach((p) => {
    libs.add("SD"); inc.push("#include <SPI.h>", "#include <SD.h>");
    setup.push(`  SD.begin(${p.ref}_CS);`);
  });

  // Simple pins
  of("led").forEach((p) => setup.push(`  pinMode(${p.ref}_A, OUTPUT);  // drive the LED here`));
  of("relay").forEach((p) => setup.push(`  pinMode(${p.ref}_IN, OUTPUT);  // HIGH switches the relay`));
  of("buzzer").forEach((p) => setup.push(`  pinMode(${p.ref}_SIG, OUTPUT);  // tone(${p.ref}_SIG, 2000) to beep`));
  of("pir").forEach((p) => {
    setup.push(`  pinMode(${p.ref}_OUT, INPUT);`);
    loop.push(`  Serial.print("${p.ref} motion "); Serial.println(digitalRead(${p.ref}_OUT));`);
  });
  of("ultrasonic").forEach((p) => {
    setup.push(`  pinMode(${p.ref}_TRIG, OUTPUT);`, `  pinMode(${p.ref}_ECHO, INPUT);`);
    loop.push(`  digitalWrite(${p.ref}_TRIG, HIGH); delayMicroseconds(10); digitalWrite(${p.ref}_TRIG, LOW);`,
      `  Serial.print("${p.ref} cm "); Serial.println(pulseIn(${p.ref}_ECHO, HIGH, 30000) / 58);`);
  });
  of("encoder").forEach((p) => {
    for (const s of ["A", "B", "S1"]) setup.push(`  pinMode(${p.ref}_${s}, INPUT_PULLUP);`);
    loop.push(`  Serial.print("${p.ref} A/B/push "); Serial.print(digitalRead(${p.ref}_A)); Serial.print(digitalRead(${p.ref}_B)); Serial.println(digitalRead(${p.ref}_S1));`);
  });
  for (const id of ["soil_moisture", "light", "potentiometer"]) {
    const sig = PARTS[id].signals[0].name;
    of(id).forEach((p) => loop.push(`  Serial.print("${p.ref} ${id} "); Serial.println(analogRead(${p.ref}_${sig}));`));
  }
  of("rgb_strip").forEach((p) => {
    libs.add("Adafruit NeoPixel"); inc.push("#include <Adafruit_NeoPixel.h>");
    const leds = /×(\d+)/.exec(p.value)?.[1] ?? 1;
    glob.push(`Adafruit_NeoPixel ${p.ref.toLowerCase()}(${leds}, ${p.ref}_DIN, NEO_GRB + NEO_KHZ800);`);
    setup.push(`  ${p.ref.toLowerCase()}.begin(); ${p.ref.toLowerCase()}.show();`);
  });
  of("servo").forEach((p) => {
    libs.add(esp ? "ESP32Servo" : "Servo"); inc.push(esp ? "#include <ESP32Servo.h>" : "#include <Servo.h>");
    glob.push(`Servo ${p.ref.toLowerCase()};`);
    setup.push(`  ${p.ref.toLowerCase()}.attach(${p.ref}_PWM); ${p.ref.toLowerCase()}.write(90);`);
  });

  // Hall keys (direct or via mux)
  const mux = assignment.mux;
  if (mux) {
    for (let s = 0; s < 4; s++) setup.push(`  pinMode(MUX_S${s}, OUTPUT);`);
    glob.push("int readMux(int sigPin, int ch) {", "  digitalWrite(MUX_S0, ch & 1); digitalWrite(MUX_S1, ch & 2); digitalWrite(MUX_S2, ch & 4); digitalWrite(MUX_S3, ch & 8);",
      "  delayMicroseconds(5);", "  return analogRead(sigPin);", "}");
    for (const c of mux.channels) loop.push(`  Serial.print("${c.ref} "); Serial.println(readMux(MUX_SIG${c.mux}, ${c.ch}));`);
  } else {
    of("hall_key").forEach((p) => loop.push(`  Serial.print("${p.ref} travel "); Serial.println(analogRead(${p.ref}_OUT));`));
  }

  // Buttons: read into pressed[], optional SOCD, optional USB keyboard
  const names = buttonNames(design);
  if (names.length) {
    glob.push(`const int BUTTONS = ${names.length};`, "bool pressed[BUTTONS];", "bool wasPressed[BUTTONS];", "bool sent[BUTTONS];",
      "unsigned long pressedAt[BUTTONS];  // time of the newest press, for SOCD",
      `const uint8_t KEYS[BUTTONS] = { ${names.map((b) => `0x${b.code.toString(16)}`).join(", ")} };`,
      `// ${names.map((b) => `${b.ref}=${b.name}:${b.key}`).join(" ")}`,
      "void markEdges() {",
      "  for (int i = 0; i < BUTTONS; i++) { if (pressed[i] && !wasPressed[i]) pressedAt[i] = micros(); wasPressed[i] = pressed[i]; }",
      "}");
    const m = assignment.matrix;
    if (m) {
      for (let r = 0; r < m.rows; r++) setup.push(`  pinMode(ROW${r}, OUTPUT); digitalWrite(ROW${r}, HIGH);`);
      for (let c = 0; c < m.cols; c++) setup.push(`  pinMode(COL${c}, INPUT_PULLUP);`);
      glob.push("void readButtons() {");
      for (let r = 0; r < m.rows; r++) {
        glob.push(`  digitalWrite(ROW${r}, LOW); delayMicroseconds(5);`);
        m.cells.filter((c) => c.row === r).forEach((c) =>
          glob.push(`  pressed[${names.findIndex((b) => b.ref === c.ref)}] = !digitalRead(COL${c.col});  // ${c.ref}`));
        glob.push(`  digitalWrite(ROW${r}, HIGH);`);
      }
      glob.push("}");
    } else {
      names.forEach((b) => setup.push(`  pinMode(${b.ref}_SW, INPUT_PULLUP);`));
      glob.push("void readButtons() {", ...names.map((b, i) => `  pressed[${i}] = !digitalRead(${b.ref}_SW);  // ${b.name}`), "}");
    }
    loop.unshift("  readButtons();", "  markEdges();");
    if (spec.socd !== "none") {
      glob.push(`// SOCD cleaning (${spec.socd}): opposite directions never reach the host together.`,
        "void socd(int a, int b) {",
        "  if (!(pressed[a] && pressed[b])) return;",
        spec.socd === "neutral" ? "  pressed[a] = pressed[b] = false;" : "  if (pressedAt[a] > pressedAt[b]) pressed[b] = false; else pressed[a] = false;  // newest press wins",
        "}");
      loop.splice(2, 0, "  socd(0, 2);  // LEFT + RIGHT", "  socd(1, 3);  // DOWN + UP");
    }
    if (spec.usbHid) {
      if (mcu.id === "esp32s3") { inc.push('#include "USB.h"', '#include "USBHIDKeyboard.h"'); glob.push("USBHIDKeyboard Keyboard;"); setup.push("  Keyboard.begin(); USB.begin();"); }
      else { inc.push("#include <Keyboard.h>"); setup.push("  Keyboard.begin();"); }
      loop.push("  for (int i = 0; i < BUTTONS; i++) {",
        "    if (pressed[i] != sent[i]) { pressed[i] ? Keyboard.press(KEYS[i]) : Keyboard.release(KEYS[i]); sent[i] = pressed[i]; }",
        "  }");
    } else {
      loop.push("  for (int i = 0; i < BUTTONS; i++) if (pressed[i]) { Serial.print(\"button \"); Serial.println(KEYS[i]); }");
    }
  }

  const header = [
    `// ${spec.product} — ${design.label} (${mcu.module})`,
    "// Generated by Pinwright from the board's pin map. Edit the loop to add your behaviour.",
    `// Board: ${mcu.id === "rp2040" ? "Raspberry Pi Pico (arduino-pico core)" : mcu.id === "atmega32u4" ? "SparkFun Pro Micro" : mcu.module + " (esp32 core)"}`,
    `// Libraries: ${libs.size ? [...libs].join(", ") : "none"}`,
    "",
  ];
  return [
    ...header,
    ...[...new Set(inc)],
    "",
    ...[...defines].map(([k, v]) => `#define ${k} ${v}`),
    "",
    ...glob,
    "",
    "void setup() {", ...setup, "}",
    "",
    "void loop() {", ...loop, `  delay(${spec.usbHid ? 1 : 200});`, "}",
    "",
  ].join("\n");
}
