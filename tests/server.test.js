import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { server } from '../server.mjs';

async function listen(t, app) {
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => app.close());
  return 'http://127.0.0.1:' + app.address().port;
}

test('only plugin requests reach the local file endpoint', async t => {
  const origin = await listen(t, server);
  const post = (body, headers = {}) => fetch(origin + '/api/file', {
    method: 'POST', body, headers: { origin, 'X-Plugin': 'url-zip', ...headers }
  });
  assert.equal((await post('', { origin: 'https://elsewhere.invalid' })).status, 403);
  assert.equal((await post('', { 'X-Plugin': '' })).status, 403);
  assert.equal((await fetch(origin + '/server.mjs')).status, 404);
  const invalidHost = http.get(origin, { headers: { host: 'elsewhere.invalid' } });
  const [reply] = await once(invalidHost, 'response');
  assert.equal(reply.statusCode, 403);
  reply.resume();
  for (const target of ['file:///local', 'ftp://host/', 'http://user:pass@8.8.8.8/',
    'http://127.1/', 'http://10.1.2.3', 'http://169.254.0.1', 'http://192.168.2.1',
    'http://[::1]', 'http://[::ffff:127.0.0.1]', 'http://[fc00::1]', 'http://[fe80::1]']) {
    const response = await post(target);
    assert.equal(response.status, 400, target);
    assert.equal(response.headers.get('access-control-allow-origin'), null);
  }
});

test('download bytes without forwarding cookies and validate each redirect', async t => {
  const origin = await listen(t, server);
  const upstream = await listen(t, http.createServer((req, res) => {
    assert.equal(req.headers.cookie, undefined);
    if (req.url === '/start') res.writeHead(302, { location: '/image' }).end();
    else if (req.url === '/bad') res.writeHead(301, { location: 'http://127.0.0.1/' }).end();
    else res.writeHead(200, {
      'Set-Cookie': 'id=private', 'Content-Type': 'image/png',
      'Content-Disposition': 'attachment; filename=file.png'
    }).end(Buffer.from([0, 255, 1]));
  }));
  const get = http.get;
  t.mock.method(http, 'get', (url, options, cb) => get(upstream + url.pathname, options, cb));
  const post = name => fetch(origin + '/api/file', {
    method: 'POST', body: 'http://8.8.8.8/' + name,
    headers: { origin, 'X-Plugin': 'url-zip', Cookie: 'test=1' }
  });
  const response = await post('start');
  assert.equal(response.status, 200);
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [0, 255, 1]);
  assert.equal(response.headers.get('x-final-url'), 'http://8.8.8.8/image');
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.match(response.headers.get('content-disposition'), /file\.png/);
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal((await post('bad')).status, 400);
});

test('closing the browser request aborts the upstream stream', { timeout: 3000 }, async t => {
  const origin = await listen(t, server);
  const closed = Promise.withResolvers();
  const upstream = await listen(t, http.createServer((req, res) => {
    res.on('close', closed.resolve);
    res.write('partial');
  }));
  const get = http.get;
  t.mock.method(http, 'get', (url, options, cb) => get(upstream, options, cb));
  const response = await fetch(origin + '/api/file', {
    method: 'POST', body: 'http://8.8.8.8/stream',
    headers: { origin, 'X-Plugin': 'url-zip' }
  });
  assert.equal(response.status, 200);
  await response.body.cancel();
  await closed.promise;
});
