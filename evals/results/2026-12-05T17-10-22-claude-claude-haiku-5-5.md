# Pinwright agent eval — claude/claude-haiku-5-5

Simulated user: claude-haiku-5-5. Cases: 20. 2026-12-05T17:10:22.233Z

| Metric | Agent | Offline parser |
|---|---|---|
| Spec exact (pass) | 65% | 10% |
| Field score | 95% | 71% |
| Questions per case | 4.0 | 0 |
| Repeated questions | 2 | – |
| Offline fallbacks / errors | 0 / 0 | – |
| Solved / check fails | 20 / 3 | – |
| Seconds per case | 34.8 | – |

| Case | Pass | Score | Q | Misses |
|---|---|---|---|---|
| leverless-macros | yes | 1.00 | 6 |  |
| hitbox-plain | no | 0.83 | 3 | socd: want last_win, got neutral |
| leverless-oled | no | 0.86 | 4 | button: want 14, got 12 |
| macropad-9 | no | 0.86 | 3 | encoder: want 1, got 0 |
| macropad-hall | yes | 1.00 | 5 |  |
| keyboard-60 | yes | 1.00 | 3 |  |
| stream-deck | yes | 1.00 | 5 |  |
| wireless-gamepad | yes | 1.00 | 5 |  |
| plant-monitor | no | 0.83 | 2 | soil_moisture: want 3, got 1 |
| plant-waterer | yes | 1.00 | 5 |  |
| weather-station | yes | 1.00 | 4 |  |
| motion-alarm | yes | 1.00 | 2 |  |
| door-beeper-vague | no | 0.86 | 4 | extra parts: led |
| parking-sensor | yes | 1.00 | 7 |  |
| desk-lamp | no | 0.86 | 5 | encoder: want 1, got 0 |
| pan-tilt-cam | no | 0.86 | 1 | extra parts: button |
| data-logger | yes | 1.00 | 4 |  |
| tilt-alarm | yes | 1.00 | 4 |  |
| gps-tracker-unsupported | yes | 1.00 | 3 |  |
| lcd-unsupported | yes | 1.00 | 6 |  |
