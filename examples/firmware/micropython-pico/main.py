"""Open Cast Wire Protocol v1 — Minimal MicroPython Starter (Raspberry Pi Pico W / ESP32).

Streams OpenCastFrame v1 NDJSON at 50 Hz over USB Serial (sys.stdout).
Optional WebSocket client hook is included for Pico W / ESP32 Wi-Fi streaming.
"""

import json
import sys
import time

try:
    from machine import ADC, Pin
except ImportError:  # Allows syntax checks outside MicroPython
    ADC = None
    Pin = None

DEVICE_ID = "dev-0002"
FRAME_INTERVAL_MS = 20  # 50 Hz


def read_imu():
    """Replace with your I2C IMU driver (BNO085, ICM-42688, LSM6DS3, MPU-6050)."""
    return {
        "q": [0.0, 0.0, 0.0, 1.0],
        "w": [0.0, 0.0, 0.0],
        "a": [0.0, 0.0, 0.0],
    }


def build_frame(t_ms, imu, analog_values, triggers):
    frame = {
        "v": 1,
        "id": DEVICE_ID,
        "t": int(t_ms),
        "q": imu["q"],
        "w": imu["w"],
        "a": imu["a"],
        "analog": analog_values,
    }
    if triggers:
        frame["triggers"] = triggers
    return json.dumps(frame)


def emit_line(line, ws_sender=None):
    sys.stdout.write(line + "\n")
    if ws_sender is not None:
        ws_sender(line)


def main():
    adc = ADC(26) if ADC is not None else None
    btn = Pin(15, Pin.IN, Pin.PULL_UP) if Pin is not None else None
    start_ms = time.ticks_ms() if hasattr(time, "ticks_ms") else int(time.monotonic() * 1000)

    while True:
        now_ms = time.ticks_ms() if hasattr(time, "ticks_ms") else int(time.monotonic() * 1000)
        elapsed_ms = time.ticks_diff(now_ms, start_ms) if hasattr(time, "ticks_diff") else max(0, now_ms - start_ms)
        imu = read_imu()
        analog_0 = min(1.0, max(0.0, adc.read_u16() / 65535.0)) if adc is not None else 0.0
        triggers = ["btn_1"] if (btn is not None and btn.value() == 0) else []
        emit_line(build_frame(elapsed_ms, imu, [round(analog_0, 3)], triggers))
        if hasattr(time, "sleep_ms"):
            time.sleep_ms(FRAME_INTERVAL_MS)
        else:
            time.sleep(FRAME_INTERVAL_MS / 1000.0)


if __name__ == "__main__":
    main()
