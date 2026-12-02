'use strict';
// Vercel only serves files inside public/. The firmware + build guide live in hardware/ (the canonical
// location), so copy them into public/hardware/ at build time for the in-app download buttons.
const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, '..', 'hardware');
const dest = path.join(__dirname, '..', 'public', 'hardware');
fs.mkdirSync(dest, { recursive: true });
for (const f of fs.readdirSync(src)) fs.copyFileSync(path.join(src, f), path.join(dest, f));
console.log(`[build] copied ${fs.readdirSync(src).length} hardware file(s) to public/hardware/`);
