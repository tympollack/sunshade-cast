---
title: Open Cast Wire Protocol (v1)
description: Hardware-agnostic NDJSON and 32-byte compact binary telemetry specification for SunShade Cast maker props, controllers, and sensors.
category: protocols
version: "1"
---

# Open Cast Wire Protocol (`v1`)

The Open Cast Wire Protocol defines a single, chip-agnostic frame contract (`OpenCastFrame`) so any microcontroller, wearable, sculptural controller, or smartphone can stream real-time orientation, motion, analog channels, and discrete triggers into `cast.sunshade.icu`.

## Coordinate Frame Convention

- **Handedness:** Right-handed, **Y-up** (`+X` right, `+Y` up, `+Z` toward viewer).
- **Quaternions:** `[x, y, z, w]` scalar-last, normalized to unit length (`‖q‖ = 1`).
- **Angular Velocity (`w`):** `[wx, wy, wz]` in radians per second (`rad/s`).
- **Linear Acceleration (`a`):** `[ax, ay, az]` in standard gravities (`G`, where `1 G = 9.80665 m/s²`).
- **Unity / VRChat Conversion:** Convert to left-handed Y-up using `[-x, -y, z, w]` (implemented in `packages/cast-core/src/xr/vrPoseMapper.ts`).

## 1. Human-Readable NDJSON Format

Ideal for 15-minute prototyping over USB Serial (`115200` baud) or local WebSocket. Emit one UTF-8 JSON object per newline (`\n`).

### Fields

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `v` | `1` | Yes | Protocol version literal |
| `id` | `string` (1–64 chars) | Yes | Device or prop identifier (e.g. `staff-alpha`, `dev-0042`) |
| `t` | `number` (`>= 0`) | Yes | Monotonic millisecond timestamp from device boot |
| `q` | `[x, y, z, w]` | No | Unit quaternion (non-zero norm) |
| `w` | `[x, y, z]` | No | Angular velocity (`rad/s`) |
| `a` | `[x, y, z]` | No | Linear acceleration (`G`) |
| `analog` | `number[]` (max 8) | No | Normalized `0.0..1.0` channels (pressure, flex, pots, touch) |
| `triggers` | `string[]` (max 16) | No | Discrete events (`plant`, `tap_head`, `tap_base`, `btn_1`, `nfc_read`, etc.) |

### Example

```json
{"v":1,"id":"staff-01","t":12480,"q":[0,0.7071,0,0.7071],"w":[0.12,-1.45,0.03],"a":[0.01,0.04,-0.02],"analog":[0.62,0.18],"triggers":["tap_head"]}
```

## 2. Compact 32-Byte Little-Endian Binary Format

Designed for high-rate BLE GATT notify and LoRa links where JSON overhead is prohibitive. Total frame size is strictly **32 bytes**.

| Offset | Size | Type | Field | Encoding / Notes |
| --- | --- | --- | --- | --- |
| `0` | 1 | `uint8` | Magic | Always `0xCA` |
| `1` | 1 | `uint8` | Version | Always `1` |
| `2` | 2 | `uint16 LE` | `deviceShortId` | Parsed from `dev-XXXX` hex or FNV-1a 16-bit hash of `id` |
| `4` | 1 | `uint8` | `flags` | Bit 0 `hasQ`, 1 `hasW`, 2 `hasA`, 3 `hasAnalog0`, 4 `hasAnalog1`, 5 `hasTriggers` |
| `5` | 1 | `uint8` | `triggerMask` | Bits 0..7: `plant`, `tap_head`, `tap_base`, `btn_1`, `btn_2`, `nfc_read`, `recenter`, `custom` |
| `6` | 4 | `uint32 LE` | `t` | Monotonic timestamp (ms) |
| `10` | 8 | `4 × int16 LE` | `q` | Normalized quaternion scaled by `32767` |
| `18` | 6 | `3 × int16 LE` | `w` | Angular velocity (`rad/s`) scaled by `1000`, clamped to `±32.767` |
| `24` | 6 | `3 × int16 LE` | `a` | Linear acceleration (`G`) scaled by `1000`, clamped to `±32.767` |
| `30` | 2 | `2 × uint8` | `analog[0..1]` | Normalized `0..1` scaled by `255` |

## Transports

1. **WebSerial (USB):** `115200` baud, `8N1`, newline-delimited NDJSON frames at 20–100 Hz. Works directly in Chromium browsers on `/bench`.
2. **BLE GATT Notify:** Push raw 32-byte binary frames on a custom notify characteristic (zero JSON parsing overhead on nRF52 / ESP32).
3. **Local WebSocket:** Stream NDJSON frames over `ws://127.0.0.1:<port>` or browser `BroadcastChannel('sunshade-cast:open-cast-frames')` (used by `/bench/phone`).
