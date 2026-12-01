import { DurableObject } from 'cloudflare:workers';

export class AccessRegistry extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS devices (id INTEGER PRIMARY KEY, token TEXT UNIQUE NOT NULL, username TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created INTEGER NOT NULL)");
    this.sql.exec('CREATE TABLE IF NOT EXISTS admins (token TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
  }
  status(token) {
    return this.sql.exec('SELECT status FROM devices WHERE token=?', token).toArray()[0]?.status || 'new';
  }
  register(token, username) {
    this.sql.exec('INSERT OR IGNORE INTO devices (token, username, created) VALUES (?, ?, ?)', token, username, Date.now());
  }
  list(page) {
    return this.sql.exec('SELECT id, username, status, created FROM devices ORDER BY id DESC LIMIT 51 OFFSET ?', page * 50).toArray();
  }
  decide(id, created, status) {
    if (status === 'delete') {
      return this.sql.exec("DELETE FROM devices WHERE id=? AND created=? AND status='revoked' RETURNING id", id, created).toArray().length > 0;
    }
    const allowed = { approved: ['pending','declined','revoked'], declined: ['pending'], revoked: ['approved'] }[status];
    const placeholders = allowed.map(() => '?').join(',');
    return this.sql.exec('UPDATE devices SET status=? WHERE id=? AND created=? AND status IN (' + placeholders + ') RETURNING id',
      status, id, created, ...allowed).toArray().length > 0;
  }
  beginAdmin(token) {
    this.sql.exec('DELETE FROM admins WHERE expires <= ?', Date.now());
    this.sql.exec('INSERT INTO admins VALUES (?, ?)', token, Date.now() + 8 * 3600000);
  }
  isAdmin(token) {
    return this.sql.exec('SELECT 1 FROM admins WHERE token=? AND expires>?', token, Date.now()).toArray().length > 0;
  }
  endAdmin(token) {
    this.sql.exec('DELETE FROM admins WHERE token=?', token);
  }
}

