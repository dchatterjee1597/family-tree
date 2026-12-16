import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { unstable_dev } from 'wrangler';

const profile = await mkdtemp(join(tmpdir(), 'family-tree-qa-'));
const live = process.env.FAMILY_TREE_SMOKE_URL;
if (live && (!/^https:\/\/family-tree-visualiser\.[a-z0-9-]+\.workers\.dev$/.test(live) || !process.env.ADMIN_PASSPHRASE)) {
  throw new Error('Live checks require the family-tree-visualiser workers.dev origin and its admin passphrase.');
}
const passphrase = live ? process.env.ADMIN_PASSPHRASE : randomUUID();
const options = {
  channel: process.env.BROWSER_CHANNEL || undefined,
  viewport: { width: 1440, height: 900 },
};
let worker, visitor, browser;
try {
  if (!live) worker = await unstable_dev('hosting/worker.mjs', {
    config: 'wrangler.jsonc', local: true, persist: false, ip: '127.0.0.1', port: 0, inspectorPort: 0,
    vars: { ADMIN_PASSPHRASE: passphrase }, logLevel: 'warn',
    experimental: {disableExperimentalWarning: true, watch: false, liveReload: false},
  });
  const base = live || 'http://127.0.0.1:' + worker.port;
  visitor = await chromium.launchPersistentContext(profile, options);
  browser = await chromium.launch({channel: options.channel});
  const guest = await visitor.newPage();
  const admin = await browser.newPage();
  const mobile = await browser.newPage({viewport:options.viewport, userAgent:'Android Mobile'});
  const guestResponse = await guest.goto(base);
  assert.equal(guestResponse.status(), 200);
  assert.equal(await guestResponse.headerValue('set-cookie'), null);
  await guest.locator('#create-home').waitFor();
  await guest.locator('.topbar [data-guide]').click();
  const guide = guest.locator('.usage-guide');
  assert.equal(await guide.locator('h3').first().textContent(), 'Start a tree');
  assert.doesNotMatch(await guide.innerText(), /approval|request access|username/i);
  await guest.keyboard.press('Escape');
  for (const [width, height] of [[1023, 600], [1024, 599]]) {
    await guest.setViewportSize({width, height});
    await guest.locator('#desktop-error').waitFor();
    assert(await guest.locator('#create-home').isHidden());
  }
  await guest.setViewportSize({width:1024, height:600});
  await guest.locator('#create-home').waitFor();
  await guest.setViewportSize(options.viewport);
  const mobileRequests = [];
  mobile.on('request', req => mobileRequests.push(new URL(req.url()).pathname));
  await mobile.goto(base + '/index.html');
  await mobile.locator('#desktop-error').waitFor();
  assert(await mobile.locator('#create-home').isHidden());
  assert(!mobileRequests.includes('/app.mjs'));
  await mobile.locator('#desktop-error [data-guide]').click();
  assert(await mobile.locator('.usage-guide').isVisible());

  const login = await admin.goto(base + '/admin');
  assert.match(await login.headerValue('cache-control'), /no-store/);
  assert.equal(await admin.locator('table').count(), 0);
  if (!live) {
    for (const path of ['/request', '/admin/decision']) {
      assert.equal((await guest.request.post(base + path, {headers:{Origin:base}, form:{}})).status(), 404);
    }
    assert.equal((await guest.request.head(base + '/')).status(), 200);
    assert.equal((await guest.request.get(base + '/unknown')).status(), 404);
    assert.equal((await guest.request.post(base + '/admin/login', {
      headers:{Origin:base}, form:{passphrase:'incorrect'},
    })).status(), 403);
    assert.equal((await guest.request.post(base + '/admin/login', {
      headers:{Origin:'https://example.org'}, form:{passphrase},
    })).status(), 403);
  }
  await admin.getByLabel('Admin passphrase').fill(passphrase);
  await admin.getByRole('button', {name:'Sign in'}).click();
  await admin.getByRole('heading', {name:'Usage statistics'}).waitFor();
  assert.equal(await admin.locator('tbody + tbody tr').count(), 7);
  await admin.setViewportSize({width: 360, height: 800});
  assert(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.doesNotMatch(await (await guest.request.get(base + '/admin')).text(), /Usage statistics/);
  if (!live) {
    // One desktop visit and one mobile visit. HEAD, admin pages and errors are excluded.
    assert.deepEqual(await admin.locator('tbody:first-of-type td').allTextContents(), ['2','1','2','1','2','1']);
    await admin.reload();
    assert.deepEqual(await admin.locator('tbody:first-of-type tr:first-child td').allTextContents(), ['2','1']);
  }
  await guest.locator('#show-example').click();
  await guest.locator('[data-person]').first().waitFor();
  if (process.argv.includes('--screenshot')) await guest.screenshot({path:'docs/example-tree.png'});
  await guest.getByRole('button', {name:'Exit example'}).click();
  await guest.locator('#create-home').click();
  await guest.getByLabel('Given name(s)').fill('FictionalStorageCheck');
  const editRequests = [];
  guest.on('request', req => editRequests.push(req.url()));
  await guest.locator('#dialog-submit').click();
  await guest.locator('#storage-state').getByText('Your family tree is saved on this device', {exact:true}).waitFor();
  assert.deepEqual(editRequests, []);
  await visitor.close();
  visitor = await chromium.launchPersistentContext(profile, options);
  const editor = await visitor.newPage();
  await editor.goto(base);
  await editor.locator('#show-example').click();
  await editor.getByRole('button', {name:'Exit example'}).click();
  await editor.locator('#continue-tree').click();
  await editor.locator('#sidebar').getByText('FictionalStorageCheck', {exact:true}).waitFor();
  await editor.setViewportSize({width:390,height:844});
  await editor.locator('#desktop-error [data-guide]').click();
  await editor.locator('.usage-guide').waitFor();
  await editor.keyboard.press('Escape');
  await editor.setViewportSize(options.viewport);
  await editor.locator('.topbar [data-guide]').click();
  assert(await editor.locator('.guide-body').evaluate(el => el.scrollHeight > el.clientHeight));
  await editor.keyboard.press('Escape');

  const stale = await visitor.newPage();
  await stale.goto(base);
  await stale.locator('#continue-tree').click();
  async function rename(page, name) {
    await page.getByRole('button', {name:'Edit person'}).click();
    await page.getByLabel('Given name(s)').fill(name);
    await page.locator('#dialog-submit').click();
  }
  await rename(editor, 'LatestSave');
  await editor.locator('#storage-state').getByText('Your family tree is saved on this device', {exact:true}).waitFor();
  await rename(stale, 'StaleEdit');
  await stale.locator('#storage-state').getByText(/Another tab/).waitFor();
  await stale.close();

  await editor.locator('#remember').click();
  await editor.locator('#dialog-cancel').click();
  assert(await editor.locator('#remember').isChecked());
  await editor.locator('#remember').click();
  const download = editor.waitForEvent('download');
  await editor.locator('#backup-device').click();
  const file = await (await download).path();
  assert.equal(JSON.parse(await readFile(file, 'utf8')).people[0].name, 'LatestSave');
  await editor.locator('#dialog-submit').click();
  await editor.locator('#storage-state').getByText(/Device saving is off/).waitFor();
  await editor.locator('#sidebar').getByText('LatestSave', {exact:true}).waitFor();
  await editor.reload();
  await editor.locator('#storage-state').getByText(/Device saving is off/).waitFor();
  assert(await editor.locator('#continue-tree').isHidden());
  await editor.locator('#backup-file').setInputFiles(file);
  await editor.locator('#dialog-submit').click();
  await editor.locator('#sidebar').getByText('LatestSave', {exact:true}).waitFor();
  await editor.locator('#remember').click();
  await editor.locator('#storage-state').getByText('Your family tree is saved on this device', {exact:true}).waitFor();
  await editor.locator('#backup-file').setInputFiles(file);
  await editor.locator('#dialog-cancel').click();
  await editor.reload();
  await editor.locator('#continue-tree').click();
  await editor.locator('#sidebar').getByText('LatestSave', {exact:true}).waitFor();
  await editor.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'workspace') this.transaction.abort();
      else return put.apply(this, args);
    };
  });
  await rename(editor, 'Unsaved change');
  await editor.locator('#storage-state').getByText(/Device save failed/).waitFor();
  const emergencyDownload = editor.waitForEvent('download');
  await editor.locator('#recovery-backup').click();
  assert.equal(JSON.parse(await readFile(await (await emergencyDownload).path(), 'utf8')).people[0].name, 'Unsaved change');
  await editor.addInitScript(() => Object.defineProperty(window, 'indexedDB', {get() { throw new Error('Storage unavailable'); }}));
  await editor.reload();
  await editor.locator('#storage-state').getByText(/Device storage unavailable/).waitFor();
  await admin.reload();
  assert.doesNotMatch(await admin.locator('main').innerText(), /LatestSave|FictionalStorageCheck|Unsaved change/);
  const session = (await admin.context().cookies()).find(c => c.name === '__Host-family-admin');
  assert(session?.secure && session.httpOnly);
  await admin.getByRole('button', {name:'Sign out'}).click();
  await admin.getByLabel('Admin passphrase').waitFor();
  assert.equal(await admin.locator('table').count(), 0);
  if (!live) {
    await admin.context().addCookies([session]);
    await admin.reload();
    await admin.getByLabel('Admin passphrase').waitFor();
  }
  console.log('Passed public desktop access, mobile restriction, admin statistics, local saving, backup, restart and conflict checks.');
} finally {
  await visitor?.close();
  await browser?.close();
  await worker?.stop();
  await rm(profile, {recursive:true, force:true, maxRetries:3});
}
