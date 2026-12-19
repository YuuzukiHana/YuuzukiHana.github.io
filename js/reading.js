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

  // Quiet GPU-composited reading progress hairline on article pages (zero layout reflow).
  const progressBar = document.getElementById('reading-progress')
  if (progressBar) {
    let rafId = 0
    const syncProgress = () => {
      rafId = 0
      const max = document.documentElement.scrollHeight - window.innerHeight
      const ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0
      progressBar.style.transform = `scaleX(${ratio})`
    }
    const onScroll = () => {
      if (!rafId) rafId = requestAnimationFrame(syncProgress)
    }
    syncProgress()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll, { passive: true })
  }

  // Keep Butterfly in charge of the saved preference and both theme controls.
  const darkmode = document.getElementById('darkmode')
  if (darkmode) {
    const toggle = document.createElement('button')
    toggle.id = 'theme-switch'
    toggle.type = 'button'
    toggle.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><path class="moon" d="M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z"/><g class="sun"><circle cx="12" cy="12" r="4"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3M4.2 4.2l2.1 2.1m11.4 11.4 2.1 2.1M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/></g></svg>'
    const sync = () => {
      toggle.title = darkmode.title
      toggle.setAttribute('aria-label', darkmode.title)
      toggle.setAttribute('aria-pressed', String(document.documentElement.dataset.theme === 'dark'))
    }
    toggle.addEventListener('click', () => darkmode.click())
    window.addEventListener('vesperluna-language', sync)
    new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    sync()
    document.querySelector('#nav #menus')?.before(toggle)
  }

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
      let countVal = 0
      for (const { item, title, url } of items) {
        const visible = !query || name.includes(query) || title.includes(query)
        item.hidden = !visible
        if (visible) {
          countVal++
          matches.add(url)
        }
      }
      details.hidden = countVal === 0
      if (query) details.open = countVal > 0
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
