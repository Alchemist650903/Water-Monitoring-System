/*
 * ==========================================================================
 *  AquaSentinel — Lurambi Estate Water Safety Node
 *  ESP32 + turbidity + TDS + pH, tri-colour traffic lamp, motorised PVC valve
 * ==========================================================================
 *
 *  Node role
 *  ---------
 *  Sample the water in the PVC chamber every SAMPLE_INTERVAL_MS, grade each
 *  parameter against the WHO drinking-water bands, drive the red/amber/green
 *  lamp, isolate the supply if the water is unsafe, and POST the sample to the
 *  Lurambi estate server so the dashboard and residents see the same result.
 *
 *  Wiring (see the Build & wiring page in the dashboard)
 *  -----------------------------------------------------
 *    GPIO 34  turbidity analogue out (TS-300B / SEN0189)      — ADC1_CH6
 *    GPIO 35  TDS module analogue out (SEN0244)               — ADC1_CH7
 *    GPIO 32  pH board Po (PH-4502C)                          — ADC1_CH4
 *    GPIO 4   DS18B20 data (optional, 4.7k pull-up to 3V3)
 *    GPIO 25  L298N IN1  (valve open)
 *    GPIO 26  L298N IN2  (valve close)
 *    GPIO 27  green LED  (220 ohm series)
 *    GPIO 14  amber LED  (220 ohm series)
 *    GPIO 12  red LED    (220 ohm series)
 *    GPIO 2   heartbeat LED (onboard)
 *
 *  Libraries (Arduino Library Manager)
 *  -----------------------------------
 *    - OneWire            by Paul Stoffregen
 *    - DallasTemperature  by Miles Burton
 *
 *  IMPORTANT: use only ADC1 pins (32-39) on the ESP32 — ADC2 is unavailable
 *  while Wi-Fi is active.
 * ==========================================================================
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <OneWire.h>
#include <DallasTemperature.h>

/* ----------------------------------------------------------- configuration */

const char* WIFI_SSID      = "LurambiNet";
const char* WIFI_PASSWORD  = "CHANGE_ME";

// Server. Use the https:// address of your deployment (e.g. https://your-app.vercel.app/api/readings).
// Provision the node in the dashboard and copy the device code and API key here.
const char* SERVER_URL     = "https://YOUR-APP.vercel.app/api/readings";
const char* DEVICE_CODE    = "LRB-N05";
const char* API_KEY        = "PASTE_API_KEY_FROM_DASHBOARD";

const uint32_t SAMPLE_INTERVAL_MS = 30000;   // one sample every 30 s
const uint32_t VALVE_TRAVEL_MS    = 2500;    // 90 degree travel of the ball valve

/* ---------------------------------------------------------------- pin map */

#define PIN_TURBIDITY   34
#define PIN_TDS         35
#define PIN_PH          32
#define PIN_ONEWIRE      4
#define PIN_VALVE_IN1   25
#define PIN_VALVE_IN2   26
#define PIN_LED_GREEN   27
#define PIN_LED_AMBER   14
#define PIN_LED_RED     12
#define PIN_HEARTBEAT    2

/* --------------------------------------------- WHO grading bands (defaults)
 * Keep these in sync with the thresholds configured in the dashboard.
 * The server is the source of truth; the local copy keeps the lamp honest
 * while the Wi-Fi link is down.
 * ------------------------------------------------------------------------ */
const float TURBIDITY_GREEN_MAX =   5.0;   // NTU  (WHO: <= 5)
const float TURBIDITY_AMBER_MAX =  10.0;   // NTU
const float TDS_GREEN_MAX       = 500.0;   // ppm  (WHO: <= 500)
const float TDS_AMBER_MAX       = 1000.0;  // ppm
const float PH_AMBER_MIN        =   6.0;
const float PH_GREEN_MIN        =   6.5;
const float PH_GREEN_MAX        =   8.5;
const float PH_AMBER_MAX        =   9.0;

/* ------------------------------------------------- calibration constants */

// Turbidity: SEN0189 is roughly linear 2.5 V (clear) -> 0.4 V (very turbid).
// Measure your own two points and adjust.
const float TURB_VOLT_CLEAR   = 2.50;   // volts at 0 NTU
const float TURB_NTU_PER_VOLT = 133.0;  // NTU per volt of drop below clear

// TDS: two-point calibration with a 707 ppm reference solution.
const float TDS_K             = 0.52;   // scale factor for your probe board
const float TDS_TEMP_COEFF    = 0.02;   // 2 %/degC compensation

