'use strict';

// Dashboard server for the multi-language benchmark API.
//
// It serves a static single-page dashboard and acts as a same-origin reverse
// proxy in front of the four language backends. Doing the proxy here means the
// browser never has to deal with CORS or hold the service API key: the key is
// injected server-side and the per-language session cookie is relayed verbatim
// (all four backends sign the JWT with the same JWT_SECRET, so one login works
// against every language).
//
// Configuration (all optional, sensible local-dev defaults):
//   GUI_PORT      port to listen on                      (default 3000)
//   API_KEY       X-API-Key injected into proxied calls  (default local-dev-key)
//   TARGET_JS     base URL of the JS backend             (default http://127.0.0.1:8081)
//   TARGET_PYTHON base URL of the Python backend         (default http://127.0.0.1:8082)
//   TARGET_C      base URL of the C backend              (default http://127.0.0.1:8083)
//   TARGET_CPP    base URL of the C++ backend            (default http://127.0.0.1:8084)

const path = require('path');
const express = require('express');

const PORT = parseInt(process.env.GUI_PORT || '3000', 10);
const API_KEY = process.env.API_KEY || 'local-dev-key';

const TARGETS = {
  js: (process.env.TARGET_JS || 'http://127.0.0.1:8081').replace(/\/+$/, ''),
  python: (process.env.TARGET_PYTHON || 'http://127.0.0.1:8082').replace(/\/+$/, ''),
  c: (process.env.TARGET_C || 'http://127.0.0.1:8083').replace(/\/+$/, ''),
  cpp: (process.env.TARGET_CPP || 'http://127.0.0.1:8084').replace(/\/+$/, ''),
};

const LANGS = Object.keys(TARGETS);

const app = express();
app.disable('x-powered-by');

// GUI liveness (does not touch backends).
app.get('/healthz', (_req, res) => res.json({ status: 'ok', service: 'gui' }));

// Server-side aggregation of every backend's /health so the dashboard can show
// status without making four cross-origin requests from the browser.
app.get('/gui/services', async (_req, res) => {
  const out = {};
  await Promise.all(
    LANGS.map(async (lang) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 1500);
      try {
        const r = await fetch(`${TARGETS[lang]}/health`, { signal: ctrl.signal });
        const body = await r.json().catch(() => ({}));
        out[lang] = { up: r.ok, status: r.status, lang: body.lang || lang };
      } catch (_err) {
        out[lang] = { up: false, status: 0, lang };
      } finally {
        clearTimeout(timer);
      }
    })
  );
  res.json({ targets: TARGETS, services: out });
});

// Transparent reverse proxy: /api/<lang>/... -> TARGETS[lang]/api/<lang>/...
// Raw body so request bytes are forwarded verbatim (the backends parse JSON
// from the raw buffer and enforce their own size limits).
const rawBody = express.raw({ type: '*/*', limit: '4mb' });

app.all('/api/:lang/*', rawBody, async (req, res) => {
  const lang = req.params.lang;
  const base = TARGETS[lang];
  if (!base) return res.status(404).json({ error: `unknown language: ${lang}` });

  const headers = { 'x-api-key': API_KEY };
  if (req.headers['content-type']) headers['content-type'] = req.headers['content-type'];
  if (req.headers['cookie']) headers['cookie'] = req.headers['cookie'];

  const init = { method: req.method, headers, redirect: 'manual' };
  if (!['GET', 'HEAD'].includes(req.method) && req.body && req.body.length) {
    init.body = req.body;
  }

  try {
    const upstream = await fetch(`${base}${req.originalUrl}`, init);

    const setCookie = typeof upstream.headers.getSetCookie === 'function'
      ? upstream.headers.getSetCookie()
      : [];
    if (setCookie.length) res.setHeader('set-cookie', setCookie);

    const ct = upstream.headers.get('content-type');
    if (ct) res.type(ct);

    const buf = Buffer.from(await upstream.arrayBuffer());
    res.status(upstream.status).send(buf);
  } catch (err) {
    res.status(502).json({ error: 'upstream unreachable', detail: err.message, lang });
  }
});

app.use(express.static(path.join(__dirname, 'public')));

app.listen(PORT, '0.0.0.0', () => {
  // eslint-disable-next-line no-console
  console.log(`[gui] dashboard listening on http://0.0.0.0:${PORT}`);
  // eslint-disable-next-line no-console
  console.log(`[gui] proxying to:`, TARGETS);
});
