'use strict'

function architectureEntry(sha, subject, files) {
  const milestones = {
    '07d3161': '初始化博客发布仓库',
    '7781942': '搭建首页与按日期浏览的归档页',
    '0e55a33': '切换至 Butterfly 主题，启用自定义样式',
    '7d066db': '建立分类与标签索引，接入密码阅读',
    'b00fee9': '生成站内搜索索引，新增关于页面',
    '5d6d279': '改进导航、站内搜索与图片加载，加入 404 页面',
    '1ace05f': '使用 remark 与 rehype 渲染 Markdown，接入 KaTeX 数学公式',
    '4743b59': '首页书目支持按分类与篇名筛选',
    'ee7933d': '导航标记当前栏目，搜索框支持辅助技术识别',
    'e6e82a6': '加入中文、日文、英文和法文界面切换',
    '2ace9ca': '加入自动同步的更新日志模块'
  }
  if (milestones[sha.slice(0, 7)]) return milestones[sha.slice(0, 7)]
  const explicit = /^(?:架构|arch)(?:\([^)]*\))?\s*[:：]\s*(.+)$/i.exec(subject)
  if (explicit) return explicit[1]

  // Generated posts, archives, search indexes and images change on ordinary
  // content releases. Only structural routes and executable modules qualify.
  const actions = { A: '新增', D: '移除' }
  const entries = []
  for (const { status, path } of files) {
    if (!actions[status]) continue
    const route = /^([a-z][a-z0-9-]*)\/index\.html$/.exec(path)
    if (route && !['posts', 'page'].includes(route[1])) {
      entries.push(actions[status] + '独立栏目 /' + route[1] + '/')
      continue
    }
    const script = /^(?:js|lib)\/(.+)\.js$/.exec(path)
    if (script) entries.push(actions[status] + ' ' + script[1] + ' 脚本模块')
  }
  return entries.join('；')
}

if (typeof module !== 'undefined' && module.exports) module.exports = architectureEntry
