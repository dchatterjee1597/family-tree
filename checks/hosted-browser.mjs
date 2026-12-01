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
const username = 'Release check ' + randomUUID().slice(0, 8);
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
  const other = await browser.newPage();
  await guest.goto(base);
  await guest.locator('[data-guide]').click();
  assert(await guest.locator('.usage-guide').isVisible());
  await guest.keyboard.press('Escape');
  assert.equal((await guest.request.get(base + '/app.mjs')).status(), 403);
  await guest.getByLabel('Username').fill(username);
  await guest.getByRole('button', {name:'Request access'}).click();
  assert.match(await guest.locator('main').innerText(), /Access request pending/);
  await guest.getByText('Access request pending').waitFor();
  await guest.reload();
  await guest.getByText('Access request pending').waitFor();
  await admin.goto(base + '/admin');
  await admin.getByLabel('Admin passphrase').fill(passphrase);
  await admin.getByRole('button', {name:'Sign in'}).click();
  const testDevices = admin.locator('li').filter({hasText:username});
  assert.equal(await testDevices.count(), 1);
  const deleteButton = testDevices.getByRole('button', {name:'Delete', exact:true});
  assert.equal(await deleteButton.count(), 0);
  await testDevices.getByRole('button', {name:'Approve'}).click();
  assert.equal(await deleteButton.count(), 0);
  await other.goto(base);
  await other.getByLabel('Username').fill(username);
  await other.getByRole('button', {name:'Request access'}).click();
  await other.getByText('Access request pending').waitFor();
  await guest.reload();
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
  await testDevices.getByRole('button', {name:'Decline'}).click();
  await other.reload();
  await other.getByText('Request declined').waitFor();
  assert.equal(await deleteButton.count(), 0);
  await testDevices.getByRole('button', {name:'Revoke'}).click();
  await editor.reload();
  await editor.getByText('Access revoked').waitFor();
  assert.equal((await editor.request.get(base + '/index.html')).status(), 403);
  await deleteButton.click();
  assert.equal(await testDevices.count(), 1);
  assert.match(await testDevices.innerText(), /declined/);
  await editor.reload();
  await editor.getByRole('button', {name:'Request access'}).waitFor();
  await admin.getByRole('button', {name:'Sign out'}).click();
  console.log('Passed hosted access, local saving, backup, browser restart, conflict and revocation checks.');
} finally {
  await visitor?.close();
  await browser?.close();
  await worker?.stop();
  await rm(profile, {recursive:true, force:true, maxRetries:3});
}
