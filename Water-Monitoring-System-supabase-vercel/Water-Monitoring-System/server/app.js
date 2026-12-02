'use strict';
/**
 * The Express app, without listen() — so it can run both locally (server/index.js)
 * and as a single Vercel serverless function (api/index.js).
 */
const path = require('path');
const express = require('express');
const { db } = require('./db');
const api = require('./api');

const app = express();
const isProd = process.env.NODE_ENV === 'production' || !!process.env.VERCEL;

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '256kb' }));

// baseline hardening headers (the UI loads no external assets)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

app.use('/api', api);
app.use('/api', (req, res) => res.status(404).json({ error: `No API route for ${req.method} ${req.originalUrl}` }));

app.get('/healthz', async (_req, res) => {
  try {
    await db.prepare('SELECT 1 AS ok').get();
    res.json({ ok: true, db: 'up', uptime: process.uptime() });
  } catch (e) {
    res.status(503).json({ ok: false, db: 'down' });
  }
});

// Static hosting for local dev. On Vercel, public/ is served by the CDN before this ever runs.
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
app.use(express.static(PUBLIC_DIR, { extensions: ['html'], maxAge: 0 }));
app.use('/hardware', express.static(path.join(__dirname, '..', 'hardware')));
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.use((err, req, res, _next) => {
  if (res.headersSent) return;
  // Postgres errors that mean "the client sent something bad", not "the server broke"
  if (err && err.code === '22P02') return res.status(400).json({ error: 'Invalid identifier or value in request' });
  if (err && err.code === '23503') return res.status(409).json({ error: 'That record is still referenced by, or refers to, another record' });
  if (err && err.code === '23514') return res.status(400).json({ error: 'A value is outside the allowed options' });
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON' });
  console.error('[error]', err);
  res.status(500).json({ error: isProd ? 'Unexpected server error' : (err.message || 'Unexpected server error') });
});

module.exports = app;
