import { readFileSync, readdirSync } from 'node:fs'
import MarkdownIt from 'markdown-it'
import { parse } from 'yaml'

const docs = new URL('../docs/', import.meta.url)

export function pages(directory = '') {
  return readdirSync(new URL(directory, docs), { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.') || ['public', 'superpowers', 'zh'].includes(entry.name)) return []
    const path = directory + entry.name
    if (entry.isDirectory()) return pages(path + '/')
    if (!entry.isFile() || !path.endsWith('.md')) return []
    return [path === 'index.md' ? '/' : '/' + path.slice(0, -3)]
  })
}

export function pageData(path, base) {
  const file = path === '/' ? 'index.md' : path.slice(1) + '.md'
  const page = renderMarkdown(file, base)
  const zh = renderMarkdown('zh/' + file, base)
  // Both translations use the same runnable example.
  let code
  if (path === '/developers') {
    const sdk = readFileSync(new URL('docs/apps.md', docs), 'utf8').replaceAll('\r\n', '\n')
    code = sdk.match(/## Model a task[\s\S]*?```js\n([\s\S]*?)\n```/)?.[1]
    if (!code) throw new Error('Missing task example in docs/apps.md')
  }
  return { path, base, ...page, zh, code }
}

function renderMarkdown(file, base) {
  const text = readFileSync(new URL(file, docs), 'utf8').replaceAll('\r\n', '\n')
  const meta = text.match(/^---\n([\s\S]+?)\n---\n/)
  const front = meta ? parse(meta[1]) : {}
  const toc = []
  const ids = new Set()
  const markdown = new MarkdownIt({ html: true })
  markdown.renderer.rules.heading_open = (tokens, index) => {
    const parts = tokens[index + 1].children
    // Translations can keep the original fragment identifier for shared links.
    const anchor = parts.at(-1)?.content.match(/ \{#([a-z0-9-]+)\}$/)
    if (anchor) parts.at(-1).content = parts.at(-1).content.slice(0, -anchor[0].length)
    const title = parts.map((t) => t.content).join('')
    const tag = tokens[index].tag
    if (tag === 'h1') front.title ??= title
    const slug =
      anchor?.[1] ??
      title
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s-]/gu, '')
        .replace(/\s+/g, '-')
    let id = slug
    for (let suffix = 1; ids.has(id); suffix++) id = slug + '-' + suffix
    ids.add(id)
    if (tag === 'h2') toc.push({ title, id })
    return '<' + tag + ' id="' + id + '">'
  }
  const body = text
    .slice(meta?.[0].length || 0)
    .trim()
    .replace(
      /^::: warning (.+)\n([\s\S]*?)^:::/gm,
      (_, title, message) =>
        '<aside class="warning"><strong>' + title + '</strong>' + markdown.render(message) + '</aside>\n'
    )
  const [before, after] = body
    .split('<!-- tool -->')
    .map((part) => markdown.render(part).replace(/(href|src)="\/(?!\/)/g, '$1="' + base))
  return { front, file, toc, before, after: after ?? '' }
}

export function searchIndex(base) {
  return pages()
    .filter((path) => path !== '/404')
    .map((path) => {
      const page = pageData(path, base)
      return { path, ...searchEntry(page), zh: searchEntry(page.zh) }
    })
}

function searchEntry({ before, after, front }) {
  const text = [
    front.hero?.title,
    front.hero?.emphasis,
    front.hero?.tagline,
    ...Object.values(front.comparison ?? {}),
    front.model?.title,
    front.model?.intro,
    front.headline,
    front.intro,
    before,
    after
  ]
    .join(' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return { title: front.title || 'MALT', text }
}
