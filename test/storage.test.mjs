import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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

async function withServer(run) {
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
    await run({ base, filename, get, save });
  } finally {
    server.kill();
    if (server.exitCode === null && server.signalCode === null) await once(server, 'exit');
    await rm(dir, { recursive: true, force: true });
  }
}

test('local API saves to disk and rejects stale updates and other origins', () =>
  withServer(async ({ base, filename, get, save }) => {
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
  }));

test('opening an old local tree is read-only and editing preserves its marriage and children', () =>
  withServer(async ({ filename, get, save }) => {
    const legacyPeople = ['me', 'parent-a', 'parent-b'].map(id => {
      const { gender, nicknames, ...person } = newPerson({ name: id }, id);
      return person;
    });
    const legacy = {
      revision: 7,
      tree: { schemaVersion: 1, homeId: 'me', people: legacyPeople, siblingLinks: [],
        families: [{ id: 'marriage', parents: ['parent-a', 'parent-b'], children: ['me'] }] },
    };
    await writeFile(filename, JSON.stringify(legacy));
    const state = await get();
    assert.deepEqual(JSON.parse(await readFile(filename, 'utf8')), legacy);
    assert.equal(state.revision, legacy.revision);
    assert.deepEqual(state.tree.people, legacyPeople.map(person => ({ ...person, gender: '', nicknames: [] })));
    assert.deepEqual(state.tree.families, legacy.tree.families);
    Object.assign(state.tree.people[0], { gender: 'male', nicknames: ['First', 'Second', 'Third'] });
    assert.equal((await save(state.revision, state.tree)).status, 200);
    assert.deepEqual(await get(), { revision: legacy.revision + 1, tree: state.tree });
    assert.deepEqual(JSON.parse(await readFile(filename, 'utf8')), { revision: legacy.revision + 1, tree: state.tree });
  }));
