# AquaSentinel — Lurambi Estate Water Safety Node

A field-ready build guide for the ESP32 water-safety node that sits in a PVC
chamber at every Lurambi Estate distribution point, grades turbidity, TDS and pH
against WHO drinking-water limits, shows the result on a red / amber / green
traffic light, and isolates the supply when the water is unsafe.

---

## 1. Bill of materials

| # | Component | Qty | Notes |
|---|-----------|-----|-------|
| 1 | ESP32 DevKit V1 (WROOM-32, 38-pin) | 1 | Controller, Wi-Fi, ADC |
| 2 | Turbidity sensor TS-300B / SEN0189 | 1 | 0–3000 NTU analogue, 5 V |
| 3 | TDS sensor module (SEN0244 / KEYESTUDIO) | 1 | Conductivity probe + amp board |
| 4 | pH measurement system (E-201-C + PH-4502C) | 1 | BNC glass electrode + amp board |
| 5 | DS18B20 temperature probe | 1 | Temperature compensation |
| 6 | 12 V DC motorised ball valve (PVC, ½"–1") | 1–2 | Isolation valve |
| 7 | L298N dual H-bridge module | 1 | Valve driver |
| 8 | LEDs 5 mm — red, amber, green | 3 | Traffic light |
| 9 | Resistors 220 Ω (LEDs), 10 kΩ (bias), 4.7 kΩ (1-Wire) | 8 | |
| 10 | Half-size breadboard + jumper wires | 1 set | Prototyping |
| 11 | PVC pipe 25 mm, elbows, tees, reducer bushes | as needed | Manifold |
| 12 | PVC inspection tee 110 mm + caps | 1 | Probe chamber (wet well) |
| 13 | 12 V 2 A DC supply + LM2596 buck converter | 1 | 5 V rail for sensors |
| 14 | IP65 enclosure 200 × 120 × 75 mm | 1 | Electronics housing |
| 15 | Silicone sealant, PTFE tape, cable glands | as needed | Waterproofing |

---

## 2. Pin map

| ESP32 pin | Connect to | Direction | Note |
|-----------|-----------|-----------|------|
| GPIO 34 | Turbidity analogue out | Input | 3.3 V divider if board outputs 5 V |
| GPIO 35 | TDS module analogue out | Input | |
| GPIO 32 | pH board Po | Input | ADC1 only — ADC2 is blocked by Wi-Fi |
| GPIO 4 | DS18B20 data | Input | 4.7 kΩ pull-up to 3V3 |
| GPIO 25 | L298N IN1 (open) | Output | 2.5 s pulse |
| GPIO 26 | L298N IN2 (close) | Output | 2.5 s pulse |
| GPIO 27 | Green LED | Output | 220 Ω |
| GPIO 14 | Amber LED | Output | 220 Ω |
| GPIO 12 | Red LED | Output | 220 Ω — strap pin, keep low at boot |
| GPIO 2 | Onboard LED | Output | Heartbeat |
| 5V / VIN | Buck converter 5 V | Power | Sensors |
| GND | Common ground | Power | Star ground at buck output |

> **Never** power the 12 V actuator from the ESP32 rail. The L298N takes the
> 12 V motor supply separately and only the logic pins come from the ESP32.

---

## 3. Grading logic (WHO GDWQ, 4th ed.)

| Condition | Lamp | Valve |
|-----------|------|-------|
| Turbidity ≤ 5 NTU, TDS ≤ 500 ppm, pH 6.5 – 8.5 | 🟢 Green | Open |
| Any parameter in caution band (5–10 NTU, 500–1000 ppm, pH 6.0–9.0) | 🟡 Amber | Open |
| Any parameter past the unsafe limit | 🔴 Red | Auto-closes (auto mode) |

The node grades locally so the lamp reacts instantly; the estate server
re-evaluates on ingest and is the source of truth for the dashboard.

---

## 4. Sample chamber plumbing

```
mains in ─▶ 90° elbow ─▶ 12 V ball valve ─▶ 110×25 reducing tee ─▶ chamber ─▶ zone out
                                                   │
                                        probes mounted at 45°
```

1. Build the wet well from a 110 mm inspection tee with solvent-welded caps.
2. Drill three 12 mm ports for the probe glands; PTFE-tape each probe body.
3. Mount the probes on the downstream face at 45°, ≥ 40 mm from the wall, so
   sediment does not settle on the turbidity optics.
4. Fit the motorised valve **upstream** of the chamber so a red reading isolates
   the supply before the standpipe.
5. Use a top gland for the sensor cables and leave a 200 mm drip loop.
6. Pressure-test at 1.5× working head for 30 minutes; flush 5 minutes to clear
   PVC solvent residue.

---

## 5. Flashing & provisioning

1. Create the node in **Sensor nodes → Provision node**; copy the API key.
2. Open `aqua_sentinel_node.ino` in the Arduino IDE (board: *ESP32 Dev Module*).
3. Set `WIFI_SSID`, `WIFI_PASSWORD`, `SERVER_URL`, `DEVICE_CODE`, `API_KEY`.
4. Flash, open the serial monitor at 115200 baud.
5. Watch the first sample appear under **Live readings** within 30 seconds.

Test the ingest path from a laptop first:

```bash
curl -X POST https://YOUR-APP.vercel.app/api/readings \
  -H "X-API-Key: YOUR_DEVICE_KEY" \
  -H "Content-Type: application/json" \
  -d '{"turbidity_ntu": 14.2, "tds_ppm": 430, "ph": 7.1}'
```

A red-graded sample returns `"auto_shutoff": ["... isolation valve"]` — the
server has already closed the valve, and the node mirrors it on the next poll.

---

## 6. Calibration

- **Turbidity** — 0 NTU in distilled water, then a formazin standard. Adjust
  `TURB_VOLT_CLEAR` and `TURB_NTU_PER_VOLT`.
- **TDS** — 707 ppm reference solution at 25 °C. Adjust `TDS_K`.
- **pH** — two-point with pH 4.00 and 7.00 buffers, trim pot on the PH-4502C,
  then set `PH_SLOPE` and `PH_OFFSET`.

Recalibrate at least quarterly, and after any probe replacement.
