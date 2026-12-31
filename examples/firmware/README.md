# Open Cast 15-Minute Firmware Starters

Test any physical prop, wearable, or sensor rig with `cast.sunshade.icu` in under 15 minutes using the **Open Cast Wire Protocol (`v1`)** (`docs/OPEN_CAST_PROTOCOL.md`).

## Option 1: Zero Hardware (Smartphone IMU Bridge — 30 seconds)

1. Open `/bench/phone` on your phone or laptop browser.
2. On iOS, tap **Enable Motion Sensors** to grant `DeviceOrientationEvent` / `DeviceMotionEvent` access.
3. Enter a device ID and arena slug (e.g. `main-arena`).
4. Open `/bench` or `/stage/main-arena` in another tab (same origin via `BroadcastChannel`) or point the optional WebSocket URL to your local Cast relay.

## Option 2: Arduino / ESP32 / nRF52

- Sketch: [`arduino-esp32-nrf52/open_cast_serial_ble.ino`](arduino-esp32-nrf52/open_cast_serial_ble.ino)
- Flash over USB, open `/bench` in Chromium, and connect via **WebSerial (115200 baud)**.
- Wire your I2C IMU inside `readImu()` (BNO085, ICM-42688, LSM6DS3, or MPU-6050).

## Option 3: MicroPython (Raspberry Pi Pico W / ESP32)

- Script: [`micropython-pico/main.py`](micropython-pico/main.py)
- Copy to the board as `main.py` to stream 50 Hz NDJSON over USB Serial.
- Pass a `ws_sender` callback to `emit_line()` to stream over local Wi-Fi WebSocket.

## Coordinate Convention

All starters emit **right-handed Y-up** unit quaternions `[x, y, z, w]`, angular velocity in `rad/s`, and linear acceleration in `G` (`1 G = 9.80665 m/s²`).