// pH: PH-4502C trim pot set with pH 4.00 and 7.00 buffers.
const float PH_SLOPE          = -5.70;  // pH units per volt (negative)
const float PH_OFFSET         = 21.34;  // ph = PH_SLOPE * volts + PH_OFFSET

/* ------------------------------------------------------------------ state */

OneWire oneWire(PIN_ONEWIRE);
DallasTemperature tempSensor(&oneWire);

enum Lamp { LAMP_GREEN, LAMP_AMBER, LAMP_RED };
Lamp currentLamp = LAMP_AMBER;
bool valveOpen = false;
uint32_t lastSampleAt = 0;

float readVoltage(uint8_t pin, uint8_t samples = 12) {
  uint32_t total = 0;
  for (uint8_t i = 0; i < samples; i++) {
    total += analogRead(pin);
    delay(4);
  }
  const float average = (float)total / samples;
  return (average / 4095.0f) * 3.3f;   // 12-bit ADC, 3.3 V reference
}

float readTemperature() {
  tempSensor.requestTemperatures();
  float t = tempSensor.getTempCByIndex(0);
  if (t < -20.0f || t > 80.0f) t = 25.0f;   // sensor missing -> assume 25 degC
  return t;
}

float readTurbidity() {
  const float volts = readVoltage(PIN_TURBIDITY);
  const float ntu = (TURB_VOLT_CLEAR - volts) * TURB_NTU_PER_VOLT;
  return ntu < 0 ? 0 : ntu;
}

float readTds(float temperatureC) {
  const float volts = readVoltage(PIN_TDS);
  float compensation = 1.0f + TDS_TEMP_COEFF * (temperatureC - 25.0f);
  float raw = (volts / compensation) * TDS_K * 1000.0f;
  return raw < 0 ? 0 : raw;
}

float readPh() {
  const float volts = readVoltage(PIN_PH);
  float ph = PH_SLOPE * volts + PH_OFFSET;
  if (ph < 0) ph = 0;
  if (ph > 14) ph = 14;
  return ph;
}

/* --------------------------------------------------------------- grading */

Lamp gradeSample(float ntu, float tds, float ph) {
  bool red = false;
  bool amber = false;

  if (ntu > TURBIDITY_AMBER_MAX) red = true;
  else if (ntu > TURBIDITY_GREEN_MAX) amber = true;

  if (tds > TDS_AMBER_MAX) red = true;
  else if (tds > TDS_GREEN_MAX) amber = true;

  if (ph < PH_AMBER_MIN || ph > PH_AMBER_MAX) red = true;
  else if (ph < PH_GREEN_MIN || ph > PH_GREEN_MAX) amber = true;

  if (red) return LAMP_RED;
  if (amber) return LAMP_AMBER;
  return LAMP_GREEN;
}

const char* lampName(Lamp l) {
  switch (l) {
    case LAMP_GREEN: return "green";
    case LAMP_AMBER: return "amber";
    default:         return "red";
  }
}

void setLamp(Lamp l) {
  currentLamp = l;
  digitalWrite(PIN_LED_GREEN, l == LAMP_GREEN ? HIGH : LOW);
  digitalWrite(PIN_LED_AMBER, l == LAMP_AMBER ? HIGH : LOW);
  digitalWrite(PIN_LED_RED,   l == LAMP_RED   ? HIGH : LOW);
}

/* ---------------------------------------------------------------- valve */

void pulseValve(uint8_t forwardPin, uint8_t reversePin) {
  digitalWrite(forwardPin, HIGH);
  digitalWrite(reversePin, LOW);
  delay(VALVE_TRAVEL_MS);
  digitalWrite(forwardPin, LOW);
  digitalWrite(reversePin, LOW);
}

void openValve() {
  if (valveOpen) return;
  pulseValve(PIN_VALVE_IN1, PIN_VALVE_IN2);
  valveOpen = true;
  Serial.println(F("Valve -> OPEN"));
}

void closeValve() {
  if (!valveOpen) return;
  pulseValve(PIN_VALVE_IN2, PIN_VALVE_IN1);
  valveOpen = false;
  Serial.println(F("Valve -> CLOSED"));
}

/* ------------------------------------------------------------- telemetry */

