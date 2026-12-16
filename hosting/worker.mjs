import { DurableObject } from 'cloudflare:workers';

// Keep the deployed class binding. The console uses a new object, separate from the retired roster.
const dayKey = time => new Date(time).toISOString().slice(0, 10);
const dayMs = 86400000;

export class AccessRegistry extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS admins (token TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS usage (day TEXT PRIMARY KEY, pages INTEGER NOT NULL, editors INTEGER NOT NULL)');
  }
  recordLoad(editor) {
    this.sql.exec(`INSERT INTO usage VALUES (?, ?, ?)
      ON CONFLICT(day) DO UPDATE SET pages = pages + excluded.pages, editors = editors + excluded.editors`,
      dayKey(Date.now()), editor ? 0 : 1, editor ? 1 : 0);
  }
  stats(token) {
    const now = Date.now();
    if (!this.sql.exec('SELECT 1 FROM admins WHERE token=? AND expires>?', token, now).toArray().length) return null;
    const rows = this.sql.exec('SELECT * FROM usage WHERE day >= ?', dayKey(now - 29 * dayMs)).toArray();
    const byDay = new Map(rows.map(row => [row.day, row]));
    return Array.from({length: 30}, (_, i) => {
      const day = dayKey(now - i * dayMs);
      return byDay.get(day) || { day, pages: 0, editors: 0 };
    });
  }
  beginAdmin(token) {
    this.sql.exec('DELETE FROM admins WHERE expires <= ?', Date.now());
    this.sql.exec('INSERT INTO admins VALUES (?, ?)', token, Date.now() + 8 * 3600000);
  }
  endAdmin(token) {
    this.sql.exec('DELETE FROM admins WHERE token=?', token);
  }
}

const publicFiles = new Set(['/guide.mjs', '/style.css', '/index.html', '/desktop.mjs', '/app.mjs', '/device-store.mjs',
  '/model.mjs', '/layout.mjs', '/chart.mjs', '/exports.mjs', '/gedcom.mjs', '/demo.mjs']);
const securityHeaders = {
  'Cache-Control': 'private, no-store',
  'Vary': 'Cookie',
  'Referrer-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'self'; connect-src 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};
const escape = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const randomToken = () => crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '');
const digest = value => crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
const hex = buffer => Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');
function cookieValue(request, name) {
  const entry = (request.headers.get('Cookie') || '').split(';').map(s => s.trim()).find(s => s.startsWith(name + '='));
  const value = entry?.slice(name.length + 1);
  return /^[a-f0-9]{64}$/.test(value || '') ? value : '';
}
function cookie(name, token, lifetime) {
  return name + '=' + token + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + lifetime;
}
const adminCookie = '__Host-family-admin';
function page(title, body, status = 200) {
  return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    escape(title) + '</title><link rel="stylesheet" href="/style.css"></head><body class="portal"><main><h1>' +
    escape(title) + '</h1>' + body + '</main></body></html>', {status, headers: {...securityHeaders, 'Content-Type':'text/html; charset=utf-8'}});
}
function redirect(path, sessionCookie) {
  const headers = { ...securityHeaders, Location: path };
  if (sessionCookie) headers['Set-Cookie'] = sessionCookie;
  return new Response(null, { status: 303, headers });
}
function signIn(error = '') {
  return page('Admin sign-in', '<p>' + error + '</p><form method="post" action="/admin/login"><label>Admin passphrase<input type="password" name="passphrase" autocomplete="current-password" required></label><button class="button primary">Sign in</button></form>', error ? 403 : 200);
}
function dashboard(days) {
  function row(label, entries) {
    const sum = key => entries.reduce((total, entry) => total + entry[key], 0).toLocaleString('en-US');
    return '<tr><th scope="row">' + label + '</th><td>' + sum('pages') + '</td><td>' + sum('editors') + '</td></tr>';
  }
  return page('Usage statistics', `
    <p>Family Tree Visualiser · Updated on refresh · UTC</p>
    <table>
      <thead><tr><th scope="col">Period</th><th scope="col">Page loads</th><th scope="col">Editor loads</th></tr></thead>
      <tbody>
        ${row('Today', days.slice(0, 1))}
        ${row('Last 7 days', days.slice(0, 7))}
        ${row('Last 30 days', days)}
      </tbody>
      <tbody>${days.slice(0, 7).map(day => row(day.day, [day])).join('')}</tbody>
    </table>
    <p>Page loads include all devices. Editor loads count requests for the editor script, normally loaded after the desktop check. Both totals include reloads and may include bots.</p>
    <p>Each period includes today. Counts start when the console goes live. No visitor identifiers or family records are collected for these statistics.</p>
    <form method="post" action="/admin/logout"><button class="button secondary">Sign out</button></form>`);
}
async function asset(request, env, path) {
  const url = new URL(path, request.url);
  const file = await env.ASSETS.fetch(new Request(url, { method: request.method }));
  const response = new Response(file.body, file);
  for (const [name, value] of Object.entries(securityHeaders)) response.headers.set(name, value);
  return response;
}
async function formFields(request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded')) return null;
  const reader = request.body?.getReader();
  if (!reader) return new URLSearchParams();
  const bytes = [];
  for (;;) {
    const {done, value} = await reader.read();
    if (done) return new URLSearchParams(new TextDecoder().decode(Uint8Array.from(bytes)));
    if (bytes.length + value.length > 2048) { await reader.cancel(); return null; }
    bytes.push(...value);
  }
}
async function countLoad(env, editor) {
  try {
    await env.ACCESS.getByName('usage').recordLoad(editor);
  } catch {
    console.warn('Could not record usage count.');
  }
}

