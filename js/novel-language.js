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

  function decode(value) {
    try { return decodeURI(value) } catch { return value }
  }

  function tocOffset() {
    const size = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bar'))
    return (Number.isFinite(size) ? size : 80) + 18
  }

  // Keep the chapter outline in step with the language shown in the article.
  function updateTocHighlight() {
    const links = document.querySelectorAll('#card-toc .toc-content .toc-link')
    if (!activeHeadings.length || !links.length) return

    let current = ''
    const top = tocOffset()
    for (const heading of activeHeadings) {
      if (heading.getBoundingClientRect().top > top) break
      current = heading.id
    }
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
      current = activeHeadings[activeHeadings.length - 1].id
    }
    const currentId = decode(current)
    for (const link of links) {
      const href = link.getAttribute('href') || ''
      link.classList.toggle('active', Boolean(current) && decode(href.replace(/^#/, '')) === currentId)
    }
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
  window.addEventListener('resize', scheduleTocHighlight)

  function updateToc(root, nextLanguage) {
    const toc = document.querySelector('#card-toc .toc-content')
    if (!toc) return
    const template = Array.from(root.querySelectorAll('template[data-novel-toc]'))
      .find(item => item.dataset.novelToc === nextLanguage)
    if (!template) return
    toc.innerHTML = template.innerHTML
    toc.dataset.novelToc = nextLanguage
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
