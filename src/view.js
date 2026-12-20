import { scan } from './links.js'

export async function readView(base, types, preferred) {
  const table = await base.getActiveTable()
  const view = await table.getActiveView()
  const [name, metadata, visible] = await Promise.all([
    view.getName(), view.getFieldMetaList(), view.getVisibleFieldIdList()
  ])
  const supported = [types.Text, types.Url, types.Formula, types.Lookup]
  const fields = metadata.filter(f => visible.includes(f.id) && supported.includes(f.type))
  const field = fields.find(f => f.id === preferred) || fields.find(f => f.type === types.Url) || fields[0]
  const result = field ? await scan(table, view.id, field.id) : {links:[], rows:0, skipped:0}
  return {table, viewId:view.id, name, fields, fieldId:field?.id, ...result}
}

export function sameBatch(a, b) {
  return a.table.id === b.table.id && a.viewId === b.viewId && a.fieldId === b.fieldId
    && a.links.length === b.links.length
    && a.links.every(({row,url}, i) => row === b.links[i].row && url === b.links[i].url)
}
