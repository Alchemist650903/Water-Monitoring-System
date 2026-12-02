/* ============================================================
   Page: Build & wiring — BOM, schematic, firmware, field guide
   ============================================================ */
'use strict';
(function () {
  const A = window.Aqua;
  const { h, icon } = A;

  const BOM = [
    ['ESP32 DevKit V1 (WROOM-32, 38-pin)', '1', 'Controller — Wi-Fi, ADC, valve drive logic'],
    ['Turbidity sensor (TS-300B / SEN0189 analogue)', '1', 'Nephelometric probe, 0–3000 NTU, 5 V'],
    ['TDS sensor module (KEYESTUDIO / SEN0244)', '1', 'Conductivity probe + amplifier board, 3.3–5 V'],
    ['pH measurement system (E-201-C probe + PH-4502C board)', '1', 'Glass electrode + BNC amplifier, 2-point calibrated'],
    ['DS18B20 temperature probe (optional)', '1', 'Temperature compensation for TDS and pH'],
    ['12 V DC motorised ball valve, PVC, ½"–1"', '1–2', 'Isolation valve inside the chamber'],
    ['L298N dual H-bridge driver module', '1', 'Drives the valve actuator forward/reverse'],
    ['LEDs — 5 mm red / amber / green', '3', 'Traffic light on the enclosure face'],
    ['Resistors 220 Ω (LEDs) and 10 kΩ (pH/TDS bias)', '6–8', 'Current limiting and signal conditioning'],
    ['Half-size breadboard + jumper wires', '1 set', 'Prototyping before soldering to perfboard'],
    ['PVC pipe 25 mm, elbows, tees, reducer bushes', 'as needed', 'Sample chamber manifold'],
    ['PVC sample chamber 110 mm inspection tee + caps', '1', 'Wet well housing the three probes'],
    ['12 V 2 A DC power supply + 5 V buck (LM2596)', '1', 'Powers ESP32, sensors and actuator'],
    ['IP65 enclosure 200 × 120 × 75 mm with gland', '1', 'Weatherproof electronics housing'],
    ['Silicone sealant, PTFE tape, cable glands', 'as needed', 'Watertight penetrations']
  ];

  const PINMAP = [
    ['GPIO 34 (ADC1_CH6)', 'Turbidity sensor analogue out', 'Input', '3.3 V divider recommended'],
    ['GPIO 35 (ADC1_CH7)', 'TDS module analogue out', 'Input', ''],
    ['GPIO 32 (ADC1_CH4)', 'pH board Po (analogue out)', 'Input', 'Must be ADC1 — ADC2 is Wi-Fi blocked'],
    ['GPIO 4', 'DS18B20 data (1-Wire)', 'Input', '4.7 kΩ pull-up to 3V3'],
    ['GPIO 25', 'L298N IN1 — valve open', 'Output', 'Pulse 2.5 s for 90° travel'],
    ['GPIO 26', 'L298N IN2 — valve close', 'Output', 'Pulse 2.5 s for 90° travel'],
    ['GPIO 27', 'Green LED (safe)', 'Output', '220 Ω series resistor'],
    ['GPIO 14', 'Amber LED (caution)', 'Output', '220 Ω series resistor'],
    ['GPIO 12', 'Red LED (unsafe)', 'Output', '220 Ω series resistor — strap pin, keep low at boot'],
    ['GPIO 2', 'Onboard status LED / heartbeat', 'Output', 'Blinks once per successful POST'],
    ['VIN / 5 V', 'Buck converter 5 V rail', 'Power', 'Feeds sensors; ESP32 on 3V3 rail'],
    ['GND', 'Common ground', 'Power', 'Single star ground at the buck output']
  ];

  async function render() {
    const wrap = h('div', { class: 'stack' });
    const devices = await A.api('/devices').catch(() => ({ devices: [] }));

    wrap.appendChild(A.pageHeader({
      title: 'Build, wiring & firmware',
      subtitle: 'Everything needed to assemble a Lurambi node: bill of materials, pin map, sample chamber plumbing, traffic-light logic and the ESP32 sketch.',
      actions: [
        h('a', { class: 'btn btn-ghost', href: '/hardware/aqua_sentinel_node.ino', download: 'aqua_sentinel_node.ino' }, icon('download'), 'Download .ino'),
        h('a', { class: 'btn btn-ghost', href: '/hardware/BUILD_GUIDE.md', download: 'BUILD_GUIDE.md' }, icon('download'), 'Build guide')
      ]
    }));

    wrap.appendChild(h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('div', null, h('h2', null, 'System at a glance'),
        h('p', { class: 'small muted' }, 'Field node → estate server → dashboard')))
      , h('div', { class: 'card-body' }, pipeline())
    ));

    wrap.appendChild(h('div', { class: 'row row-wrap', style: { alignItems: 'flex-start', gap: '16px' } },
      h('div', { class: 'card grow', style: { flex: '2 1 520px', minWidth: '320px' } },
        h('div', { class: 'card-head' }, h('div', null, h('h2', null, 'Traffic-light decision logic'))),
        h('div', { class: 'card-body' }, logicDiagram())
      ),
      h('div', { class: 'card', style: { flex: '1 1 300px', minWidth: '290px' } },
        h('div', { class: 'card-head' }, h('div', null, h('h2', null, 'Fleet credentials'))),
        h('div', { class: 'card-body' },
          h('p', { class: 'small muted', style: { marginBottom: '10px' } }, 'Each node authenticates with its API key in the X-API-Key header.'),
          A.App.user.role === 'resident'
            ? h('p', { class: 'small faint' }, 'Ask an administrator for node credentials.')
            : (devices.devices || []).slice(0, 5).map((d) => h('div', { class: 'spread', style: { padding: '6px 0', borderBottom: '1px solid var(--line-2)' } },
              h('div', null, h('div', { class: 'small', style: { fontWeight: '550' } }, d.code), h('div', { class: 'tiny faint' }, d.name)),
              h('span', { class: 'pill grey mono' }, d.api_key ? d.api_key.slice(0, 6) + '••••••' : 'hidden')
            )),
          h('a', { class: 'btn btn-ghost btn-sm btn-block', style: { marginTop: '10px' }, href: '#/devices' }, 'Manage nodes', icon('chevron'))
        )
      )
    ));

    wrap.appendChild(h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('div', null, h('h2', null, 'Bill of materials'))),
      h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
        h('thead', null, h('tr', null, h('th', null, 'Component'), h('th', null, 'Qty'), h('th', null, 'Role'))),
        h('tbody', null, BOM.map(([name, qty, role]) => h('tr', { class: 'bom-row' },
          h('td', null, name), h('td', null, h('span', { class: 'pill grey nowrap' }, qty)), h('td', null, h('span', { class: 'small muted' }, role))
        )))
      ))
    ));

    wrap.appendChild(h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('div', null, h('h2', null, 'ESP32 pin map'))),
      h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
        h('thead', null, h('tr', null, h('th', null, 'Pin'), h('th', null, 'Connected to'), h('th', null, 'Direction'), h('th', null, 'Notes'))),
        h('tbody', null, PINMAP.map(([pin, conn, dir, note]) => h('tr', null,
          h('td', null, h('span', { class: 'mono' }, pin)),
          h('td', null, h('span', { class: 'small' }, conn)),
          h('td', null, h('span', { class: `pill ${dir === 'Input' ? 'blue' : dir === 'Output' ? 'brand' : 'grey'}` }, dir)),
          h('td', null, h('span', { class: 'small muted' }, note))
        )))
      ))
    ));

    wrap.appendChild(h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('div', null, h('h2', null, 'Sample chamber plumbing (PVC)'))),
      h('div', { class: 'card-body' }, plumbing())
    ));

    wrap.appendChild(h('div', { class: 'card' },
      h('div', { class: 'card-head' },
        h('div', null, h('h2', null, 'Firmware — aqua_sentinel_node.ino'),
          h('p', { class: 'small muted' }, 'Reads the three probes, drives the lamp + valve, POSTs JSON to the estate server.')),
        h('a', { class: 'btn btn-ghost btn-sm', href: '/hardware/aqua_sentinel_node.ino', download: 'aqua_sentinel_node.ino' }, icon('download'), 'Download')
      ),
      h('div', { class: 'card-body' }, firmwareSnippet())
    ));

    wrap.appendChild(h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('div', null, h('h2', null, 'Field assembly steps'))),
      h('div', { class: 'card-body docs' }, assembly())
    ));

    return wrap;
  }

  function pipeline() {
    const step = (iconName, title, sub, tone) => h('div', { style: {
      flex: '1 1 160px', border: '1px solid var(--line-2)', borderRadius: '11px', padding: '12px 13px', background: '#fbfdfe'
    } },
      h('div', { style: { color: `var(--${tone})`, marginBottom: '6px' } }, icon(iconName)),
      h('div', { style: { fontWeight: '600', fontSize: '.86rem' } }, title),
      h('div', { class: 'tiny faint' }, sub));

    const arrow = () => h('div', { class: 'faint', style: { alignSelf: 'center' } }, icon('chevron'));
    return h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'stretch' } },
      step('droplet', 'PVC sample chamber', 'Turbidity · TDS · pH probes in the wet well', 'brand'),
      arrow(),
      step('cpu', 'ESP32 node', 'Samples every 30 s, grades locally, drives LEDs', 'blue'),
      arrow(),
      step('wifi', 'Estate server', 'HTTP POST /api/readings with X-API-Key', 'brand'),
      arrow(),
      step('valve', 'Valve actuation', 'Red reading → L298N closes the PVC ball valve', 'red'),
      arrow(),
      step('grid', 'Dashboard', 'Committee + residents see the same light', 'green')
    );
  }

  function logicDiagram() {
    const chip = (label, cls) => h('span', { class: `pill ${cls}` }, label);
    return h('div', { class: 'docs' },
      h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Condition (all three params)'), h('th', null, 'Lamp'), h('th', null, 'Valve'))),
        h('tbody', null,
          h('tr', null,
            h('td', null, 'Turbidity ≤ 5 NTU · TDS ≤ 500 ppm · pH 6.5 – 8.5'),
            h('td', null, chip('Green — safe', 'green')),
            h('td', null, 'Stays open; residents drink freely')),
          h('tr', null,
            h('td', null, 'Any parameter in the caution band (e.g. 5–10 NTU, 500–1000 ppm, pH 6.0–9.0)'),
            h('td', null, chip('Amber — caution', 'amber')),
            h('td', null, 'Stays open; SMS/boil notice raised')),
          h('tr', null,
            h('td', null, 'Any parameter past the unsafe limit (> 10 NTU, > 1000 ppm, pH outside 6.0–9.0)'),
            h('td', null, chip('Red — unsafe', 'red')),
            h('td', null, 'Auto-closes if mode = auto and shutoff armed'))
        )
      ),
      h('p', { class: 'small muted' }, 'The node evaluates locally so the lamp reacts even when Wi-Fi drops; the server re-evaluates on ingest and is the source of truth for the dashboard.')
    );
  }

  function plumbing() {
    const node = (title, sub) => h('div', { style: {
      border: '1px solid var(--line-2)', background: '#f7fafc', borderRadius: '9px', padding: '8px 10px', textAlign: 'center', flex: '1 1 0', minWidth: '86px'
    } }, h('div', { class: 'tiny', style: { fontWeight: '620' } }, title), h('div', { class: 'tiny faint' }, sub));

    return frag(
      h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '14px' } },
        node('Mains in', '25 mm PVC'),
        h('span', { class: 'faint' }, '→'),
        node('Elbow', '90°'),
        h('span', { class: 'faint' }, '→'),
        node('Valve', '12 V ball'),
        h('span', { class: 'faint' }, '→'),
        node('Reducing tee', '110 × 25 mm'),
        h('span', { class: 'faint' }, '→'),
        node('Chamber', 'probes'),
        h('span', { class: 'faint' }, '→'),
        node('Outlet', 'to zone')
      ),
      h('div', { class: 'docs' },
        h('ul', null,
          h('li', null, 'Build the wet well from a 110 mm inspection tee: solvent-weld the caps, drill three 12 mm ports for the probe glands, then PTFE-tape each probe body.'),
          h('li', null, 'Mount the probes at 45° on the downstream face of the chamber so sediment does not settle on the optics; keep at least 40 mm between the turbidity lens and the wall.'),
          h('li', null, 'Fit the motorised valve upstream of the chamber so a red reading isolates the supply before it reaches the standpipe.'),
          h('li', null, 'Bring the sensor cables out through the top gland into the IP65 enclosure — leave a 200 mm drip loop.'),
          h('li', null, 'Pressure-test at 1.5× working head for 30 minutes before commissioning, then flush for 5 minutes to clear PVC solvent residue.')
        )
      )
    );
  }

  function firmwareSnippet() {
    const code = `// ---- AquaSentinel Lurambi node — ESP32 ----
#include <WiFi.h>
#include <HTTPClient.h>

const char* WIFI_SSID  = "LurambiNet";
const char* WIFI_PASS  = "••••••••";
const char* SERVER     = "https://YOUR-APP.vercel.app/api/readings";
const char* DEVICE_CODE= "LRB-N05";
const char* API_KEY    = "PASTE_KEY_FROM_DASHBOARD";

#define PIN_TURBIDITY 34
#define PIN_TDS       35
#define PIN_PH        32
#define PIN_VALVE_IN1 25
#define PIN_VALVE_IN2 26
#define PIN_LED_GREEN 27
#define PIN_LED_AMBER 14
#define PIN_LED_RED   12

// WHO bands, mirrored from the dashboard
const float TURB_GREEN = 5.0, TURB_AMBER = 10.0;
const float TDS_GREEN  = 500.0, TDS_AMBER = 1000.0;
const float PH_MIN_G = 6.5, PH_MAX_G = 8.5, PH_MIN_A = 6.0, PH_MAX_A = 9.0;

void setup() {
  Serial.begin(115200);
  pinMode(PIN_LED_GREEN, OUTPUT); pinMode(PIN_LED_AMBER, OUTPUT); pinMode(PIN_LED_RED, OUTPUT);
  pinMode(PIN_VALVE_IN1, OUTPUT); pinMode(PIN_VALVE_IN2, OUTPUT);
  closeValve();                       // fail-safe: isolate until first good sample
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) { delay(400); Serial.print("."); }
}

void loop() {
  float ntu = readTurbidity();
  float tds = readTDS();
  float ph  = readPH();
  String light = grade(ntu, tds, ph);

  setLamp(light);
  if (light == "red") closeValve(); else openValve();
  postReading(ntu, tds, ph);

  delay(30000);                        // one sample every 30 s
}`;
    return h('pre', { class: 'code-block', style: { whiteSpace: 'pre', margin: 0 } }, code);
  }

  function assembly() {
    return frag(
      h('ol', null,
        h('li', null, h('b', null, 'Bench the electronics first.'), ' Wire the ESP32, three probe boards, L298N and LEDs on the breadboard. Power from USB and confirm raw ADC values in the serial monitor.'),
        h('li', null, h('b', null, 'Calibrate.'), ' Turbidity: 0 NTU in distilled water and a known standard. TDS: 707 ppm reference solution, set the K constant. pH: two-point with pH 4.00 and 7.00 buffers (use the trim pot on the PH-4502C).'),
        h('li', null, h('b', null, 'Solder to perfboard.'), ' Move the proven circuit to perfboard, add the 10 kΩ bias resistors and label every lead.'),
        h('li', null, h('b', null, 'Plumb the chamber.'), ' Assemble the PVC manifold, fit the probes and pressure-test before the electronics go anywhere near it.'),
        h('li', null, h('b', null, 'Seal the enclosure.'), ' Mount the perfboard on stand-offs, fit the LEDs into the front panel with 220 Ω resistors, glands on every cable entry.'),
        h('li', null, h('b', null, 'Power.'), ' 12 V 2 A supply → LM2596 buck at 5 V for the sensors → ESP32 3V3 rail. Common ground at the buck output.'),
        h('li', null, h('b', null, 'Provision.'), ' Create the node in the dashboard, copy the API key into the sketch, flash, then watch the first sample appear in Live readings.'),
        h('li', null, h('b', null, 'Commission.'), ' Verify all three lamp states by dipping the probes in reference solutions, then record the installation in the node notes.')
      ),
      h('p', { class: 'small muted', style: { marginTop: '10px' } },
        'Safety: the 12 V actuator circuit is isolated from the mains supply. Use an RCD-protected outlet, and never service the chamber while the valve is open.')
    );
  }

  A.App.pages.hardware = { title: 'Build & wiring', crumb: 'Hardware', render };
})();
