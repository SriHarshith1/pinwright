// Parts and MCU modules. A part says what it needs from the MCU, never which pin it uses.
// pinout: pad names in order; pad number = index + 1.

const part = (id, label, kind, refPrefix, pinout, signals, extra = {}) => ({
  id, label, kind, refPrefix, pinout,
  signals: signals.map(([name, cap]) => ({ name, cap })),
  volts: 3.3, currentMa: 1, cost: 0.5, wokwi: null, sim: { control: "output" },
  ...extra,
});

const I2C = [["SDA", "i2c"], ["SCL", "i2c"]];
const slider = (min, max, unit) => ({ control: "slider", min, max, unit });

export const PARTS = Object.fromEntries([
  part("button", "Key switch", "input", "SW", ["SW", "COM"], [["SW", "gpio"]],
    { footprint: "mx_switch", cost: 0.4, wokwi: { type: "wokwi-pushbutton" }, sim: { control: "button" } }),
  part("hall_key", "Hall-effect key", "input", "HK", ["VCC", "OUT", "GND"], [["OUT", "adc"]],
    { footprint: "header_1x3", cost: 1.2, currentMa: 6, wokwi: { type: "wokwi-potentiometer", standIn: true }, sim: slider(0, 4, "mm") }),
  part("encoder", "Rotary encoder", "input", "ENC", ["A", "C", "B", "S1", "S2"], [["A", "gpio"], ["B", "gpio"], ["S1", "gpio"]],
    { footprint: "ec11", cost: 1.0, wokwi: { type: "wokwi-ky-040" }, sim: { control: "encoder" } }),
  part("potentiometer", "Potentiometer", "input", "RV", ["VCC", "WIPER", "GND"], [["WIPER", "adc"]],
    { footprint: "header_1x3", cost: 0.6, wokwi: { type: "wokwi-potentiometer" }, sim: slider(0, 100, "%") }),
  part("pir", "PIR motion sensor", "input", "J", ["VCC", "OUT", "GND"], [["OUT", "gpio"]],
    { footprint: "header_1x3", cost: 1.5, volts: 5, currentMa: 1, wokwi: { type: "wokwi-pir-motion-sensor" }, sim: { control: "toggle" } }),
  part("ultrasonic", "Ultrasonic distance (HC-SR04)", "input", "J", ["VCC", "TRIG", "ECHO", "GND"], [["TRIG", "gpio"], ["ECHO", "gpio"]],
    { footprint: "header_1x4", cost: 1.5, volts: 5, currentMa: 15, wokwi: { type: "wokwi-hc-sr04" }, sim: slider(2, 400, "cm") }),
  part("soil_moisture", "Soil moisture probe", "input", "J", ["VCC", "GND", "SIG"], [["SIG", "adc"]],
    { footprint: "header_1x3", cost: 1.5, currentMa: 5, wokwi: { type: "wokwi-potentiometer", standIn: true }, sim: slider(0, 100, "%") }),
  part("light", "Light sensor (LDR)", "input", "J", ["VCC", "GND", "SIG"], [["SIG", "adc"]],
    { footprint: "header_1x3", cost: 0.5, wokwi: { type: "wokwi-photoresistor-sensor" }, sim: slider(0, 100, "%") }),
  part("temp_humidity", "Temp / humidity (BME280)", "input", "U", ["VCC", "GND", "SCL", "SDA"], I2C,
    { footprint: "header_1x4", cost: 3.0, i2cAddrs: [0x76, 0x77], sim: slider(-10, 50, "°C") }),
  part("imu", "IMU (MPU-6050)", "input", "U", ["VCC", "GND", "SCL", "SDA"], I2C,
    { footprint: "header_1x4", cost: 2.0, currentMa: 4, i2cAddrs: [0x68, 0x69], wokwi: { type: "wokwi-mpu6050" }, sim: slider(-90, 90, "°") }),
  part("oled", "OLED screen (SSD1306)", "output", "U", ["VCC", "GND", "SCL", "SDA"], I2C,
    { footprint: "header_1x4", cost: 3.0, currentMa: 20, i2cAddrs: [0x3c, 0x3d], wokwi: { type: "board-ssd1306" }, sim: { control: "output" } }),
  part("led", "LED", "output", "D", ["K", "A"], [["A", "gpio"]],
    { footprint: "led_5mm", cost: 0.1, currentMa: 10, wokwi: { type: "wokwi-led" }, sim: { control: "output" } }),
  part("rgb_strip", "RGB LED strip (WS2812B)", "output", "J", ["VCC", "DIN", "GND"], [["DIN", "gpio"]],
    { footprint: "header_1x3", cost: 0.3, volts: 5, currentMa: 60, perUnitLeds: true, wokwi: { type: "wokwi-neopixel" }, sim: { control: "output" } }),
  part("buzzer", "Buzzer", "output", "BZ", ["SIG", "GND"], [["SIG", "pwm"]],
    { footprint: "buzzer_12mm", cost: 0.5, currentMa: 30, wokwi: { type: "wokwi-buzzer" }, sim: { control: "output" } }),
  part("relay", "Relay module", "output", "K", ["VCC", "GND", "IN"], [["IN", "gpio"]],
    { footprint: "header_1x3", cost: 1.5, volts: 5, currentMa: 70, wokwi: { type: "wokwi-relay-module" }, sim: { control: "output" } }),
  part("servo", "Servo (SG90)", "output", "J", ["GND", "VCC", "PWM"], [["PWM", "pwm"]],
    { footprint: "header_1x3", cost: 2.0, volts: 5, currentMa: 250, wokwi: { type: "wokwi-servo" }, sim: { control: "output" } }),
  part("microsd", "microSD card", "output", "J", ["CS", "SCK", "MOSI", "MISO", "VCC", "GND"],
    [["SCK", "spi"], ["MOSI", "spi"], ["MISO", "spi"], ["CS", "cs"]],
    { footprint: "header_1x6", cost: 1.5, currentMa: 50, wokwi: { type: "wokwi-microsd-card" }, sim: { control: "output" } }),
  part("battery", "LiPo battery + charger", "power", "BT", ["B+", "B-", "OUT+", "OUT-"], [],
    { footprint: "header_1x4", cost: 6.0, currentMa: 0, sim: { control: "output" } }),
].map((p) => [p.id, p]));

