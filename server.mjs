import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.FAMILY_TREE_PORT || 4173);
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']],
  ...['desktop', 'gedcom', 'app', 'model', 'layout', 'chart', 'exports', 'demo', 'guide', 'device-store'].map(name => [
    '/' + name + '.mjs', [name + '.mjs', 'text/javascript'],
  ]),
]);
const headers = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};

function response(res, status, contentType, body) {
  res.writeHead(status, { ...headers, 'Content-Type': contentType + '; charset=utf-8' });
  res.end(body);
}

function json(res, status, value) {
  response(res, status, 'application/json', JSON.stringify(value));
}

const server = createServer((req, res) => {
  const activePort = server.address().port;
  const localHosts = ['localhost:' + activePort, '127.0.0.1:' + activePort];
  if (!localHosts.includes(req.headers.host)) return json(res, 403, { error: 'Use the local Family Tree address.' });
  const pathname = (req.url || '').split('?')[0];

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
  console.log('Family Tree Visualiser v1.3 is running at http://127.0.0.1:' + server.address().port);
});
