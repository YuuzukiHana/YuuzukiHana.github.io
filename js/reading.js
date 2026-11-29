(() => {
  const searchTrigger = document.querySelector('#search-button > .search')
  if (searchTrigger) {
    searchTrigger.setAttribute('role', 'button')
    searchTrigger.tabIndex = 0
    searchTrigger.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      searchTrigger.click()
    })
    document.querySelector('.search-close-button')?.setAttribute('aria-label', '关闭搜索')
  }

  const catalogue = document.getElementById('catalogue')
  if (!catalogue) return

  const search = catalogue.querySelector('.catalogue-search')
  const input = search.querySelector('input')
  const status = catalogue.querySelector('[role="status"]')
  const normalize = text => text.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, '')
  const shelves = Array.from(catalogue.querySelectorAll('details'), details => ({
    details,
    name: normalize(details.querySelector('summary span').textContent),
    items: Array.from(details.querySelectorAll('li'), item => ({
      item,
      title: normalize(item.textContent + ' ' + (item.dataset.keywords || '')),
      url: item.querySelector('a').getAttribute('href')
    }))
  }))
  let openBeforeSearch

  function filter() {
    const query = normalize(input.value)
    if (query && !openBeforeSearch) {
      openBeforeSearch = new Set(shelves.filter(shelf => shelf.details.open).map(shelf => shelf.details))
    }
    const matches = new Set()
    for (const { details, name, items } of shelves) {
      let count = 0
      for (const { item, title, url } of items) {
        const visible = !query || name.includes(query) || title.includes(query)
        item.hidden = !visible
        if (visible) {
          count++
          matches.add(url)
        }
      }
      details.hidden = count === 0
      if (query) details.open = count > 0
      else if (openBeforeSearch) details.open = openBeforeSearch.has(details)
    }
    if (!query) openBeforeSearch = null
    status.textContent = query ? (matches.size ? '找到 ' + matches.size + ' 篇' : '没有找到对应篇目') : ''
  }

  input.addEventListener('input', filter)
  search.hidden = false
  if (input.value) filter()
})()