export const SUPPORT = Object.fromEntries([
  part("diode", "Diode 1N4148", "support", "D", ["K", "A"], [], { footprint: "diode_do35", cost: 0.02, value: "1N4148" }),
  part("resistor", "Resistor", "support", "R", ["1", "2"], [], { footprint: "r_axial", cost: 0.02, value: "10k" }),
  part("mux", "Analog mux CD74HC4067", "support", "U",
    ["SIG", "S0", "S1", "S2", "S3", "EN", "VCC", "GND", ...Array.from({ length: 16 }, (_, i) => `C${i}`)], [],
    { footprint: "header_1x24", cost: 1.5, value: "CD74HC4067" }),
  part("level_shifter", "Level shifter 74AHCT125", "support", "U", ["LV", "HV", "GND", "IN", "OUT"], [],
    { footprint: "header_1x5", cost: 0.8, value: "74AHCT125" }),
].map((p) => [p.id, p]));

const pins = (list, adc = [], pwm = null) =>
  list.map(([name, padNo]) => ({
    name, pad: padNo,
    caps: ["gpio", ...(adc.includes(name) ? ["adc"] : []), ...(pwm === null || pwm.includes(name) ? ["pwm"] : [])],
  }));

export const MCUS = {
  rp2040: {
    id: "rp2040", label: "RP2040", module: "Raspberry Pi Pico", cost: 4, radio: [], usbHid: true, logicV: 3.3, adcBits: 12,
    footprint: "module_pico",
    pins: pins([["GP0", 1], ["GP1", 2], ["GP2", 4], ["GP3", 5], ["GP4", 6], ["GP5", 7], ["GP6", 9], ["GP7", 10],
      ["GP8", 11], ["GP9", 12], ["GP10", 14], ["GP11", 15], ["GP12", 16], ["GP13", 17], ["GP14", 19], ["GP15", 20],
      ["GP16", 21], ["GP17", 22], ["GP18", 24], ["GP19", 25], ["GP20", 26], ["GP21", 27], ["GP22", 29],
      ["GP26", 31], ["GP27", 32], ["GP28", 34]], ["GP26", "GP27", "GP28"]),
    i2c: { sda: "GP4", scl: "GP5" }, spi: { sck: "GP18", mosi: "GP19", miso: "GP16" },
    power: { gnd: [3, 8, 13, 18, 23, 28, 33, 38], v3: 36, vin: 39 },
    wokwi: { type: "wokwi-pi-pico" },
  },
  esp32s3: {
    id: "esp32s3", label: "ESP32-S3", module: "ESP32-S3-DevKitC-1", cost: 15, radio: ["wifi", "ble"], usbHid: true, logicV: 3.3, adcBits: 12,
    footprint: "module_esp32s3_devkitc",
    // J1 = pads 1-22 (top to bottom); J3 pin k = pad 45 - k. ADC1 only (GPIO1-10): ADC2 cannot work with Wi-Fi on.
    // Left out: GPIO0/3/45/46 (straps), 19/20 (USB), 35-37 (octal PSRAM), 43/44 (UART0).
    pins: pins([["GPIO4", 4], ["GPIO5", 5], ["GPIO6", 6], ["GPIO7", 7], ["GPIO15", 8], ["GPIO16", 9], ["GPIO17", 10],
      ["GPIO18", 11], ["GPIO8", 12], ["GPIO9", 15], ["GPIO10", 16], ["GPIO11", 17], ["GPIO12", 18], ["GPIO13", 19],
      ["GPIO14", 20], ["GPIO1", 41], ["GPIO2", 40], ["GPIO42", 39], ["GPIO41", 38], ["GPIO40", 37], ["GPIO39", 36],
      ["GPIO38", 35], ["GPIO48", 29], ["GPIO47", 28], ["GPIO21", 27]],
      ["GPIO1", "GPIO2", "GPIO4", "GPIO5", "GPIO6", "GPIO7", "GPIO8", "GPIO9", "GPIO10"]),
    i2c: { sda: "GPIO8", scl: "GPIO9" }, spi: { sck: "GPIO12", mosi: "GPIO11", miso: "GPIO13" },
    power: { gnd: [22, 23, 24, 44], v3: 1, vin: 21 },
    wokwi: { type: "board-esp32-s3-devkitc-1" },
  },
  esp32c3: {
    id: "esp32c3", label: "ESP32-C3", module: "ESP32-C3 SuperMini", cost: 3, radio: ["wifi", "ble"], usbHid: false, logicV: 3.3, adcBits: 12,
    footprint: "module_esp32c3_supermini",
    // Left side pads 1-8: 5V, GND, 3V3, GPIO4..GPIO0. Right side pads 9-16 bottom to top: GPIO21, 20, 10, 9, 8, 7, 6, 5.
    // GPIO8/9 left out (strap pins).
    pins: pins([["GPIO4", 4], ["GPIO3", 5], ["GPIO2", 6], ["GPIO1", 7], ["GPIO0", 8], ["GPIO21", 9], ["GPIO20", 10],
      ["GPIO10", 11], ["GPIO7", 14], ["GPIO6", 15], ["GPIO5", 16]], ["GPIO0", "GPIO1", "GPIO2", "GPIO3", "GPIO4"]),
    i2c: { sda: "GPIO5", scl: "GPIO6" }, spi: { sck: "GPIO4", mosi: "GPIO7", miso: "GPIO10" }, // GPIO2 is a strap pin
    power: { gnd: [2], v3: 3, vin: 1 },
    wokwi: { type: "board-esp32-c3-devkitm-1", note: "Wokwi has no SuperMini; DevKitM-1 uses the same chip" },
  },
  atmega32u4: {
    id: "atmega32u4", label: "ATmega32U4", module: "Pro Micro", cost: 6, radio: [], usbHid: true, logicV: 5, adcBits: 10,
    footprint: "module_promicro",
    // Left pads 1-12: D1, D0, GND, GND, D2..D9. Right pads 13-24 bottom to top: D10, D16, D14, D15, A0, A1, A2, A3, VCC, RST, GND, RAW.
    pins: pins([["D1", 1], ["D0", 2], ["D2", 5], ["D3", 6], ["D4", 7], ["D5", 8], ["D6", 9], ["D7", 10], ["D8", 11],
      ["D9", 12], ["D10", 13], ["D16", 14], ["D14", 15], ["D15", 16], ["A0", 17], ["A1", 18], ["A2", 19], ["A3", 20]],
      ["A0", "A1", "A2", "A3", "D4", "D6", "D8", "D9", "D10"], ["D3", "D5", "D6", "D9", "D10"]),
    i2c: { sda: "D2", scl: "D3" }, spi: { sck: "D15", mosi: "D16", miso: "D14" },
    // analogRead() channel names: D4 is A6, D6 is A7, ... Use A0-A3 first.
    adcAlias: { D4: "A6", D6: "A7", D8: "A8", D9: "A9", D10: "A10" }, adcFirst: ["A0", "A1", "A2", "A3"],
    power: { gnd: [3, 4, 23], v3: 21, vin: 24 },
    wokwi: { type: "wokwi-arduino-nano", note: "Wokwi has no ATmega32U4 board; Nano (ATmega328P) is the nearest, USB HID will not run" },
  },
};
