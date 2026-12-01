import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const server = spawn(process.execPath, ['server.mjs'], {
  cwd:new URL('..',import.meta.url), env:{...process.env,FAMILY_TREE_PORT:'0'}, windowsHide:true,
});
let browser;
try {
  const [line] = await once(server.stdout,'data');
  const origin = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || undefined});
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin);
  const info = page.locator('.backup-info-button');
  const note = page.getByRole('tooltip', {includeHidden:true});
  await info.hover();
  await page.mouse.move(5,5);
  await page.waitForTimeout(1000);
  assert(await note.isVisible());
  await note.waitFor({state:'hidden'});
  await info.focus();
  assert(await note.isVisible());
  await page.keyboard.press('Escape');
  assert(await note.isHidden());
  await page.locator('#create-home').click();
  const input = name => page.locator('[name="'+name+'"]');
  async function save() {
    await page.locator('#dialog-submit').click();
    if (await page.locator('#dialog-error').isVisible()) throw Error(await page.locator('#dialog-error').innerText());
    await page.locator('#dialog').waitFor({state:'hidden'});
  }
  await input('name').fill('Mira');
  assert(await input('bornMM').isDisabled());
  for (const year of ['999','0999','2028']) {
    await input('bornYYYY').fill(year);
    assert(await input('bornMM').isDisabled());
    await page.locator('#dialog-submit').click();
    assert(await page.locator('#dialog').isVisible());
  }
  await input('bornYYYY').fill('2000');
  await input('bornMM').fill('2');
  assert(await input('bornDD').isDisabled());
  await input('bornMM').fill('02');
  await input('bornDD').fill('29');
  const source = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width=120; c.height=80;
    c.getContext('2d').fillRect(0,0,120,80);
    return c.toDataURL().split(',')[1];
  });
  await input('portrait').setInputFiles({name:'portrait.png',mimeType:'image/png',buffer:Buffer.from(source,'base64')});
  await save();
  const mira = await page.locator('[data-person]').getAttribute('data-person');
  const selectMira = () => page.locator('[data-person="'+mira+'"]').press('Enter');
  async function child(name,single) {
    await selectMira();
    await page.locator('[data-act="child"]').click();
    await input('name').fill(name);
    if (single) await input('single').check();
    await save();
  }
  await child('Automatic',false);
  await child('One parent',true);
  await selectMira();
  await page.locator('[data-act="spouse"]').click();
  await input('name').fill('Dev');
  await page.getByText('Marriage details',{exact:true}).click();
  await input('startYYYY').fill('2017');
  await input('endYYYY').fill('2020');
  await save();
  await selectMira();
  await page.locator('[data-act="spouse"]').click();
  await page.locator('#link-existing').check();
  await input('existing').selectOption({label:'Dev'});
  await page.getByText('Marriage details',{exact:true}).click();
  await input('startYYYY').fill('2023');
  await input('maritalStatus').selectOption('current');
  await save();
  await page.locator('#chart [data-marriage][aria-label*="Current"]').press('Enter');
  await page.locator('#connector-child').click();
  await input('name').fill('Second marriage child');
  await save();
  await selectMira();
  await page.locator('[data-act="edit"]').click();
  await input('surname').fill('Test');
  await save();
  await page.locator('#file-menu summary').click();
  assert(await page.locator('#download-backup small').isVisible());
  const downloadable = page.waitForEvent('download');
  await page.locator('#download-backup').click();
  const bytes = await readFile(await (await downloadable).path());
  const tree = JSON.parse(bytes);
  const person = tree.people.find(p => p.id === mira);
  assert.equal(person.born,'2000-02-29');
  assert.equal(person.surname,'Test');
  const png = Buffer.from(person.photo.split(',')[1],'base64');
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[64,64]);
  const families = tree.families.filter(f => f.parents.length === 2);
  assert.deepEqual(families.map(f => f.status),['ended','current']);
  const childName = id => tree.people.find(p => p.id === id).name;
  assert.deepEqual(families.map(f => f.children.map(childName)),[['Automatic'],['Second marriage child']]);
  assert.deepEqual(tree.families.find(f => f.parents.length === 1).children.map(childName),['One parent']);
  const restored = await browser.newPage({viewport:{width:1440,height:900}});
  await restored.goto(origin);
  await restored.locator('#backup-file').setInputFiles({name:'tree.json',mimeType:'application/json',buffer:bytes});
  await restored.locator('#dialog-submit').click();
  await restored.locator('#chart image').waitFor();
  assert.equal(await restored.locator('#chart image').getAttribute('href'),person.photo);
  assert.equal(await restored.locator('#chart [data-marriage]').count(),2);
  assert.deepEqual(errors,[]);
  console.log('Verified date controls, portrait upload, child placement, remarriage, connector editing and JSON restore.');
} finally {
  try { await browser?.close(); } finally { server.kill(); }
}
