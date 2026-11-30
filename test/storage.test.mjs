import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankTree } from '../public/model.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const firstLine = process => new Promise((resolve, reject) => {
  process.once('error', reject);
  process.once('exit', code => reject(new Error('Server exited with code ' + code)));
  process.stdout.once('data', data => resolve(data.toString()));
});

async function withServer(run) {
  const dir = await mkdtemp(join(process.env.TEMP || root, 'family-tree-storage-'));
  const filename = join(dir, 'saved-tree.json');
  const server = spawn(process.execPath, ['server.mjs'], {
    cwd: root, env: { ...process.env, FAMILY_TREE_PORT: '0', FAMILY_TREE_DATA: filename },
    stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true,
  });
  try {
    const base = /http:\/\/127\.0\.0\.1:\d+/.exec(await firstLine(server))[0];
    await run({ base, filename });
  } finally {
    server.kill();
    if (server.exitCode === null && server.signalCode === null) await once(server, 'exit');
    await rm(dir, { recursive: true, force: true });
  }
}

test('server serves the desktop app and never reads or overwrites an existing tree', () =>
  withServer(async ({ base, filename }) => {
    const original = JSON.stringify({ revision: 1, tree: blankTree() });
    await writeFile(filename, original);
    for (const url of ['/api/tree','/data/family-tree.json']) {
      assert.equal((await fetch(base + url)).status,404);
      assert.equal((await fetch(base + url,{method:'PUT',body:'{}'})).status,404);
    }
    assert.equal(await readFile(filename,'utf8'),original);
    const response = await fetch(base);
    assert.match(await response.text(),/desktop.mjs/);
    assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  }));
