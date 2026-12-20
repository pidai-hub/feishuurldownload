import test from 'node:test'
import assert from 'node:assert/strict'
import { readView, sameBatch } from '../src/view.js'

const types = { Text:1, Url:15, Formula:20, Lookup:19 }
const url = 'https://example.org/file.jpg'
const view = {
  id:'filtered',
  getName:async () => '待下载',
  getFieldMetaList:async () => [
    {id:'note', type:1}, {id:'hidden', type:15}, {id:'count', type:2},
    {id:'file', type:15}, {id:'formula', type:20}, {id:'lookup', type:19}
  ],
  getVisibleFieldIdList:async () => ['note', 'count', 'file', 'formula', 'lookup']
}
const table = {
  id:'tbl', getActiveView:async () => view,
  async getRecordsByPage({viewId}) {
    assert.equal(viewId, view.id)
    return {records:[{fields:{note:'文字', file:[{type:'url',text:'文件',link:url}]}}]}
  }
}
const base = {getActiveTable:async () => table}

test('只展示可见且可能含链接的字段，优先超链接并保留手动选择', async () => {
  const first = await readView(base, types)
  assert.deepEqual(first.fields.map(f => f.id), ['note','file','formula','lookup'])
  assert.equal(first.fieldId,'file')
  assert.deepEqual(first.links, [{row:1,url}])
  const manual = await readView(base, types, 'note')
  assert.equal(manual.fieldId, 'note')
  assert.equal(manual.skipped, 1)
  assert.equal(manual.links.length, 0)
})

test('视图无可用字段时不扫描整张表', async () => {
  const active = {...view, getVisibleFieldIdList:async () => ['count']}
  const result = await readView({getActiveTable: async () => ({id:'t',getActiveView:async () => active})}, types)
  assert.deepEqual(result.fields, [])
  assert.deepEqual(result.links, [])
})

test('下载前核对当前表、视图、字段、链接和顺序', async () => {
  const batch = await readView(base, types)
  assert.ok(sameBatch(batch, await readView(base, types)))
  for (const change of [{table:{id:'other'}}, {viewId:'other'}, {fieldId:'other'}, {links:[]},
    {links:[{row:1,url:url+'?changed'}]}, {links:[{row:2,url}]}]) {
    assert.equal(sameBatch(batch, {...batch,...change}), false)
  }
})
