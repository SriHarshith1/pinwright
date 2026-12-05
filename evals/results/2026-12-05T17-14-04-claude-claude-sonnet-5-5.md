# Pinwright agent eval — claude/claude-sonnet-5-5

Simulated user: claude-haiku-5-5. Cases: 20. 2026-12-05T17:14:04.295Z

| Metric | Agent | Offline parser |
|---|---|---|
| Spec exact (pass) | 70% | 10% |
| Field score | 95% | 71% |
| Questions per case | 2.4 | 0 |
| Repeated questions | 2 | – |
| Offline fallbacks / errors | 0 / 0 | – |
| Solved / check fails | 20 / 3 | – |
| Seconds per case | 20.6 | – |

| Case | Pass | Score | Q | Misses |
|---|---|---|---|---|
| leverless-macros | yes | 1.00 | 3 |  |
| hitbox-plain | no | 0.83 | 2 | socd: want last_win, got neutral |
| leverless-oled | yes | 1.00 | 2 |  |
| macropad-9 | yes | 1.00 | 4 |  |
| macropad-hall | yes | 1.00 | 4 |  |
| keyboard-60 | yes | 1.00 | 3 |  |
| stream-deck | yes | 1.00 | 4 |  |
| wireless-gamepad | yes | 1.00 | 3 |  |
| plant-monitor | no | 0.83 | 2 | soil_moisture: want 3, got 1 |
| plant-waterer | yes | 1.00 | 3 |  |
| weather-station | yes | 1.00 | 3 |  |
| motion-alarm | no | 0.88 | 1 | led: want 1, got 0 |
| door-beeper-vague | no | 0.71 | 2 | pir: want 1, got 0; extra parts: hall_key |
| parking-sensor | yes | 1.00 | 3 |  |
| desk-lamp | no | 0.86 | 1 | encoder: want 1, got 0 |
| pan-tilt-cam | yes | 1.00 | 2 |  |
| data-logger | yes | 1.00 | 2 |  |
| tilt-alarm | no | 0.86 | 1 | wireless: want ble, got wifi |
| gps-tracker-unsupported | yes | 1.00 | 1 |  |
| lcd-unsupported | yes | 1.00 | 2 |  |
