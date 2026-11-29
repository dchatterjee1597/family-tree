import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { blankTree, readTree, validateTree } from './public/model.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const dataFile = resolve(process.env.FAMILY_TREE_DATA || join(root, 'data', 'family-tree.json'));
const port = Number(process.env.FAMILY_TREE_PORT || 4173);
const maxBytes = 80 * 1024 * 1024;
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']],
  ...['app', 'model', 'layout', 'chart', 'exports', 'demo'].map(name => [
    '/' + name + '.mjs', [name + '.mjs', 'text/javascript'],
  ]),
]);
const headers = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};

function stateOnDisk() {
  if (!existsSync(dataFile)) return { revision: 0, tree: blankTree() };
  const state = JSON.parse(readFileSync(dataFile, 'utf8'));
  if (!Number.isSafeInteger(state.revision) || state.revision < 1) throw new Error('Invalid saved revision.');
  return { ...state, tree: readTree(state.tree) };
}

function saveState(state) {
  mkdirSync(dirname(dataFile), { recursive: true });
  const temporary = dataFile + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temporary, JSON.stringify(state, null, 2) + '\n', { mode: 0o600, flush: true, flag: 'wx' });
    renameSync(temporary, dataFile);
  } finally {
    rmSync(temporary, { force: true });
  }
}

function response(res, status, contentType, body) {
  res.writeHead(status, { ...headers, 'Content-Type': contentType + '; charset=utf-8' });
  res.end(body);
}

function json(res, status, value) {
  response(res, status, 'application/json', JSON.stringify(value));
}

async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) return null;
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const server = createServer(async (req, res) => {
  const activePort = server.address().port;
  const localHosts = ['localhost:' + activePort, '127.0.0.1:' + activePort];
  if (!localHosts.includes(req.headers.host)) return json(res, 403, { error: 'Use the local Family Tree address.' });
  const pathname = (req.url || '').split('?')[0];

  if (pathname === '/api/tree' && req.method === 'GET') {
    try {
      return json(res, 200, stateOnDisk());
    } catch (error) {
      console.error(error);
      return json(res, 500, { error: 'Could not read the saved tree file. It has been preserved.' });
    }
  }
  if (pathname === '/api/tree' && req.method === 'PUT') {
    if (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) {
      return json(res, 403, { error: 'Changes must come from the local Family Tree app.' });
    }
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) {
      return json(res, 415, { error: 'Expected a JSON tree.' });
    }
    let update;
    try {
      update = await readBody(req);
      if (!update) return json(res, 413, { error: 'This backup is too large.' });
      if (!Number.isSafeInteger(update.revision)) throw new Error('Missing tree revision.');
      validateTree(update.tree);
    } catch (error) {
      return json(res, 400, { error: error.message });
    }
    try {
      const current = stateOnDisk();
      if (current.revision !== update.revision) {
        return json(res, 409, { error: 'The tree changed in another tab. Reload this tab before editing again.' });
      }
      const state = { revision: current.revision + 1, tree: update.tree };
      saveState(state);
      return json(res, 200, { revision: state.revision });
    } catch (error) {
      console.error(error);
      return json(res, 500, { error: 'Could not save the tree to disk. Your last saved version is still available.' });
    }
  }

  const asset = assets.get(pathname);
  if (req.method === 'GET' && asset) {
    try {
      return response(res, 200, asset[1], readFileSync(join(root, 'public', asset[0])));
    } catch (error) {
      console.error(error);
      return json(res, 500, { error: 'Could not load the app file.' });
    }
  }
  return json(res, 404, { error: 'Page not found.' });
});

server.listen(port, '127.0.0.1', () => {
  console.log('Family Tree is running at http://127.0.0.1:' + server.address().port);
});
