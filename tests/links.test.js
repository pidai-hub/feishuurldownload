import test from 'node:test'
import assert from 'node:assert/strict'
import { linksIn, scan } from '../src/links.js'

test('忽略空值、无效地址、普通文字和其他协议', () => {
  for (const cell of [null, 123, '', '只有文字', 'file:///d:/a', 'ftp://example.com/a',
    'https://', 'http:///file', 'https://bad:99999/a', 'https://x.io/p%zz', 'https://x.io/a|备注',
    'https://u:p@example.org/a', 'nothttps://x.io']) assert.deepEqual(linksIn(cell), [], String(cell))
})

test('多行、多链接、中文标点、链接显示名及重复项', () => {
  const a = 'https://example.org/a.png?a=1&b=2%20x'
  const b = 'http://example.org/b.jpg'
  assert.deepEqual(linksIn([{type:'text',text:'示例：' + a + '，' + b + '。\n' + a},
    {type:'url',text:'https://another.org',link:b}, {type:'mention',text:a}]), [a,b,a,b])
  assert.deepEqual(linksIn(' \n' + a + '\n \n文字\n' + b), [a,b])
  assert.deepEqual(linksIn('https://example.org/中文.png'), ['https://example.org/中文.png'])
})

test('始终按当前视图分页，仅读取所选字段并保留行号', async () => {
  const url = 'https://a.org/p.png'
  const table = { async getRecordsByPage(opts) {
    assert.equal(opts.viewId,'active')
    assert.ok(opts.pageSize <= 200)
    return !opts.pageToken
      ? {records:[{fields:{other:url}}, {fields:{chosen:[{link:url,type:'url'}]}}],hasMore:true,pageToken:2}
      : {records:[{fields:{chosen:url+'\n'+url}}],hasMore:false}
  }}
  assert.deepEqual(await scan(table,'active','chosen'), {
    rows:3, skipped:1, links:[{row:2,url},{row:3,url},{row:3,url}]
  })
})

test('保留文件名中的中文括号和查询参数末尾符号，识别并列直链', () => {
  const a = 'https://example.org/文档（副本）.png?signature=abcdef'
  const b = 'https://example.org/preview.jpg?style=imageView2/1/w/400!'
  assert.deepEqual(linksIn(a + '\n' + b),[a,b])
  assert.deepEqual(linksIn(a + '，' + b),[a,b])
  assert.deepEqual(linksIn('链接（https://example.org/a.png）。'),['https://example.org/a.png'])
})

test('忽略复制链接首尾的零宽空格，保留内部编码与签名', () => {
  const addr = 'https://example.org/image.png?sig=abc%2Bdef%3D&name=%E2%80%8B'
  const copied = ' \u200b' + addr + '\u200b '
  assert.deepEqual(linksIn(copied), [addr])
  assert.deepEqual(linksIn({type:'url', link:copied}), [addr])
  assert.deepEqual(linksIn('https://example.org/image.png\u200b'), ['https://example.org/image.png'])
})