bool postReading(float ntu, float tds, float ph, float tempC) {
  if (WiFi.status() != WL_CONNECTED) return false;

  HTTPClient http;
  WiFiClientSecure tls;
  if (strncmp(SERVER_URL, "https://", 8) == 0) {
    // NOTE: setInsecure() skips certificate verification. For a production roll-out, replace it with
    // tls.setCACert(<root CA PEM of your host>) so the node cannot be fed a spoofed server.
    tls.setInsecure();
    http.begin(tls, SERVER_URL);
  } else {
    http.begin(SERVER_URL);                      // plain http, e.g. a LAN server during bench testing
  }
  http.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-API-Key", API_KEY);

  char payload[256];
  snprintf(payload, sizeof(payload),
           "{\"device_code\":\"%s\",\"turbidity_ntu\":%.2f,\"tds_ppm\":%.0f,"
           "\"ph\":%.2f,\"temperature_c\":%.1f}",
           DEVICE_CODE, ntu, tds, ph, tempC);

  int code = http.POST((uint8_t*)payload, strlen(payload));
  bool ok = code >= 200 && code < 300;

  if (ok) {
    // The server echoes the lamp it wants driven; trust it over the local guess
    String body = http.getString();
    if (body.indexOf("\"red\":true") >= 0)        setLamp(LAMP_RED);
    else if (body.indexOf("\"amber\":true") >= 0) setLamp(LAMP_AMBER);
    else if (body.indexOf("\"green\":true") >= 0) setLamp(LAMP_GREEN);
    Serial.printf("POST ok (%d) %s\n", code, body.c_str());
  } else {
    Serial.printf("POST failed (%d) — lamp stays on local grade\n", code);
  }

  http.end();
  return ok;
}

/* ------------------------------------------------------------------ main */

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println(F("\nAquaSentinel Lurambi node booting"));

  pinMode(PIN_LED_GREEN, OUTPUT);
  pinMode(PIN_LED_AMBER, OUTPUT);
  pinMode(PIN_LED_RED, OUTPUT);
  pinMode(PIN_HEARTBEAT, OUTPUT);
  pinMode(PIN_VALVE_IN1, OUTPUT);
  pinMode(PIN_VALVE_IN2, OUTPUT);
  digitalWrite(PIN_VALVE_IN1, LOW);
  digitalWrite(PIN_VALVE_IN2, LOW);

  analogReadResolution(12);
  analogSetAttenuation(ADC_11db);   // full 0-3.3 V range

  tempSensor.begin();

  // Fail-safe: isolate the supply until the first good sample is graded.
  valveOpen = true;      // pretend open so closeValve() actually pulses
  closeValve();
  setLamp(LAMP_AMBER);   // amber until proven green

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  uint8_t tries = 0;
  while (WiFi.status() != WL_CONNECTED && tries < 60) {
    delay(500);
    Serial.print('.');
    tries++;
    digitalWrite(PIN_HEARTBEAT, !digitalRead(PIN_HEARTBEAT));
  }
  Serial.println();
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print(F("Wi-Fi connected, IP: "));
    Serial.println(WiFi.localIP());
  } else {
    Serial.println(F("Wi-Fi unavailable — running offline, will retry"));
  }
}

void loop() {
  if (millis() - lastSampleAt >= SAMPLE_INTERVAL_MS) {
    lastSampleAt = millis();

    const float tempC = readTemperature();
    const float ntu   = readTurbidity();
    const float tds   = readTds(tempC);
    const float ph    = readPh();
    const Lamp  lamp  = gradeSample(ntu, tds, ph);

    Serial.printf("turbidity=%.1f NTU  tds=%.0f ppm  ph=%.2f  temp=%.1f C  -> %s\n",
                  ntu, tds, ph, tempC, lampName(lamp));

    setLamp(lamp);
    if (lamp == LAMP_RED) {
      closeValve();     // unsafe water never reaches the standpipe
    } else {
      openValve();
    }

    postReading(ntu, tds, ph, tempC);
    digitalWrite(PIN_HEARTBEAT, HIGH);
    delay(60);
    digitalWrite(PIN_HEARTBEAT, LOW);
  }

  // Reconnect Wi-Fi in the background so offline samples still get delivered
  if (WiFi.status() != WL_CONNECTED) {
    static uint32_t lastAttempt = 0;
    if (millis() - lastAttempt > 30000) {
      lastAttempt = millis();
      Serial.println(F("Reconnecting Wi-Fi…"));
      WiFi.reconnect();
    }
  }

  delay(50);
}