const publicFiles = new Set(['/guide.mjs', '/style.css']);
const editorFiles = new Set(['/index.html', '/desktop.mjs', '/app.mjs', '/device-store.mjs',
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
const deviceCookie = '__Host-family-device';
const adminCookie = '__Host-family-admin';
const year = 365 * 86400;
function page(title, body, status = 200) {
  return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    escape(title) + '</title><link rel="stylesheet" href="/style.css"><script type="module" src="/guide.mjs"></script></head><body class="portal"><main><h1>' +
    escape(title) + '</h1>' + body + '</main></body></html>', {status, headers: {...securityHeaders, 'Content-Type':'text/html; charset=utf-8'}});
}
function redirect(path, sessionCookie) {
  const headers = { ...securityHeaders, Location: path };
  if (sessionCookie) headers['Set-Cookie'] = sessionCookie;
  return new Response(null, { status: 303, headers });
}
function landing(status) {
  const messages = {
    new: '<form method="post" action="/request"><label>Username<input name="username" maxlength="64" required autocomplete="nickname"></label><button class="button primary">Request access</button></form>',
    pending: '<h2>Access request pending</h2><p>Return in this browser to check for approval. <a href="/">Check status</a></p>',
    declined: '<h2>Request declined</h2><p>Contact the site owner if you expected access.</p>',
    revoked: '<h2>Access revoked</h2><p>Contact the site owner to restore this browser’s access.</p>',
  };
  return page('Family Tree Visualiser v1.3', '<p>Build a family tree, explore how people are related, and export a chart or editable backup.</p><p>The editor requires an approved browser on a desktop with a window of at least 1024 × 600 pixels. Your family records stay on your device.</p>' +
    messages[status] + '<button class="button secondary" type="button" data-guide>How to use this tool</button>');
}
function signIn(error = '') {
  return page('Manage access', '<p>' + error + '</p><form method="post" action="/admin/login"><label>Admin passphrase<input type="password" name="passphrase" autocomplete="current-password" required></label><button class="button primary">Sign in</button></form>', error ? 403 : 200);
}
function roster(rows, number) {
  const items = rows.slice(0, 50).map(row => {
    const actions = row.status === 'approved' ? [['revoked','Revoke']] : [['approved','Approve']];
    if (row.status === 'pending') actions.push(['declined','Decline']);
    if (row.status === 'revoked') actions.push(['delete','Delete']);
    return '<li><b>' + escape(row.username) + '</b> · ' + row.status + ' · ' + new Date(row.created).toISOString().slice(0,16).replace('T',' ') +
      ' UTC · #' + row.id + '<form method="post" action="/admin/decision"><input type="hidden" name="id" value="' + row.id + '">' +
      '<input type="hidden" name="created" value="' + row.created + '">' +
      actions.map(([value,label]) => '<button class="button secondary" name="status" value="' + value + '">' + label + '</button>').join('') + '</form></li>';
  }).join('');
  return page('Manage access', (items ? '<ul>' + items + '</ul>' : '<p>No requests yet.</p>') +
    (number ? '<a href="/admin?page=' + (number-1) + '">Previous</a> ' : '') +
    (rows.length > 50 ? '<a href="/admin?page=' + (number+1) + '">Next</a>' : '') +
    '<form method="post" action="/admin/logout"><button class="button secondary">Sign out</button></form>');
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
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const registry = env.ACCESS.getByName('approvals');
    const rawDevice = cookieValue(request, deviceCookie);
    const device = rawDevice ? hex(await digest(rawDevice)) : '';
    const rawAdmin = cookieValue(request, adminCookie);
    const admin = rawAdmin ? hex(await digest(rawAdmin)) : '';
    if (request.method === 'GET' || request.method === 'HEAD') {
      if (publicFiles.has(path)) return asset(request, env, path);
      if (path === '/admin') {
        if (!admin || !await registry.isAdmin(admin)) return signIn();
        const number = Number(url.searchParams.get('page'));
        const index = Number.isSafeInteger(number) && number >= 0 && number < 1000000 ? number : 0;
        return roster(await registry.list(index), index);
      }
      if (path !== '/' && !editorFiles.has(path)) return page('Page not found', '<a href="/">Home</a>', 404);
      const status = device ? await registry.status(device) : 'new';
      if (status === 'approved') {
        const response = await asset(request, env, path === '/' ? '/index.html' : path);
        if (path === '/') response.headers.set('Set-Cookie', cookie(deviceCookie, rawDevice, year));
        return response;
      }
      if (path !== '/') return page('Approval required', '<a href="/">Request access or check status</a>', 403);
      const response = landing(status);
      if (!rawDevice) response.headers.set('Set-Cookie', cookie(deviceCookie, randomToken(), year));
      return response;
    }
    if (request.method !== 'POST' || request.headers.get('Origin') !== url.origin)
      return page('Request unavailable', '<a href="/">Home</a>', 403);
    if (path === '/admin/login' || path === '/request') {
      const key = path + ':' + (request.headers.get('CF-Connecting-IP') || 'local');
      if (!(await env.FORM_LIMIT.limit({key})).success) return page('Please try again in a minute', '<a href="/">Home</a>', 429);
    }
    const fields = await formFields(request);
    if (!fields) return page('Invalid form', '<a href="/">Home</a>', 400);
    if (path === '/request') {
      const username = fields.get('username')?.trim();
      if (!device || !username || username.length > 64 || /[\u0000-\u001f\u007f]/.test(username))
        return page('Request unavailable', '<p>Enable cookies and enter a username of 1–64 characters.</p><a href="/">Try again</a>', 400);
      await registry.register(device, username);
      return redirect('/');
    }
    if (path === '/admin/login') {
      if (!env.ADMIN_PASSPHRASE || !crypto.subtle.timingSafeEqual(await digest(fields.get('passphrase') || ''), await digest(env.ADMIN_PASSPHRASE))) return signIn('Sign-in failed. Try again.');
      const token = randomToken();
      await registry.beginAdmin(hex(await digest(token)));
      return redirect('/admin', cookie(adminCookie, token, 8 * 3600));
    }
    if (!admin || !await registry.isAdmin(admin)) return signIn('Sign in to manage access.');
    if (path === '/admin/logout') {
      await registry.endAdmin(admin);
      return redirect('/admin', cookie(adminCookie, '', 0));
    }
    if (path === '/admin/decision') {
      const id = Number(fields.get('id'));
      const created = Number(fields.get('created'));
      const status = fields.get('status');
      if (!Number.isSafeInteger(id) || id < 1 || !['approved','declined','revoked','delete'].includes(status)) return page('Invalid decision', '<a href="/admin">Manage access</a>', 400);
      if (!Number.isSafeInteger(created) || !await registry.decide(id, created, status))
        return page('Roster entry changed', '<a href="/admin">Refresh the roster</a>', 409);
      return redirect('/admin');
    }
    return page('Page not found', '<a href="/">Home</a>', 404);
  },
};
