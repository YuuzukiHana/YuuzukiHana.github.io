// A build already contains its prior history. Include subsequent deployments
// (including the one that published this page) when the public API is available.
;(async () => {
  const root = document.querySelector('#change-days')
  if (!root) return
  const repo = 'YuuzukiHana/YuuzukiHana.github.io'
  const changes = []
  let branch = 'main'
  for (;;) {
    const response = await fetch('https://api.github.com/repos/' + repo + '/commits?per_page=100&sha=' + branch)
    if (!response.ok) return
    const batch = await response.json()
    const stop = batch.findIndex(entry => entry.sha === root.dataset.head)
    changes.push(...(stop < 0 ? batch : batch.slice(0, stop)))
    if (stop >= 0) break
    if (batch.length < 100 || !batch.at(-1).parents.length) return
    branch = batch.at(-1).parents[0].sha
  }
  for (const { sha, commit } of changes.reverse()) {
    const subject = commit.message.split('\n')[0]
    let title = architectureEntry(sha, subject, [])
    if (!title) {
      const detail = await fetch('https://api.github.com/repos/' + repo + '/commits/' + sha)
      if (!detail.ok) continue
      const { files } = await detail.json()
      const codes = { added: 'A', removed: 'D' }
      title = architectureEntry(sha, subject, files.map(file => ({
        path: file.filename, status: codes[file.status]
      })))
    }
    if (!title) continue
    const date = new Date(Date.parse(commit.committer.date) + 8 * 3600000).toISOString()
    const day = date.slice(0, 10)
    let section = root.querySelector('[data-day="' + day + '"]')
    if (!section) {
      section = document.createElement('section')
      section.dataset.day = day
      const heading = document.createElement('h2')
      heading.textContent = day
      section.append(heading, document.createElement('ul'))
      root.prepend(section)
    }
    const item = document.createElement('li')
    const link = document.createElement('a')
    link.href = 'https://github.com/' + repo + '/commit/' + sha
    link.textContent = date.slice(11, 16)
    item.append(link, '　' + title)
    section.querySelector('ul').prepend(item)
  }
})().catch(() => { /* The build-time history stays available offline. */ })
