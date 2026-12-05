// Human names and HID keys for buttons. Controllers (SOCD on) start with the four directions.
// Shared by the firmware writer (Node) and the simulator (browser).
// key: label; code: Arduino Keyboard.press() value; hid: USB HID usage id.

const DIRECTIONS = [["LEFT", "a"], ["DOWN", "s"], ["RIGHT", "d"], ["UP", "w"]];

const char = (c) => ({ key: c, code: c.charCodeAt(0), hid: /[a-z]/.test(c) ? 0x04 + c.charCodeAt(0) - 97 : c === "0" ? 0x27 : 0x1d + Number(c) });
const KEY_TABLE = [
  ..."1234567890qertyuiopfghjklzxcvbnmasdw".split("").map(char),
  ...Array.from({ length: 12 }, (_, i) => ({ key: `F${i + 1}`, code: 0xc2 + i, hid: 0x3a + i })),
  ...Array.from({ length: 12 }, (_, i) => ({ key: `F${i + 13}`, code: 0xf0 + i, hid: 0x68 + i })),
  { key: "INSERT", code: 0xd1, hid: 0x49 }, { key: "HOME", code: 0xd2, hid: 0x4a },
  { key: "PAGE_UP", code: 0xd3, hid: 0x4b }, { key: "DELETE", code: 0xd4, hid: 0x4c },
]; // 64 different keys: one per button up to the 64-per-part limit

export function buttonNames(design) {
  const buttons = design.parts.filter((p) => p.part === "button");
  const controller = design.spec.socd !== "none";
  const pool = controller ? KEY_TABLE.filter((k) => !"asdw".includes(k.key) || k.key.length > 1) : KEY_TABLE;
  return buttons.map((b, i) => {
    if (controller && i < 4) return { ref: b.ref, name: DIRECTIONS[i][0], ...char(DIRECTIONS[i][1]) };
    const k = controller ? i - 4 : i;
    return { ref: b.ref, name: `B${k + 1}`, ...pool[k % pool.length] };
  });
}
