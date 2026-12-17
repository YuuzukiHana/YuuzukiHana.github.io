(() => {
  const languages = { 'zh-CN': '中文', ja: '日本語', en: 'English', fr: 'Français' }
  const messages = {
    "渴求得到之物": ["切望するもの","What you yearn for","L’objet de ton désir"],
    "戻るはしない日々へ": ["戻るはしない日々へ","To the days that will never return","Aux jours qui ne reviendront pas"],
    "始まりの日、終わりの日": ["始まりの日、終わりの日","The first day, the last day","Le premier jour, le dernier jour"],
    "彩葉彩葉輝夜": ["彩葉彩葉輝夜","Iroha Iroha Kaguya","Iroha Iroha Kaguya"],
    "「她」的名字": ["「彼女」の名前","“Her” name","« Son » nom"],
    "头像": ["アバター","Avatar","Avatar"],
    "封面": ["表紙","Cover","Couverture"],
    "上一篇封面": ["前の記事の表紙","Previous post cover","Couverture de l’article précédent"],
    "下一篇封面": ["次の記事の表紙","Next post cover","Couverture de l’article suivant"],
    "密码有误，请重试。": ["パスワードが違います。もう一度入力してください。","Incorrect password. Please try again.","Mot de passe incorrect. Veuillez réessayer."],
    "内容校验失败，仍可继续阅读。": ["内容を検証できませんでしたが、閲覧は続けられます。","Content verification failed. You can still continue reading.","La vérification du contenu a échoué. Vous pouvez poursuivre votre lecture."],
    "首页": ["ホーム","Home","Accueil"],
    "书目": ["書目","Catalogue","Catalogue"],
    "归档": ["アーカイブ","Archives","Archives"],
    "标签": ["タグ","Tags","Étiquettes"],
    "分类": ["カテゴリー","Categories","Catégories"],
    "更新日志": ["更新履歴","Changelog","Mises à jour"],
    "关于": ["紹介","About","À propos"],
    "搜索": ["検索","Search","Recherche"],
    "语言": ["言語","Language","Langue"],
    "正文语言": ["本文の言語","Text language","Langue du texte"],
    "文章": ["記事","Posts","Articles"],
    "置顶作品": ["注目の作品","Featured works","Œuvres à la une"],
    "实用组件": ["ツール","Tools","Outils"],
    "安装与使用": ["導入と使い方","Setup and usage","Installation et utilisation"],
    "下载 ZIP": ["ZIP をダウンロード","Download ZIP","Télécharger le ZIP"],
    "下载 Windows 版（ZIP）": ["Windows 版をダウンロード（ZIP）","Download for Windows (ZIP)","Télécharger pour Windows (ZIP)"],
    "在 GitHub 查看源码": ["GitHub でソースを見る","View source on GitHub","Voir le code sur GitHub"],
    "分类书目": ["分類別書目","Catalogue by category","Catalogue par catégorie"],
    "输入篇名或栏目…": ["作品名・カテゴリーを入力…","Enter a title or category…","Saisir un titre ou une catégorie…"],
    "按篇名或栏目筛选书目": ["作品名・カテゴリーで絞り込み","Filter by title or category","Filtrer par titre ou catégorie"],
    "最近发表": ["最近の投稿","Recent posts","Articles récents"],
    "往期文章": ["過去の投稿","Earlier posts","Articles précédents"],
    "显示摘要": ["概要を表示","Show excerpts","Afficher les extraits"],
    "密码阅读": ["パスワードが必要","Password required","Mot de passe requis"],
    "没有找到对应篇目": ["該当する作品がありません","No matching titles","Aucun titre correspondant"],
    "搜索文章": ["記事を検索","Search posts","Rechercher des articles"],
    "关闭搜索": ["検索を閉じる","Close search","Fermer la recherche"],
    "数据加载中": ["読み込み中","Loading search index","Chargement de l’index"],
    "文章索引": ["記事索引","Post index","Index des articles"],
    "全部文章": ["すべての記事","All posts","Tous les articles"],
    "浏览量:": ["閲覧数：","Views:","Vues :"],
    "发表于": ["投稿日","Published","Publié le"],
    "更新于": ["更新日","Updated","Mis à jour le"],
    "返回首页": ["ホームに戻る","Back to home","Retour à l’accueil"],
    "文章作者:": ["著者：","Author:","Auteur :"],
    "文章链接:": ["記事のリンク：","Post link:","Lien de l’article :"],
    "版权声明:": ["著作権表示：","Copyright:","Droits d’auteur :"],
    "本博客所有文章除特别声明外，均采用": ["特記のない限り、当ブログの記事には","Unless otherwise stated, all posts are licensed under","Sauf mention contraire, les articles sont publiés sous licence"],
    "许可协议。转载请注明来源": ["が適用されます。転載時は出典を明記してください：",". When republishing, please credit",". Pour toute republication, veuillez citer"],
    "！": ["。",".","."],
    "上一篇": ["前の記事","Previous post","Article précédent"],
    "下一篇": ["次の記事","Next post","Article suivant"],
    "相关推荐": ["関連記事","Related posts","Articles associés"],
    "最新文章": ["最新記事","Latest posts","Derniers articles"],
    "目录": ["目次","Contents","Sommaire"],
    "框架": ["フレームワーク","Framework","Générateur"],
    "主题": ["テーマ","Theme","Thème"],
    "日间和夜间模式切换": ["ライト・ダークモード切替","Switch light or dark mode","Changer le mode clair ou sombre"],
    "设置": ["設定","Settings","Paramètres"],
    "回到顶部": ["先頭に戻る","Back to top","Haut de page"],
    "阅读模式": ["閲覧モード","Reading mode","Mode lecture"],
    "单栏和双栏切换": ["段組みを切り替える","Toggle sidebar","Afficher ou masquer la barre latérale"],
    "找不到这一页": ["ページが見つかりません","Page not found","Page introuvable"],
    "页面未找到": ["ページが見つかりません","Page not found","Page introuvable"],
    "重新锁定": ["再ロック","Lock again","Verrouiller à nouveau"],
    "收起分节": ["節を折りたたむ","Collapse sections","Replier les sections"],
    "展开全部": ["すべて展開","Expand all","Tout déplier"],
    "未分类": ["未分類","Uncategorised","Sans catégorie"],
    "日记": ["日記","Diary","Journal"],
    "随笔": ["随筆","Essays","Essais"],
    "小说": ["小説","Fiction","Fiction"],
    "曲": ["楽曲","Music","Musique"],
    "花谱": ["花譜","KAF","KAF"],
    "半夏": ["半夏","Banxia","Banxia"],
    "百合": ["百合","Yuri","Yuri"],
    "电波": ["電波","Denpa","Denpa"],
    "黑柿子": ["黒柿","Black Persimmon","Kaki noir"],
    "少女": ["少女","Girls","Jeunes filles"],
    "神崎伊织": ["カンザキイオリ","Iori Kanzaki","Iori Kanzaki"],
    "术力口": ["ボカロ","Vocaloid","Vocaloid"],
    "知乎": ["知乎","Zhihu","Zhihu"],
    "About Yuuzuki": ["夕月について","About Yuuzuki","À propos de Yuuzuki"],
    "关于 VesperLuna": ["VesperLuna について","About VesperLuna","À propos de VesperLuna"],
    "夕月 黄昏之月": ["夕月、黄昏の月","The evening moon, the moon at dusk","La lune du soir, la lune du crépuscule"],
    "记录着朦胧之中少年的回忆 挣扎与不可解的未来": ["霞の中に、少年の記憶と葛藤、そして読み解けない未来を綴る","Through the haze, I write of a boy’s memories, his struggles and a future he cannot understand.","Dans la brume, je consigne les souvenirs d’un garçon, ses luttes et un avenir qu’il ne parvient pas à comprendre."],
    "关于 Yuuzuki Hanashiro": ["花城夕月について","About Yuuzuki Hanashiro","À propos de Yuuzuki Hanashiro"],
    "意识流，偶尔会有点电波，幼稚的，逃避的，不真实的自我": ["意識の流れ、ときどき少し電波。幼くて、逃げてばかりの、現実味のない自分","A stream of consciousness, sometimes on an odd wavelength. An immature, evasive, unreal self.","Un flux de conscience, parfois sur une drôle de fréquence. Un moi immature, fuyant, irréel."],
    "夕月はひたすら遥かなり": ["夕月はひたすら遥かなり","The evening moon is ever distant","La lune du soir demeure lointaine"],
    "それはただしき定めべし": ["それはただしき定めべし","Such must be its rightful fate","Tel doit être son destin"],
    "「幸せになりたい": ["「幸せになりたい","“I want to be happy.","« Je voudrais être heureux."],
    "深く息を吸いたい」　　　ーー泥虫　カンザキイオリ": ["深く息を吸いたい」　　　ーー泥虫　カンザキイオリ","I want to take a deep breath.” — “Doromushi”, Iori Kanzaki","Je voudrais respirer à pleins poumons. » — « Doromushi », Iori Kanzaki"],
    "共找到 ${hits} 篇文章": ["${hits} 件の記事が見つかりました","Posts found: ${hits}","Articles trouvés : ${hits}"],
    "未找到符合您查询的内容：${query}": ["「${query}」に一致する記事はありません","No results for “${query}”","Aucun résultat pour « ${query} »"],
    "复制成功": ["コピーしました","Copied","Copié"],
    "复制失败": ["コピーできませんでした","Copy failed","Échec de la copie"],
    "浏览器不支持": ["非対応のブラウザーです","Browser unsupported","Navigateur non compatible"],
    "加载更多": ["さらに読み込む","Load more","Afficher la suite"]
  }
  const storeKey = 'vesperluna.language'
  let language = 'zh-CN'
  try {
    const saved = localStorage.getItem(storeKey)
    if (Object.hasOwn(languages, saved)) language = saved
  } catch {}

  function translate(key) {
    if (key === 'Oh, this is an invalid password. Check and try again, please.') key = '密码有误，请重试。'
    if (key === 'OOPS, these decrypted content may changed, but you can still have a look.') key = '内容校验失败，仍可继续阅读。'
    if (language === 'zh-CN') {
      const chinese = { 'About Yuuzuki': '关于夕月', '戻るはしない日々へ': '致一去不返的日子', '始まりの日、終わりの日': '开始之日，终结之日' }
      return chinese[key] ?? key
    }
    return messages[key]?.[Object.keys(languages).indexOf(language) - 1] ?? key
  }

  function count(n, found = false) {
    const articles = n === 1 ? 'article' : 'articles'
    switch (language) {
      case 'ja': return found ? n + ' 件見つかりました' : n + ' 篇'
      case 'en': return (found ? 'Found ' : '') + n + (n === 1 ? ' post' : ' posts')
      case 'fr': return n + ' ' + articles + (found ? (n === 1 ? ' trouvé' : ' trouvés') : '')
      default: return (found ? '找到 ' : '') + n + ' 篇'
    }
  }

  const months = '一 二 三 四 五 六 七 八 九 十 十一 十二'.split(' ')
  function label(value) {
    const qty = /^(\d+) 篇$/.exec(value)
    if (qty) return count(Number(qty[1]))
    const group = /^(全部文章|分类|标签)( - |: )(.+)$/.exec(value)
    if (group) return translate(group[1]) + group[2] + translate(group[3])
    const month = /^(.+)月 (\d{4})$/.exec(value)
    if (month && months.includes(month[1])) {
      return new Intl.DateTimeFormat(language, { year: 'numeric', month: 'long' })
        .format(new Date(Number(month[2]), months.indexOf(month[1]), 1))
    }
    const date = /^(发表于|更新于) (.+)$/.exec(value)
    if (date) return translate(date[1]) + ' ' + date[2]
    return translate(value)
  }

  // Only interface-owned text nodes are registered. Post prose, excerpts,
  // titles and chapter names are never visited.
  const selectors = [
    '.novel-language-label',
    '#components-heading', '.component-actions a', '#article-container a[download]', '#article-container a[download] ~ a',
    '.menus_item > a > span', '#search-button .search span', '.site-data .headline',
    '.nav-page-title .site-name span', '#site-title', '#featured-heading', '.book-meta span',
    '.mast-subtitle span', '.author-info-description', '#catalogue-heading', '.catalogue-heading > span',
    '.shelf summary span', '.shelf summary small', '#entries-heading', '.excerpt-switch',
    '.entry-meta > *', '.topic-nav a', '.topic-list span', '.topic-list small',
    '.article-sort-title', '.post-meta-label', 'a.post-meta-categories', '.post-meta__tags',
    '.post-copyright-meta', '.post-copyright__notice .post-copyright-info', '.info-1 .info-item-1',
    '.relatedPosts .headline span', '.item-headline > span', '.framework-info span', '.copyright',
    '.error_subtitle', '.search-dialog-title', '#loading-database span', '.hbe-input-label-content'
  ]
  if (location.pathname.replace(/\/index\.html$|\/$/g, '') === '/about') {
    selectors.push('#article-container h2', '#article-container p')
  }

  const textNodes = []
  for (const el of document.querySelectorAll(selectors.join(','))) {
    for (const node of el.childNodes) {
      if (node.nodeType === Node.TEXT_NODE && node.data.trim()) textNodes.push([node, node.data])
    }
  }
  const attrs = []
  const collect = (selector, attr) => document.querySelectorAll(selector).forEach(el => {
    if (el.hasAttribute(attr)) attrs.push([el, attr, el.getAttribute(attr)])
  })
  collect('#rightside [title], time[title]', 'title')
  collect('.catalogue-search input, .search-dialog input', 'placeholder')
  collect('.topic-nav, .catalogue-search input', 'aria-label')
  const imageLabels = { avatar: '头像', cover: '封面', 'cover of previous post': '上一篇封面', 'cover of next post': '下一篇封面', 'Page not found': '找不到这一页' }
  for (const el of document.querySelectorAll('#sidebar-menus img, #aside-content img, #pagination img, .error-img img')) {
    if (Object.hasOwn(imageLabels, el.alt)) attrs.push([el, 'alt', imageLabels[el.alt]])
  }

  const select = document.createElement('select')
  select.className = 'language-select'
  for (const [code, name] of Object.entries(languages)) {
    const option = new Option(name, code)
    option.lang = code
    select.add(option)
  }
  const locale = document.createElement('div')
  locale.className = 'language-control'
  locale.append(select)
  document.querySelector('#nav #menus')?.before(locale)
  const title = document.title
  function render() {
    select.value = language
    select.setAttribute('aria-label', translate('语言'))
    document.documentElement.lang = language
    for (const [node, original] of textNodes) {
      node.data = original.replace(/\S[\s\S]*\S|\S/, value => {
        if (node.parentElement.matches('.copyright')) {
          const by = { 'zh-CN': '作者', ja: '著者', en: 'By', fr: 'par' }
          return value.replace(' By ', ' ' + by[language] + ' ')
        }
        return value.split('\n').map(label).join('\n')
      })
    }
    for (const [el, attr, value] of attrs) el.setAttribute(attr, label(value))
    document.querySelector('.mast-subtitle')?.setAttribute('lang', language === 'zh-CN' ? 'ja' : language)
    if (!document.querySelector('#post-info')) {
      document.title = title.split(' | ').map(part => part.split(' - ').map(piece => piece.split('\n').map(label).join('\n')).join(' - ')).join(' | ')
    }
    const search = document.querySelector('#local-search .search-dialog')
    search?.setAttribute('aria-label', translate('搜索文章'))
    search?.querySelector('input')?.setAttribute('aria-label', translate('搜索文章'))
    search?.querySelector('.search-close-button')?.setAttribute('aria-label', translate('关闭搜索'))
    if (typeof GLOBAL_CONFIG !== 'undefined') {
      const translations = GLOBAL_CONFIG.localSearch?.languages
      if (translations) {
        translations.hits_stats = translate('共找到 ${hits} 篇文章')
        translations.hits_empty = translate('未找到符合您查询的内容：${query}')
      }
      Object.assign(GLOBAL_CONFIG.copy, { success: translate('复制成功'), error: translate('复制失败'), noSupport: translate('浏览器不支持') })
    }
    const input = search?.querySelector('input')
    if (input?.value) input.dispatchEvent(new Event('input'))
    window.dispatchEvent(new Event('vesperluna-language'))
  }
  window.vesperLanguage = { translate, count }
  select.addEventListener('change', () => {
    language = select.value
    try { localStorage.setItem(storeKey, language) } catch {}
    render()
  })
  render()
})()
