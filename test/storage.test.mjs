import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankTree, newPerson } from '../public/model.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const firstLine = process => new Promise((resolve, reject) => {
  process.once('error', reject);
  process.once('exit', code => reject(new Error('Server exited with code ' + code)));
  process.stdout.once('data', data => resolve(data.toString()));
});

test('local API saves to disk and rejects stale updates and other origins', async () => {
  const dir = await mkdtemp(join(process.env.TEMP || root, 'family-tree-storage-'));
  const filename = join(dir, 'saved-tree.json');
  const server = spawn(process.execPath, ['server.mjs'], {
    cwd: root, env: { ...process.env, FAMILY_TREE_PORT: '0', FAMILY_TREE_DATA: filename },
    stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true,
  });
  try {
    const base = /http:\/\/127\.0\.0\.1:\d+/.exec(await firstLine(server))[0];
    const get = () => fetch(base + '/api/tree').then(response => response.json());
    const save = (revision, tree, headers = {}) => fetch(base + '/api/tree', {
      method: 'PUT', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ revision, tree }),
    });
    assert.deepEqual(await get(), { revision: 0, tree: blankTree() });
    const tree = blankTree();
    tree.people.push(newPerson({ name: 'Starting person' }, 'me'));
    tree.homeId = 'me';
    assert.equal((await save(0, tree, { Origin: 'https://different.example' })).status, 403);
    assert.equal((await save(0, tree)).status, 200);
    assert.deepEqual(JSON.parse(await readFile(filename, 'utf8')), { revision: 1, tree });
    assert.equal((await save(0, blankTree())).status, 409);
    assert.deepEqual(await get(), { revision: 1, tree });
    assert.equal((await save(1, blankTree())).status, 200);
    assert.deepEqual(await get(), { revision: 2, tree: blankTree() });
    const page = await fetch(base);
    assert.match(await page.text(), /Your family tree/);
    assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  } finally {
    server.kill();
    if (server.exitCode === null && server.signalCode === null) await once(server, 'exit');
    await rm(dir, { recursive: true, force: true });
  }
});
