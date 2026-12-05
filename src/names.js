// Human names and HID keys for buttons. Controllers (SOCD on) start with the four directions.
// Shared by the firmware writer (Node) and the simulator (browser).

const DIRECTIONS = [["LEFT", "a"], ["DOWN", "s"], ["RIGHT", "d"], ["UP", "w"]];
const KEYS = "1234567890qertyuiopfghjklzxcvbnm";

export function buttonNames(design) {
  const buttons = design.parts.filter((p) => p.part === "button");
  const controller = design.spec.socd !== "none";
  return buttons.map((b, i) => {
    if (controller && i < 4) return { ref: b.ref, name: DIRECTIONS[i][0], key: DIRECTIONS[i][1] };
    const k = controller ? i - 4 : i;
    return { ref: b.ref, name: `B${k + 1}`, key: KEYS[k % KEYS.length] };
  });
}
