import { bitable, FieldType } from '@lark-base-open/js-sdk'
import { version } from '../package.json'
import { readView, sameBatch } from './view.js'
import { makeArchive } from './archive.js'
import { createPicker } from './picker.js'
import zh from '../locales/zh.json'
import en from '../locales/en.json'
import ja from '../locales/ja.json'

const el = id => document.getElementById(id)
const local = !!document.querySelector('meta[name="local-download"]')
const picker = createPicker(el('field'), el('options'), id => refresh(id))
let messages, current, preferred, controller, timer
let revision = 0, listeners = [], pending = false
const t = (key, args) => messages[key].replace(/\{(\w+)\}/g, (_, key) => args[key])

function language(code) {
  const lang = code.startsWith('zh') ? 'zh' : code.startsWith('ja') ? 'ja' : 'en'
  messages = {zh, ja, en}[lang]
  document.documentElement.lang = lang
  document.title = t('title')
  for (const node of document.querySelectorAll('[data-i]')) node.textContent = t(node.dataset.i)
  el('refresh').title = t('refresh')
  el('refresh').setAttribute('aria-label', t('refresh'))
}

function status(title, detail = '', notice = '') {
  el('status').textContent = title
  el('detail').textContent = detail
  el('notice').textContent = notice
  el('notice').hidden = !notice
}

function preview(items, offset = 0) {
  const list = el('preview')
  if (!offset) {
    list.replaceChildren()
    list.scrollTop = 0
  }
  const rows = items.slice(offset, offset + 50).map(({row, url, reason}) => {
    const item = document.createElement('li')
    const line = document.createElement('div')
    line.className = 'line'
    const number = document.createElement('span')
    number.textContent = t('row', {n:row})
    const link = document.createElement('span')
    link.className = 'url'
    const {host, pathname} = new URL(url)
    link.textContent = link.title = host + pathname
    line.append(number, link)
    item.append(line)
    if (reason) {
      const error = document.createElement('p')
      error.textContent = reason
      item.className = 'issue'
      item.append(error)
    }
    return item
  })
  list.append(...rows)
  const next = offset + rows.length
  list.onscroll = next >= items.length ? null : () => {
    if (list.scrollTop + list.clientHeight >= list.scrollHeight - 100) preview(items, next)
  }
}

function schedule() {
  clearTimeout(timer)
  revision++
  if (controller) {
    pending = true
    return
  }
  el('action').disabled = true
  timer = setTimeout(() => refresh(), 350)
}

function watch(table) {
  if (current?.table.id === table.id) return
  for (const off of listeners) off()
  listeners = ['onRecordAdd', 'onRecordModify', 'onRecordDelete', 'onFieldAdd', 'onFieldModify', 'onFieldDelete']
    .map(event => table[event](schedule))
}

function show(batch, changed) {
  watch(batch.table)
  current = batch
  preferred = batch.fieldId
  el('settings').hidden = el('footer').hidden = false
  el('view').textContent = el('view').title = batch.name
  picker(batch.fields, batch.fieldId, t('select'))
  const n = batch.links.length
  const detail = t('skip', {all:batch.rows, n:batch.skipped})
  if (!batch.fieldId) status(t('empty'), '', t('emptyHint'))
  else if (!n) status(t('noLinks'), detail, t('tip'))
  else status(t('count', {n}), detail, changed ? t('changed') : '')
  preview(batch.links)
  el('actionText').textContent = t('download')
  el('action').disabled = !n
}

function resetSave() {
  const save = el('save')
  if (save.href) URL.revokeObjectURL(save.href)
  save.removeAttribute('href')
  save.hidden = true
}

async function download(links) {
  const n = links.length
  controller = new AbortController()
  const button = el('action')
  const progress = el('progress')
  const onProgress = ({done, failed}) => {
    progress.value = done
    status(t('progress', {done, n}), failed ? t('failed', {n:failed}) : '')
  }
  resetSave()
  progress.max = n
  progress.hidden = false
  onProgress({done:0, failed:0})
  button.classList.add('busy')
  el('field').disabled = el('refresh').disabled = true
  el('actionText').textContent = t('cancel')
  try {
    const {blob, name, failures} = await makeArchive(links, {local, messages, signal:controller.signal, onProgress})
    const skipped = failures.length
    const title = blob ? t('result', {n:n - skipped}) : t('allSkipped', {n})
    const detail = blob && skipped ? t('failed', {n:skipped}) : ''
    const unreadable = failures.some(item => item.reason === messages.network)
    status(title, detail, unreadable ? t(local ? 'localHint' : 'networkHint') : '')
    preview(skipped ? failures : links)
    if (blob) {
      const save = el('save')
      save.href = URL.createObjectURL(blob)
      save.download = name
      save.hidden = false
      save.click()
    }
  } catch (error) {
    status(controller.signal.aborted ? t('stopped') : error.message === t('large') ? t('large') : t('zipFail'))
  } finally {
    controller = null
    progress.hidden = true
    el('field').disabled = el('refresh').disabled = false
    button.classList.remove('busy')
    el('actionText').textContent = t('retry')
    if (pending) {
      pending = false
      refresh()
    }
  }
}

async function refresh(fieldId = preferred, start = false) {
  if (controller) return
  clearTimeout(timer)
  preferred = fieldId
  const id = ++revision
  el('action').disabled = true
  status(t('loading'))
  try {
    const batch = await readView(bitable.base, FieldType, fieldId)
    if (id !== revision) return
    const changed = !current || !sameBatch(current, batch)
    show(batch, changed && start)
    if (start && !changed && batch.links.length) await download(batch.links)
  } catch {
    if (id !== revision) return
    el('action').disabled = true
    preview([])
    status(t('error'))
  }
}

async function init() {
  el('version').textContent = 'v' + version
  language(navigator.language)
  el('refresh').onclick = () => location.reload()
  el('action').onclick = () => controller ? controller.abort() : refresh(current.fieldId, true)
  status(t('loading'))
  if (window.self === window.top) {
    status(t('offline'), local ? t('local') : '', t('guide') + ' ' + location.origin + location.pathname)
    return
  }
  const wait = setTimeout(() => status(t('offline'), '', t('guide')), 10000)
  try {
    const {base, bridge} = bitable
    const [lang, theme] = await Promise.all([bridge.getLanguage(), bridge.getTheme()])
    language(lang)
    document.documentElement.dataset.theme = theme
    bridge.onThemeChange(({data}) => { document.documentElement.dataset.theme = data.theme })
    base.onSelectionChange(({data}) => {
      if (data.tableId !== current?.table.id || data.viewId !== current?.viewId) schedule()
    })
    el('refresh').onclick = () => refresh()
    await refresh()
  } catch {
    status(t('error'))
  } finally {
    clearTimeout(wait)
  }
}

init()
