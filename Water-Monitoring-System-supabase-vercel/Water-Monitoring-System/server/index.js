'use strict';
// Local development entry point: `npm start` (needs DATABASE_URL — see README).
const app = require('./app');

const PORT = Number(process.env.PORT) || 4173;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`AquaSentinel Lurambi listening on http://0.0.0.0:${PORT}`);
});
