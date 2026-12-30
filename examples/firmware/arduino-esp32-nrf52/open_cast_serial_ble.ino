/*
 * Open Cast Wire Protocol v1 — 15-Minute Arduino / ESP32 / nRF52 Starter
 *
 * Streams validated OpenCastFrame v1 NDJSON over USB Serial (115200 baud) at 50 Hz.
 * Replace the sensor placeholder hooks below with your preferred I2C IMU library:
 *   - BNO085  (SparkFun BNO08x / Adafruit BNO08x)
 *   - ICM-42688 / LSM6DS3 / MPU-6050
 *
 * Coordinate convention: Right-handed Y-up, unit quaternion [x, y, z, w],
 * angular velocity in rad/s, linear acceleration in G (1 G = 9.80665 m/s^2).
 */

#include <Arduino.h>

static const char* DEVICE_ID = "dev-0001";
static const unsigned long FRAME_INTERVAL_MS = 20; // 50 Hz
static const int ANALOG_PIN_0 = A0;
static const int BUTTON_PIN_1 = 2;

// Optional BLE notify hook (enable for ESP32 / nRF52 wireless transport):
// #define OPEN_CAST_ENABLE_BLE
// void sendBleNotify(const char* line) { ... }

struct ImuSample {
  float qx, qy, qz, qw;
  float wx, wy, wz;
  float ax, ay, az;
};

static unsigned long lastFrameMs = 0;

void initImu() {
  // Wire.begin();
  // TODO: Initialize BNO085 / ICM-42688 / LSM6DS3 / MPU-6050 here.
}

ImuSample readImu() {
  // Default neutral upright identity sample until an IMU library is wired.
  ImuSample sample = {0.0f, 0.0f, 0.0f, 1.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f};
  // TODO: Populate quaternion (unit length), gyro (rad/s), and linear accel (G).
  return sample;
}

float readNormalizedAnalog(int pin) {
  int raw = analogRead(pin);
  float norm = raw / 1023.0f; // Change to 4095.0f for 12-bit ESP32 ADC.
  if (norm < 0.0f) return 0.0f;
  if (norm > 1.0f) return 1.0f;
  return norm;
}

void setup() {
  Serial.begin(115200);
  pinMode(BUTTON_PIN_1, INPUT_PULLUP);
  initImu();
}

void loop() {
  unsigned long nowMs = millis();
  if (nowMs - lastFrameMs < FRAME_INTERVAL_MS) return;
  lastFrameMs = nowMs;

  ImuSample imu = readImu();
  float a0 = readNormalizedAnalog(ANALOG_PIN_0);
  bool btn1Pressed = digitalRead(BUTTON_PIN_1) == LOW;

  char line[256];
  if (btn1Pressed) {
    snprintf(
      line,
      sizeof(line),
      "{\"v\":1,\"id\":\"%s\",\"t\":%lu,\"q\":[%.4f,%.4f,%.4f,%.4f],\"w\":[%.3f,%.3f,%.3f],\"a\":[%.3f,%.3f,%.3f],\"analog\":[%.3f],\"triggers\":[\"btn_1\"]}",
      DEVICE_ID,
      nowMs,
      imu.qx, imu.qy, imu.qz, imu.qw,
      imu.wx, imu.wy, imu.wz,
      imu.ax, imu.ay, imu.az,
      a0
    );
  } else {
    snprintf(
      line,
      sizeof(line),
      "{\"v\":1,\"id\":\"%s\",\"t\":%lu,\"q\":[%.4f,%.4f,%.4f,%.4f],\"w\":[%.3f,%.3f,%.3f],\"a\":[%.3f,%.3f,%.3f],\"analog\":[%.3f]}",
      DEVICE_ID,
      nowMs,
      imu.qx, imu.qy, imu.qz, imu.qw,
      imu.wx, imu.wy, imu.wz,
      imu.ax, imu.ay, imu.az,
      a0
    );
  }

  Serial.println(line);
#ifdef OPEN_CAST_ENABLE_BLE
  sendBleNotify(line);
#endif
}
