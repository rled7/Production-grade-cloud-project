'use strict';

const LANGS = ['js', 'python', 'c', 'cpp'];
const LABELS = { js: 'JavaScript', python: 'Python', c: 'C', cpp: 'C++' };

const state = {
  user: null,
  dataLang: 'js',
};

const $ = (id) => document.getElementById(id);

function toast(msg, kind = 'ok', ms = 2600) {
  const el = $('toast');
  el.textContent = msg;
  el.className = `toast ${kind}`;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), ms);
}

async function api(lang, path, opts = {}) {
  const res = await fetch(`/api/${lang}${path}`, {
    credentials: 'same-origin',
    ...opts,
  });
  let body = null;
  const text = await res.text();
  if (text) {
    try { body = JSON.parse(text); } catch (_) { body = { raw: text }; }
  }
  return { res, body };
}

/* ---------------- Session ---------------- */

function renderSession() {
  const anon = $('sessionAnon');
  const user = $('sessionUser');
  const loginCard = $('loginCard');
  if (state.user) {
    anon.classList.add('hidden');
    user.classList.remove('hidden');
    $('sessionEmail').textContent = state.user.email;
    $('sessionRoles').textContent = (state.user.roles || []).join(' · ');
    $('avatar').textContent = (state.user.email || '?')[0].toUpperCase();
    loginCard.classList.add('hidden');
  } else {
    anon.classList.remove('hidden');
    user.classList.add('hidden');
    loginCard.classList.remove('hidden');
  }
}

async function checkSession() {
  // The cookie works against any language; probe via js.
  const { res, body } = await api('js', '/auth/me');
  state.user = res.ok && body && body.user ? body.user : null;
  renderSession();
}

async function login(ev) {
  ev.preventDefault();
  const lang = $('loginLang').value;
  $('loginBtn').disabled = true;
  try {
    const { res, body } = await api(lang, '/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: $('email').value, password: $('password').value }),
    });
    if (res.ok && body.user) {
      state.user = body.user;
      renderSession();
      toast(`Signed in as ${body.user.email} via ${LABELS[lang]}`, 'ok');
      loadData();
    } else {
      toast((body && body.error) || `Login failed (${res.status})`, 'err');
    }
  } catch (err) {
    toast(`Login error: ${err.message}`, 'err');
  } finally {
    $('loginBtn').disabled = false;
  }
}

async function logout() {
  await api('js', '/auth/logout', { method: 'POST' }).catch(() => {});
  state.user = null;
  renderSession();
  $('dataBody').innerHTML = '<tr><td colspan="3" class="empty">Sign in to load data.</td></tr>';
  $('dataSource').classList.add('hidden');
  $('dataCount').textContent = '';
  toast('Signed out', 'ok');
}

/* ---------------- Service health ---------------- */

async function refreshServices() {
  const wrap = $('services');
  try {
    const r = await fetch('/gui/services');
    const { services } = await r.json();
    wrap.innerHTML = LANGS.map((lang) => {
      const s = services[lang] || { up: false };
      return `<div class="svc ${s.up ? 'up' : 'down'}">
        <span class="dot"></span>
        <div>
          <div class="svc-name">${LABELS[lang]}</div>
          <div class="svc-sub">${s.up ? 'healthy · /health 200' : 'unreachable'}</div>
        </div>
      </div>`;
    }).join('');
  } catch (_) {
    wrap.innerHTML = '<div class="muted">Could not reach dashboard proxy.</div>';
  }
}

/* ---------------- Data ---------------- */

function renderDataTabs() {
  $('dataLangTabs').innerHTML = LANGS.map((lang) =>
    `<div class="lang-tab ${lang === state.dataLang ? 'active' : ''}" data-lang="${lang}">${LABELS[lang]}</div>`
  ).join('');
  document.querySelectorAll('.lang-tab').forEach((t) => {
    t.onclick = () => {
      state.dataLang = t.dataset.lang;
      renderDataTabs();
      loadData();
    };
  });
}

function fmtDate(s) {
  if (!s) return '';
  const d = new Date(s);
  return isNaN(d) ? s : d.toLocaleString();
}

