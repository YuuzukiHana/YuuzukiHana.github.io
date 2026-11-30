(() => {
  const { translate, count } = window.vesperLanguage
  const menu = document.querySelectorAll('#nav .menus_item > a')
  function markCurrentPage() {
    for (const link of menu) {
      const section = link.pathname !== '/' && location.pathname.startsWith(link.pathname)
      const home = link.pathname === '/' && document.getElementById('reading-home')
      const catalogue = location.hash === '#catalogue'
      if (section || (home && (link.hash === '#catalogue') === catalogue)) {
        link.setAttribute('aria-current', link.hash ? 'location' : 'page')
      } else {
        link.removeAttribute('aria-current')
      }
    }
  }
  markCurrentPage()
  window.addEventListener('hashchange', markCurrentPage)

  const searchTrigger = document.querySelector('#search-button > .search')
  if (searchTrigger) {
    searchTrigger.setAttribute('role', 'button')
    searchTrigger.setAttribute('aria-haspopup', 'dialog')
    searchTrigger.tabIndex = 0
    searchTrigger.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      searchTrigger.click()
    })
    document.querySelector('.search-close-button')?.setAttribute('aria-label', translate('关闭搜索'))
    const dialog = document.querySelector('#local-search .search-dialog')
    if (dialog) {
      dialog.setAttribute('role', 'dialog')
      dialog.setAttribute('aria-label', translate('搜索文章'))
      dialog.querySelector('input').setAttribute('aria-label', translate('搜索文章'))
    }
  }

  function prepareReadingTools() {
    const lock = document.querySelector('#hexo-blog-encrypt .hbe-button')
    if (lock) {
      lock.textContent = translate('重新锁定')
      // Butterfly skips chapter navigation while this marker is present.
      lock.closest('#hexo-blog-encrypt').classList.remove('hbe-container')
    }
    const toc = document.querySelector('#card-toc .toc-content')
    if (!toc?.querySelector('.toc-child') || document.getElementById('hbePass') || document.querySelector('.toc-toggle')) return

    const toggle = document.createElement('button')
    toggle.type = 'button'
    toggle.className = 'toc-toggle'
    toc.id = 'chapter-outline'
    toggle.setAttribute('aria-controls', toc.id)
    function updateLabel() {
      const expanded = toc.classList.contains('is-expand')
      toggle.setAttribute('aria-expanded', String(expanded))
      toggle.textContent = translate(expanded ? '收起分节' : '展开全部')
    }
    toggle.addEventListener('click', () => {
      toc.classList.toggle('is-expand')
      updateLabel()
    })
    updateLabel()
    window.addEventListener('vesperluna-language', updateLabel)
    document.querySelector('#card-toc .item-headline').append(toggle)
  }
  prepareReadingTools()
  window.addEventListener('vesperluna-language', prepareReadingTools)
  window.addEventListener('hexo-blog-decrypt', prepareReadingTools, { capture: true })

  const catalogue = document.getElementById('catalogue')
  if (!catalogue) return

  const excerpts = document.getElementById('show-excerpts')
  if (excerpts) {
    try {
      excerpts.checked = localStorage.getItem('vesperluna.showExcerpts') === 'yes'
    } catch {}
    excerpts.addEventListener('change', () => {
      try { localStorage.setItem('vesperluna.showExcerpts', excerpts.checked ? 'yes' : 'no') } catch {}
    })
  }

  const search = catalogue.querySelector('.catalogue-search')
  const input = search.querySelector('input')
  const status = catalogue.querySelector('[role="status"]')
  const normalize = text => text.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, '')
  const shelves = Array.from(catalogue.querySelectorAll('details'), details => ({
    details,
    heading: details.querySelector('summary span'),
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
    for (const { details, heading, items } of shelves) {
      const name = normalize(heading.textContent)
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
    status.textContent = query ? (matches.size ? count(matches.size, true) : translate('没有找到对应篇目')) : ''
  }

  input.addEventListener('input', filter)
  window.addEventListener('vesperluna-language', filter)
  search.hidden = false
  if (input.value) filter()
})()
