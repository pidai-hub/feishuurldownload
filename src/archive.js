import zh from '../locales/zh.json' with { type: 'json' }
import { Zip, ZipPassThrough } from 'fflate'

const mimeTypes = {
  'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp', 'image/gif':'gif',
  'image/avif':'avif', 'image/bmp':'bmp', 'image/tiff':'tif', 'image/svg+xml':'svg',
  'video/mp4':'mp4', 'video/webm':'webm', 'audio/mpeg':'mp3', 'audio/wav':'wav',
  'application/pdf':'pdf', 'application/zip':'zip', 'application/json':'json',
  'text/plain':'txt', 'text/csv':'csv'
}

function timestamp() {
  const date = new Date()
  const fields = [date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds()]
  const [month, day, ...time] = fields.map(n => String(n).padStart(2, '0'))
  return date.getFullYear() + month + day + '_' + time.join('')
}

function extension(response, url, type) {
  const disposition = response.headers.get('Content-Disposition') || ''
  const name = disposition.match(/filename\*\s*=\s*([^;]+)/i)?.[1]
    || disposition.match(/filename\s*=\s*"?([^";]+)/i)?.[1]
  const path = new URL(response.headers.get('X-Final-URL') || response.url || url).pathname
  const suffix = s => s?.match(/\.([a-z0-9]{1,12})$/i)?.[1].toLowerCase()
  const ext = suffix(name) || suffix(path)
  if (!ext || /^(aspx?|php|jsp|cgi|do|bin)$/.test(ext)) return mimeTypes[type] || 'bin'
  return /^(exe|cmd|com|bat|msi|vbs|js|ps1|sh|scr|lnk|url|hta|html?)$/.test(ext) ? 'bin' : ext
}

async function download(url, local, signal, messages) {
  const request = new AbortController()
  const abort = () => request.abort()
  signal?.addEventListener('abort', abort)
  let timer
  const resetTimeout = () => {
    clearTimeout(timer)
    timer = setTimeout(() => request.abort(new DOMException(messages.timeout, 'TimeoutError')), 90000)
  }
  resetTimeout()
  try {
    return await fetchFile(url, local, request.signal, messages, resetTimeout)
  } catch (error) {
    throw request.signal.reason ?? error
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}

function httpReason(status, messages) {
  if (status === 204) return messages.blank
  if (status === 401 || status === 403) return messages.denied
  if (status === 404) return messages.missing
  if (status === 410) return messages.gone
  if (status === 408 || status === 504) return messages.timeout
  if (status === 429) return messages.rateLimit
  return status >= 500 ? messages.server : messages.unexpected
}

async function fetchFile(url, local, request, messages, resetTimeout) {
  const response = local
    ? await fetch('/api/file', {method:'POST', headers:{'X-Plugin':'url-zip'}, body:url, signal:request})
    : await fetch(url, {credentials:'omit', referrerPolicy:'no-referrer', signal:request})
  if (response.status !== 200) {
    await response.body?.cancel()
    throw new Error('HTTP ' + response.status + ' · ' + httpReason(response.status, messages))
  }
  if (!response.body) throw new Error(messages.blank)
  resetTimeout()
  const stream = response.body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      resetTimeout()
      controller.enqueue(chunk)
    }
  }))
  const file = await new Response(stream, {headers:response.headers}).blob()
  if (!file.size) throw new Error(messages.blank)
  const type = file.type.split(';')[0]
  const head = await file.slice(0, 512).text()
  if (type === 'text/html' || type === 'application/xhtml+xml' || /^\s*<(?:!doctype html|html|head|body)\b/i.test(head)) {
    throw new Error(messages.html)
  }
  if (/^\s*(?:<\?xml[^>]*\?>\s*)?<Error>\s*<Code>\s*NoSuchKey\s*<\/Code>/.test(head)) {
    throw new Error(messages.missing)
  }
  return {file, ext: extension(response, url, type)}
}

export async function makeArchive(links, {local, signal, onProgress, messages = zh}) {
  const parts = [], failures = []
  const zip = new Zip((error, chunk) => {
    if (error) throw error
    parts.push(new Blob([chunk]))
  })
  let size = 0
  for (const [index, {row, url}] of links.entries()) {
    signal?.throwIfAborted()
    const done = index + 1
    let result
    try {
      result = await download(url, local, signal, messages)
    } catch (error) {
      signal?.throwIfAborted()
      const reason = error.name === 'TimeoutError' ? messages.timeout
        : error instanceof TypeError ? messages.network : error.message
      failures.push({row, url, reason})
    }
    if (result) {
      const {file, ext} = result
      // 预留 ZIP32 的文件头和目录空间，避免生成损坏的压缩包。
      size += file.size + 256
      if (size >= 2 ** 32 - 22 || done - failures.length >= 65535) {
        throw new Error(messages.large)
      }
      const entry = new ZipPassThrough(timestamp() + '_' + String(done).padStart(3, '0') + '.' + ext)
      zip.add(entry)
      const chunkSize = 1024 * 1024
      for (let offset = 0; offset < file.size; offset += chunkSize) {
        signal?.throwIfAborted()
        const bytes = await file.slice(offset, offset + chunkSize).arrayBuffer()
        entry.push(new Uint8Array(bytes), offset + chunkSize >= file.size)
      }
    }
    onProgress?.({done, failed: failures.length})
  }
  signal?.throwIfAborted()
  zip.end()
  const blob = size ? new Blob(parts, {type:'application/zip'}) : null
  return {blob, name: messages.zipName + '_' + timestamp() + '.zip', failures}
}
