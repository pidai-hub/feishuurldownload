function valid(url) {
  if (!/^https?:\/\/[^/?#]/i.test(url) || /[\s\\|<>"\x00-\x1f]|%(?![a-f\d]{2})/i.test(url)) return false
  try {
    const parsed = new URL(url)
    return !parsed.username && !parsed.password
  } catch {
    return false
  }
}

function trimLink(value) {
  return value.replace(/^[\s\u200b]+|[\s\u200b]+$/g, '')
}

export function linksIn(cell) {
  if (Array.isArray(cell)) return cell.flatMap(linksIn)
  if (typeof cell?.link === 'string') {
    const url = trimLink(cell.link)
    return valid(url) ? [url] : []
  }
  const text = typeof cell === 'string' ? cell : cell?.type === 'text' ? cell.text : ''
  if (!text) return []
  const found = text.match(/\bhttps?:\/\/[^\s<>"“”‘’。，；、！【】]+/gi) || []
  return found.map(value => {
    value = trimLink(value)
    let url = value.includes('?') ? value : value.replace(/[.,;'!]+$/, '')
    if (url.endsWith('）') && !url.includes('（')) url = url.slice(0, -1)
    if (url.endsWith(')') && !url.includes('(')) url = url.slice(0, -1)
    return url
  }).filter(valid)
}

export async function scan(table, viewId, fieldId) {
  if (!viewId || !fieldId) throw new Error('请选择当前视图中的字段')
  let rows = 0, skipped = 0, pageToken
  const links = []
  for (;;) {
    const page = await table.getRecordsByPage({viewId, pageSize: 200, pageToken})
    for (const record of page.records) {
      rows++
      const urls = linksIn(record.fields[fieldId])
      if (!urls.length) skipped++
      for (const url of urls) links.push({row: rows, url})
    }
    if (!page.hasMore) break
    if (page.pageToken == null || page.pageToken === pageToken) throw new Error('读取记录不完整，请刷新重试')
    pageToken = page.pageToken
  }
  return {rows, skipped, links}
}