async function loadData() {
  if (!state.user) return;
  const lang = state.dataLang;
  const tbody = $('dataBody');
  try {
    const { res, body } = await api(lang, '/data');
    if (res.status === 401) { toast('Session expired — please sign in', 'err'); state.user = null; renderSession(); return; }
    if (!res.ok) { toast((body && body.error) || `Load failed (${res.status})`, 'err'); return; }
    const items = body.items || [];
    const badge = $('dataSource');
    badge.textContent = `source: ${body.source}`;
    badge.className = `badge ${body.source}`;
    $('dataCount').textContent = `${items.length} row${items.length === 1 ? '' : 's'} via ${LABELS[lang]}`;
    if (!items.length) {
      tbody.innerHTML = '<tr><td colspan="3" class="empty">No rows yet — add one above.</td></tr>';
      return;
    }
    tbody.innerHTML = items.map((it) =>
      `<tr><td class="num">${it.id}</td><td>${escapeHtml(it.content)}</td><td>${fmtDate(it.created_at)}</td></tr>`
    ).join('');
  } catch (err) {
    toast(`Load error: ${err.message}`, 'err');
  }
}

async function createRow(ev) {
  ev.preventDefault();
  if (!state.user) { toast('Sign in first', 'err'); return; }
  const content = $('content').value.trim();
  if (!content) { toast('Content is required', 'err'); return; }
  const lang = state.dataLang;
  $('createBtn').disabled = true;
  try {
    const { res, body } = await api(lang, '/data', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content }),
    });
    if (res.status === 201) {
      $('content').value = '';
      toast(`Row #${body.item.id} created via ${LABELS[lang]}`, 'ok');
      await loadData();
      const firstRow = $('dataBody').querySelector('tr');
      if (firstRow) firstRow.classList.add('new');
    } else if (res.status === 403) {
      toast('Forbidden — your roles lack writer/admin', 'err');
    } else {
      toast((body && body.error) || `Create failed (${res.status})`, 'err');
    }
  } catch (err) {
    toast(`Create error: ${err.message}`, 'err');
  } finally {
    $('createBtn').disabled = false;
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ---------------- Benchmark ---------------- */

async function runBenchmark(ev) {
  ev.preventDefault();
  if (!state.user) { toast('Sign in first', 'err'); return; }
  const n = Math.max(1, Math.min(500, parseInt($('benchN').value, 10) || 30));
  $('benchBtn').disabled = true;
  $('benchStatus').textContent = 'running…';
  const results = [];
  try {
    for (const lang of LANGS) {
      $('benchStatus').textContent = `measuring ${LABELS[lang]}…`;
      // Warm-up (populates cache, opens keep-alive).
      await api(lang, '/data').catch(() => {});
      const samples = [];
      for (let i = 0; i < n; i++) {
        const t0 = performance.now();
        const { res } = await api(lang, '/data');
        const dt = performance.now() - t0;
        if (res.ok) samples.push(dt);
      }
      samples.sort((a, b) => a - b);
      const avg = samples.reduce((s, x) => s + x, 0) / (samples.length || 1);
      const p95 = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.95))] || 0;
      results.push({ lang, avg, p95, ok: samples.length });
    }
    renderBenchmark(results, n);
    $('benchStatus').textContent = `done · ${n} requests/language`;
  } catch (err) {
    toast(`Benchmark error: ${err.message}`, 'err');
    $('benchStatus').textContent = 'error';
  } finally {
    $('benchBtn').disabled = false;
  }
}

function renderBenchmark(results, n) {
  const maxAvg = Math.max(...results.map((r) => r.avg), 0.001);
  const best = results.reduce((a, b) => (a.avg <= b.avg ? a : b));
  $('benchResults').innerHTML = results.map((r) =>
    `<div class="bench-row ${r === best ? 'winner' : ''}">
      <span class="bl">${LABELS[r.lang]}</span>
      <div class="bench-bar-track"><div class="bench-bar" style="width:${(r.avg / maxAvg) * 100}%"></div></div>
      <span class="stat">avg ${r.avg.toFixed(2)} ms · p95 ${r.p95.toFixed(2)} ms</span>
    </div>`
  ).join('');
}

/* ---------------- Init ---------------- */

function init() {
  $('loginLang').innerHTML = LANGS.map((l) => `<option value="${l}">${LABELS[l]}</option>`).join('');
  renderDataTabs();
  $('loginForm').addEventListener('submit', login);
  $('logoutBtn').addEventListener('click', logout);
  $('createForm').addEventListener('submit', createRow);
  $('refreshBtn').addEventListener('click', loadData);
  $('benchForm').addEventListener('submit', runBenchmark);

  refreshServices();
  setInterval(refreshServices, 4000);
  checkSession().then(() => { if (state.user) loadData(); });
}

document.addEventListener('DOMContentLoaded', init);
