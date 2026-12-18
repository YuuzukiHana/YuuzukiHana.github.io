(() => {
  'use strict'

  const bar = document.querySelector('[data-novel-language-bar]')
  if (!bar) return
  const select = bar.querySelector('.novel-language-select')
  if (!select) return

  const storageKey = 'vesperluna.novelLanguage'
  const options = Array.from(select.options, option => option.value)
  const defaultLanguage = bar.dataset.defaultLanguage || options[0]
  let language = defaultLanguage
  try {
    const saved = localStorage.getItem(storageKey)
    if (options.includes(saved)) language = saved
  } catch {}
  select.value = language

  let activeHeadings = []
  let tocLinksMap = new Map()
  let lastActiveId = ''

  function decode(value) {
    try { return decodeURI(value) } catch { return value }
  }

  function tocOffset() {
    const size = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bar'))
    return (Number.isFinite(size) ? size : 80) + 18
  }

  function setActiveToc(id) {
    const decoded = decode(id)
    if (decoded === lastActiveId) return
    if (lastActiveId && tocLinksMap.has(lastActiveId)) {
      tocLinksMap.get(lastActiveId).classList.remove('active')
    }
    lastActiveId = decoded
    if (decoded && tocLinksMap.has(decoded)) {
      tocLinksMap.get(decoded).classList.add('active')
    }
  }

  // Binary search on active headings avoids full O(N) layout scans on huge novels.
  function updateTocHighlight() {
    if (!activeHeadings.length || !tocLinksMap.size) return
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
      setActiveToc(activeHeadings[activeHeadings.length - 1].id)
      return
    }
    const top = tocOffset()
    let lo = 0
    let hi = activeHeadings.length - 1
    let idx = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (activeHeadings[mid].getBoundingClientRect().top <= top) {
        idx = mid
        lo = mid + 1
      } else {
        hi = mid - 1
      }
    }
    setActiveToc(idx >= 0 ? activeHeadings[idx].id : '')
  }

  let frame = 0
  function scheduleTocHighlight() {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      updateTocHighlight()
    })
  }
  window.addEventListener('scroll', scheduleTocHighlight, { passive: true })
  window.addEventListener('resize', scheduleTocHighlight, { passive: true })

  function updateToc(root, nextLanguage) {
    const toc = document.querySelector('#card-toc .toc-content')
    if (!toc) return
    const template = Array.from(root.querySelectorAll('template[data-novel-toc]'))
      .find(item => item.dataset.novelToc === nextLanguage)
    if (!template) return
    toc.innerHTML = template.innerHTML
    toc.dataset.novelToc = nextLanguage
    tocLinksMap = new Map()
    lastActiveId = ''
    for (const link of toc.querySelectorAll('.toc-link')) {
      const href = link.getAttribute('href') || ''
      const key = decode(href.replace(/^#/, ''))
      if (key) tocLinksMap.set(key, link)
    }
  }

  // Lazily hydrate inert <template data-novel-body="..."> only when selected.
  function hydrateLanguage(root, section) {
    if (section.childElementCount > 0) return
    const lang = section.dataset.novelLanguage
    const tpl = Array.from(root.querySelectorAll('template[data-novel-body]'))
      .find(item => item.dataset.novelBody === lang)
    if (!tpl) return
    section.append(tpl.content.cloneNode(true))
    tpl.remove()
  }

  function sync() {
    const root = document.querySelector('.novel-language')
    if (!root) return
    const sections = Array.from(root.querySelectorAll('.novel-version'))
    if (!sections.length) return

    const active = sections.find(section => section.dataset.novelLanguage === language) ||
      sections.find(section => section.dataset.novelLanguage === defaultLanguage) ||
      sections[0]
    language = active.dataset.novelLanguage
    hydrateLanguage(root, active)
    for (const section of sections) section.hidden = section !== active
    select.value = language

    activeHeadings = Array.from(active.querySelectorAll('h1,h2,h3,h4,h5,h6'))
      .filter(heading => heading.id)
    updateToc(root, language)
    updateTocHighlight()
    // Let Butterfly initialise its TOC helpers once the prose is readable, even
    // if a restored password decrypted the page before its own listeners ran.
    document.getElementById('hexo-blog-encrypt')?.classList.remove('hbe-container')
  }

  select.addEventListener('change', () => {
    if (!options.includes(select.value)) return
    language = select.value
    try { localStorage.setItem(storageKey, language) } catch {}
    sync()
  })

  window.addEventListener('hexo-blog-decrypt', sync)
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', sync, { once: true })
  } else {
    sync()
  }
})()
