import test from 'node:test'
import assert from 'node:assert/strict'
import { unzipSync } from 'fflate'
import { makeArchive } from '../src/archive.js'

const item = {row: 2, url: 'https://example.org/image.png?token=file.pdf'}
const unpack = async blob => unzipSync(new Uint8Array(await blob.arrayBuffer()))

test('同一链接逐次下载，单项失败不改变后续编号和文件内容', async t => {
  let i = 0
  const progress = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, item.url)
    assert.equal(init.credentials, 'omit')
    assert.equal(init.referrerPolicy, 'no-referrer')
    if (++i === 2) return new Response(null, {status: 404})
    return new Response(Uint8Array.of(0, i, 255))
  })
  const {blob, name, failures} = await makeArchive([item, {...item, row: 5}, item], {
    local: false, onProgress: p => progress.push(p)
  })
  assert.match(name, /^链接下载_\d{8}_\d{6}\.zip$/)
  assert.equal(blob.type, 'application/zip')
  assert.equal(failures[0].row, 5)
  assert.equal(failures[0].url, item.url)
  assert.match(failures[0].reason, /404/)
  assert.deepEqual(progress, [{done:1, failed:0}, {done:2, failed:1}, {done:3, failed:1}])
  const files = await unpack(blob)
  const names = Object.keys(files)
  assert.match(names[0], /^\d{8}_\d{6}_001\.png$/)
  assert.match(names[1], /^\d{8}_\d{6}_003\.png$/)
  assert.deepEqual(Object.values(files), [Uint8Array.of(0,1,255), Uint8Array.of(0,3,255)])
})

test('本机服务通过响应文件名、最终 URL 和类型推断安全后缀', async t => {
  const headers = [
    {'Content-Disposition': "attachment; filename*=UTF-8''..%2Freport.pdf"},
    {'X-Final-URL': 'https://example.org/new.jpg?x=1'},
    {'Content-Type':'image/webp'},
    {'Content-Disposition':'attachment; filename="../../evil.bat"'}
  ]
  t.mock.method(globalThis, 'fetch', async (path, init) => {
    assert.equal(path, '/api/file')
    assert.equal(init.method, 'POST')
    assert.equal(init.headers['X-Plugin'], 'url-zip')
    assert.equal(init.body, 'https://example.org/get')
    return new Response(Uint8Array.of(12), {headers:headers.shift()})
  })
  const {blob} = await makeArchive(Array(4).fill({row:1, url:'https://example.org/get'}), {local:true})
  const names = Object.keys(await unpack(blob))
  assert.deepEqual(names.map(n => n.slice(16)), ['001.pdf','002.jpg','003.webp','004.bin'])
})

test('识别登录页、无内容响应和请求失败，全部失败不输出空包', async t => {
  const responses = [
    new Response('<!doctype html><html>登录', {headers:{'Content-Type':'image/png'}}),
    new Response('登录', {headers:{'Content-Type':'text/html; charset=UTF-8'}}),
    new Response(null, {status:204})
  ]
  t.mock.method(globalThis, 'fetch', async () => {
    if (!responses.length) throw new TypeError('network error')
    return responses.shift()
  })
  const {blob, failures} = await makeArchive(Array(4).fill(item), {local:false})
  assert.equal(blob, null)
  assert.equal(failures.length, 4)
  assert.ok(failures.every(f => f.reason))
})

test('取消后立即停止，避免继续下载', async t => {
  const controller = new AbortController()
  let requests = 0
  t.mock.method(globalThis, 'fetch', async () => {
    requests++
    controller.abort()
    throw controller.signal.reason
  })
  await assert.rejects(makeArchive([item,item], {signal:controller.signal}), {name:'AbortError'})
  assert.equal(requests, 1)
})

test('压缩包名和失败原因使用当前语言', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('<html>web</html>'))
  const {name,failures} = await makeArchive([item], {messages:{zipName:'Downloads',html:'Web page'}})
  assert.match(name,/^Downloads_/)
  assert.equal(failures[0].reason, 'Web page')
})

test('不需要浏览器提供 AbortSignal.any 也可下载', async t => {
  t.mock.method(AbortSignal, 'any', () => { throw new TypeError('unsupported') })
  t.mock.method(globalThis, 'fetch', async () => new Response('data'))
  const {blob} = await makeArchive([item], {signal:new AbortController().signal})
  assert.ok(blob)
})
