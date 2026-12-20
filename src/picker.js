export function createPicker(button, list, onChange) {
  let options = [], active = 0, selected = -1
  function close() {
    list.hidden = true
    button.setAttribute('aria-expanded', 'false')
    button.removeAttribute('aria-activedescendant')
  }
  function move(index) {
    if (!options.length) return
    active = Math.max(0, Math.min(index, options.length - 1))
    list.hidden = false
    button.setAttribute('aria-expanded', 'true')
    for (const option of list.children) option.classList.remove('highlight')
    const item = list.children[active]
    item.classList.add('highlight')
    button.setAttribute('aria-activedescendant', item.id)
    item.scrollIntoView({block:'nearest'})
  }
  function choose(index) {
    close()
    button.focus()
    onChange(options[index].id)
  }
  button.onclick = () => list.hidden ? move(selected) : close()
  button.onkeydown = event => {
    const key = event.key
    if (key === 'Escape' || key === 'Tab') return close()
    if (list.hidden && ['Enter',' '].includes(key)) return
    if (!['ArrowDown','ArrowUp','Home','End','Enter',' '].includes(key)) return
    event.preventDefault()
    if (key === 'Enter' || key === ' ') return choose(active)
    if (key === 'Home') return move(0)
    if (key === 'End') return move(options.length - 1)
    move(list.hidden ? selected : active + (key === 'ArrowDown' ? 1 : -1))
  }
  document.addEventListener('pointerdown', event => {
    if (!button.parentElement.contains(event.target)) close()
  })
  return (fields, id, placeholder) => {
    close()
    options = fields
    selected = fields.findIndex(field => field.id === id)
    button.firstElementChild.textContent = fields[selected]?.name || placeholder
    button.disabled = !fields.length
    list.replaceChildren(...fields.map((field, index) => {
      const option = document.createElement('li')
      option.id = 'field-' + index
      option.setAttribute('role','option')
      option.setAttribute('aria-selected', String(index === selected))
      option.title = option.textContent = field.name
      option.onclick = () => choose(index)
      return option
    }))
  }
}