export default {
  async fetch(request, env, ctx) {
    const { pathname: path, origin } = new URL(request.url);
    const read = request.method === 'GET' || request.method === 'HEAD';
    if (read && (path === '/' || publicFiles.has(path))) {
      const file = path === '/' ? '/index.html' : path;
      const response = await asset(request, env, file);
      if (request.method === 'GET' && response.ok && (file === '/index.html' || file === '/app.mjs')) {
        ctx.waitUntil(countLoad(env, file === '/app.mjs'));
      }
      return response;
    }

    const post = request.method === 'POST' && (path === '/admin/login' || path === '/admin/logout');
    if (!(read && path === '/admin') && !post) return page('Page not found', '<a href="/">Home</a>', 404);
    if (post && request.headers.get('Origin') !== origin)
      return page('Request unavailable', '<a href="/admin">Admin sign-in</a>', 403);

    const registry = env.ACCESS.getByName('usage');
    if (path === '/admin/login') {
      const key = path + ':' + (request.headers.get('CF-Connecting-IP') || 'local');
      if (!(await env.FORM_LIMIT.limit({key})).success) return page('Please try again in a minute', '<a href="/admin">Admin sign-in</a>', 429);
      const fields = await formFields(request);
      if (!fields) return page('Invalid form', '<a href="/admin">Admin sign-in</a>', 400);
      if (!env.ADMIN_PASSPHRASE || !crypto.subtle.timingSafeEqual(await digest(fields.get('passphrase') || ''), await digest(env.ADMIN_PASSPHRASE))) return signIn('Sign-in failed. Try again.');
      const token = randomToken();
      await registry.beginAdmin(hex(await digest(token)));
      return redirect('/admin', cookie(adminCookie, token, 8 * 3600));
    }
    const rawAdmin = cookieValue(request, adminCookie);
    const admin = rawAdmin ? hex(await digest(rawAdmin)) : '';
    if (path === '/admin/logout') {
      if (admin) await registry.endAdmin(admin);
      return redirect('/admin', cookie(adminCookie, '', 0));
    }
    const days = admin && await registry.stats(admin);
    return days ? dashboard(days) : signIn();
  },
};
