import MarkdownIt from 'markdown-it'
import { pathBasename } from '../lib/malt-client.mjs'

export function createPreview(state, actions) {
  const {
    error,
    preview,
    copyFeedbackVisible,
    syntaxHighlighter,
    entryNameCollator,
    copyFeedbackDurationMs,
    canCopyPreviewContent
  } = state

  const markdownRenderer = createMarkdownRenderer()

  const syntaxThemes = {
    light: 'github-light',
    dark: 'github-dark'
  }

  const syntaxLanguages = [
    'go',
    'rust',
    'c',
    'cpp',
    'javascript',
    'typescript',
    'jsx',
    'tsx',
    'python',
    'json',
    'jsonl',
    'yaml',
    'toml',
    'shellscript',
    'docker',
    'make',
    'markdown',
    'html',
    'css',
    'xml'
  ]

  const syntaxLanguageSet = new Set(syntaxLanguages)

  const previewLanguageByFilename = new Map([
    ['go.mod', 'shellscript'],
    ['go.sum', 'shellscript'],
    ['dockerfile', 'docker'],
    ['makefile', 'make']
  ])

  const previewLanguageByExtension = new Map([
    ['go', 'go'],
    ['rs', 'rust'],
    ['c', 'c'],
    ['h', 'c'],
    ['cpp', 'cpp'],
    ['cc', 'cpp'],
    ['cxx', 'cpp'],
    ['hpp', 'cpp'],
    ['js', 'javascript'],
    ['mjs', 'javascript'],
    ['cjs', 'javascript'],
    ['ts', 'typescript'],
    ['jsx', 'jsx'],
    ['tsx', 'tsx'],
    ['py', 'python'],
    ['json', 'json'],
    ['jsonl', 'jsonl'],
    ['yaml', 'yaml'],
    ['yml', 'yaml'],
    ['toml', 'toml'],
    ['sh', 'shellscript'],
    ['bash', 'shellscript'],
    ['zsh', 'shellscript'],
    ['md', 'markdown'],
    ['markdown', 'markdown'],
    ['html', 'html'],
    ['css', 'css'],
    ['xml', 'xml']
  ])

  const previewLanguageAliases = new Map([
    ['bash', 'shellscript'],
    ['shell', 'shellscript'],
    ['sh', 'shellscript'],
    ['zsh', 'shellscript'],
    ['yml', 'yaml'],
    ['dockerfile', 'docker'],
    ['makefile', 'make'],
    ['md', 'markdown'],
    ['c++', 'cpp'],
    ['cc', 'cpp'],
    ['cxx', 'cpp'],
    ['hpp', 'cpp'],
    ['rs', 'rust'],
    ['py', 'python'],
    ['go.mod', 'shellscript'],
    ['go.sum', 'shellscript']
  ])

  let copyFeedbackTimer = 0

  let syntaxHighlighterPromise = null

  async function copyPreviewContent() {
    if (!canCopyPreviewContent.value || typeof navigator === 'undefined' || !navigator.clipboard) {
      return
    }
    error.value = ''
    try {
      await navigator.clipboard.writeText(preview.value.body)
      showCopyFeedback()
    } catch (err) {
      resetCopyFeedback()
      error.value = err instanceof Error ? err.message : String(err)
    }
  }

  function showCopyFeedback() {
    window.clearTimeout(copyFeedbackTimer)
    copyFeedbackVisible.value = true
    copyFeedbackTimer = window.setTimeout(() => {
      copyFeedbackVisible.value = false
    }, copyFeedbackDurationMs)
  }

  function resetCopyFeedback() {
    window.clearTimeout(copyFeedbackTimer)
    copyFeedbackTimer = 0
    copyFeedbackVisible.value = false
  }

  async function initializeSyntaxHighlighter() {
    if (syntaxHighlighter.value) {
      return syntaxHighlighter.value
    }
    if (!syntaxHighlighterPromise) {
      syntaxHighlighterPromise = actions
        .ensureCurrentConsoleRelease()
        .then(() => import('shiki'))
        .then(({ createHighlighter }) =>
          createHighlighter({
            themes: Object.values(syntaxThemes),
            langs: syntaxLanguages
          })
        )
        .then((highlighter) => {
          syntaxHighlighter.value = highlighter
          refreshPreviewRendering()
          return highlighter
        })
        .catch((err) => {
          console.warn('MALT syntax highlighting is unavailable', err)
          syntaxHighlighterPromise = null
          return null
        })
    }
    return syntaxHighlighterPromise
  }

  function refreshPreviewRendering() {
    if (!preview.value?.body) {
      return
    }
    const language = preview.value.language || inferPreviewLanguage(preview.value.name, preview.value.contentType)
    if (preview.value.kind === 'markdown') {
      preview.value = {
        ...preview.value,
        language: language || 'markdown',
        markup: renderMarkdown(preview.value.body),
        codeMarkup: highlightCode(preview.value.body, language || 'markdown')
      }
      return
    }
    if (preview.value.kind === 'text') {
      preview.value = {
        ...preview.value,
        language,
        codeMarkup: highlightCode(preview.value.body, language)
      }
    }
  }

  function createMarkdownRenderer() {
    const renderer = new MarkdownIt({
      breaks: false,
      html: false,
      linkify: true,
      typographer: false,
      highlight: highlightMarkdownFence
    })
    const defaultLinkOpen =
      renderer.renderer.rules.link_open ||
      ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))
    renderer.renderer.rules.link_open = (tokens, idx, options, env, self) => {
      const token = tokens[idx]
      token.attrSet('target', '_blank')
      token.attrSet('rel', 'noopener noreferrer')
      return defaultLinkOpen(tokens, idx, options, env, self)
    }
    return renderer
  }

  function renderMarkdown(source) {
    return markdownRenderer.render(String(source || ''))
  }

  function inferPreviewLanguage(name = '', contentType = '') {
    const cleanName = pathBasename(name).toLowerCase()
    const cleanContentType = String(contentType || '').toLowerCase()
    if (previewLanguageByFilename.has(cleanName)) {
      return previewLanguageByFilename.get(cleanName)
    }
    if (cleanContentType.includes('json')) {
      return 'json'
    }
    if (cleanContentType.includes('yaml') || cleanContentType.includes('yml')) {
      return 'yaml'
    }
    if (cleanContentType.includes('toml')) {
      return 'toml'
    }
    if (cleanContentType.includes('javascript')) {
      return 'javascript'
    }
    if (cleanContentType.includes('typescript')) {
      return 'typescript'
    }
    const extension = cleanName.includes('.') ? cleanName.split('.').pop() : ''
    return previewLanguageByExtension.get(extension) || ''
  }

  function highlightCode(source, language) {
    const text = String(source || '').replace(/\r\n/g, '\n')
    const normalizedLanguage = normalizePreviewLanguage(language)
    if (!syntaxHighlighter.value || !normalizedLanguage) {
      return plainCodeLineMarkup(text)
    }
    try {
      const html = syntaxHighlighter.value.codeToHtml(text, {
        lang: normalizedLanguage,
        themes: syntaxThemes,
        defaultColor: false
      })
      return extractShikiLines(html)
    } catch {
      return plainCodeLineMarkup(text)
    }
  }

  function highlightMarkdownFence(source, info) {
    const text = String(source || '').replace(/\r\n/g, '\n')
    const language = normalizePreviewLanguage(
      String(info || '')
        .trim()
        .split(/\s+/)[0]
    )
    if (!syntaxHighlighter.value || !language) {
      return `<pre class="malt-app__markdown-code malt-app__plain-code"><code>${escapeHTML(text)}</code></pre>`
    }
    try {
      return syntaxHighlighter.value
        .codeToHtml(text, {
          lang: language,
          themes: syntaxThemes,
          defaultColor: false
        })
        .replace('<pre class="shiki', '<pre class="shiki malt-app__markdown-code')
    } catch {
      return `<pre class="malt-app__markdown-code malt-app__plain-code"><code>${escapeHTML(text)}</code></pre>`
    }
  }

  function normalizePreviewLanguage(language) {
    const raw = String(language || '')
      .replace(/^language-/, '')
      .trim()
      .toLowerCase()
    if (!raw) {
      return ''
    }
    const aliased = previewLanguageAliases.get(raw) || raw
    return syntaxLanguageSet.has(aliased) ? aliased : ''
  }

  function extractShikiLines(html) {
    if (typeof DOMParser !== 'undefined') {
      const document = new DOMParser().parseFromString(html, 'text/html')
      const lines = Array.from(document.querySelectorAll('.line')).map((line) => line.innerHTML || '&nbsp;')
      if (lines.length > 0) {
        return lines
      }
    }
    const code = String(html).match(/<code>([\s\S]*)<\/code>/)?.[1] || ''
    if (!code) {
      return []
    }
    return code.split('\n').map((line) => {
      const content = line.replace(/^<span class="line">/, '').replace(/<\/span>$/, '')
      return content || '&nbsp;'
    })
  }

  function plainCodeLineMarkup(source) {
    return String(source || '')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((line) => escapeHTML(line) || '&nbsp;')
  }

  function escapeHTML(source) {
    return String(source || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
  }

  function isMarkdownPreview(name, contentType, size) {
    if (size > 1024 * 1024) {
      return false
    }
    return /markdown/i.test(contentType) || /\.(md|markdown)$/i.test(name)
  }

  function isTextPreview(name, contentType, size) {
    if (size > 512 * 1024) {
      return false
    }
    const cleanName = pathBasename(name)
    const cleanContentType = String(contentType || '').toLowerCase()
    if (/^(go\.mod|go\.sum|Dockerfile|Makefile)$/i.test(cleanName)) {
      return true
    }
    if (cleanContentType.startsWith('text/') || cleanContentType.includes('json')) {
      return true
    }
    return /\.(txt|md|json|js|ts|tsx|jsx|go|rs|c|h|cc|cpp|cxx|hpp|py|css|html|xml|yaml|yml|toml|sh|bash|zsh)$/i.test(
      name
    )
  }

  function isImagePreview(name, contentType) {
    return contentType.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)$/i.test(name)
  }

  function isVideoPreview(name, contentType) {
    return contentType.startsWith('video/') || /\.(mp4|webm|ogv|mov|m4v)$/i.test(name)
  }

  function isAudioPreview(name, contentType) {
    return contentType.startsWith('audio/') || /\.(mp3|wav|ogg|oga|m4a|flac)$/i.test(name)
  }

  function isPDFPreview(name, contentType) {
    return contentType === 'application/pdf' || /\.pdf$/i.test(name)
  }

  function kindLabel(entry) {
    if (entry.kind === 'unknown') {
      return 'Load entry'
    }
    if (entry.kind === 'dir') {
      return 'Folder'
    }
    if (entry.kind === 'file') {
      return 'File'
    }
    return 'Unknown'
  }

  function entryKindOrder(entry) {
    if (entry.kind === 'dir') {
      return 0
    }
    if (entry.kind === 'file') {
      return 1
    }
    return 2
  }

  function compareEntries(left, right) {
    const kindDiff = entryKindOrder(left) - entryKindOrder(right)
    if (kindDiff !== 0) {
      return kindDiff
    }
    return entryNameCollator.compare(left.name, right.name)
  }

  function formatSize(size) {
    if (size == null) {
      return ''
    }
    if (size < 1024) {
      return `${size} B`
    }
    if (size < 1024 * 1024) {
      return `${(size / 1024).toFixed(1)} KB`
    }
    return `${(size / 1024 / 1024).toFixed(1)} MB`
  }

  function formatTier(tier) {
    return (
      {
        free_10mb: 'Free · 10 MiB',
        standard_10gb: 'Standard · 10 GiB',
        pro_1tb: 'Pro · 1 TiB'
      }[String(tier || '')] || String(tier || '—')
    )
  }
  return {
    copyPreviewContent,
    resetCopyFeedback,
    initializeSyntaxHighlighter,
    renderMarkdown,
    inferPreviewLanguage,
    highlightCode,
    plainCodeLineMarkup,
    isMarkdownPreview,
    isTextPreview,
    isImagePreview,
    isVideoPreview,
    isAudioPreview,
    isPDFPreview,
    kindLabel,
    compareEntries,
    formatSize,
    formatTier
  }
}
