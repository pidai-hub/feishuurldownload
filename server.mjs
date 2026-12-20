import http from 'node:http';
import https from 'node:https';
import { lookup } from 'node:dns/promises';
import { BlockList } from 'node:net';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { pipeline } from 'node:stream/promises';

const blocked = new BlockList();
for (const range of [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16',
  '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16',
  '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3'
]) {
  const [ip, prefix] = range.split('/');
  blocked.addSubnet(ip, Number(prefix));
}
blocked.addSubnet('2001::', 23, 'ipv6');
blocked.addSubnet('2001:db8::', 32, 'ipv6');
blocked.addSubnet('2002::', 16, 'ipv6');

function publicAddress({ address, family }) {
  if (family === 4) return !blocked.check(address);
  return /^[23][\da-f]{3}:/i.test(address) && !blocked.check(address, 'ipv6');
}

async function download(req, res) {
  const host = req.headers.host;
  if (req.headers.origin !== 'http://' + host || req.headers['x-plugin'] !== 'url-zip')
    return res.writeHead(403).end();

  let body = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 16384) return res.writeHead(413).end();
  }

  const stop = new AbortController();
  res.on('close', () => stop.abort());
  const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(90000)]);
  let url = URL.parse(body);
  for (let hop = 0; hop <= 5; hop++) {
    if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password)
      return res.writeHead(400).end();

    const name = url.hostname.replace(/^\[|\]$/g, '');
    const addresses = await lookup(name, { all: true, order: 'ipv4first' });
    if (!addresses.length || !addresses.every(publicAddress))
      return res.writeHead(400).end();

    // Keep the original Host and TLS server name while connecting only to the validated IP.
    const { address, family } = addresses[0];
    const client = url.protocol === 'https:' ? https : http;
    const upstream = await new Promise((resolve, reject) => {
      client.get(url, {
        signal, agent: false, family, lookup: (_, options, cb) => cb(null, address, family),
        headers: { 'User-Agent': 'Feishu-URL-ZIP/1.0', 'Accept-Encoding': 'identity' }
      }, resolve).on('error', reject);
    });

    const { statusCode, headers } = upstream;
    if ([301, 302, 303, 307, 308].includes(statusCode) && headers.location) {
      upstream.destroy();
      url = URL.parse(headers.location, url);
      continue;
    }
    if (statusCode !== 200) {
      upstream.destroy();
      return res.writeHead(statusCode >= 400 ? statusCode : 502).end();
    }
    res.setHeader('X-Final-URL', url.href);
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Content-Type', headers['content-type'] || 'application/octet-stream');
    res.setHeader('Content-Disposition', headers['content-disposition'] || 'attachment');
    for (const key of ['content-length', 'content-encoding']) {
      if (headers[key]) res.setHeader(key, headers[key]);
    }
    return pipeline(upstream, res, { signal });
  }
  res.writeHead(502).end();
}

const types = { js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png' };
export const server = http.createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.headers.host !== '127.0.0.1:' + req.socket.localPort) return res.writeHead(403).end();
  const path = req.url.split('?')[0];
  try {
    if (req.method === 'POST' && path === '/api/file') return await download(req, res);
    if (req.method !== 'GET') return res.writeHead(405).end();
    if (path === '/' || path === '/index.html') {
      const html = await readFile(new URL('./dist/index.html', import.meta.url), 'utf8');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end(html.replace('</head>', '<meta name="local-download" content="1"></head>'));
    }
    const asset = /^\/assets\/[\w.-]+\.(js|css|svg|png)$/.exec(path);
    if (!asset) return res.writeHead(404).end();
    const data = await readFile(new URL('./dist' + path, import.meta.url));
    res.writeHead(200, { 'Content-Type': types[asset[1]] }).end(data);
  } catch (error) {
    if (res.headersSent) return res.destroy();
    res.writeHead(error.code === 'ENOENT' ? 404 : 502).end();
  }
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  server.on('error', error => {
    console.error(error.code === 'EADDRINUSE' ? '端口 5173 已被占用，请先关闭占用该端口的程序。' : error.message);
    process.exitCode = 1;
  });
  server.listen(5173, '127.0.0.1', () => {
    console.log('飞书多维表格插件地址   http://127.0.0.1:5173');
    console.log('使用插件时请保持此窗口打开，按 Ctrl+C 停止服务。');
  });
}
