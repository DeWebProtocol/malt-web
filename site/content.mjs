import { readFileSync, readdirSync } from 'node:fs'
import MarkdownIt from 'markdown-it'
import { parse } from 'yaml'

const docs = new URL('../docs/', import.meta.url)

export function pages(directory = '') {
  return readdirSync(new URL(directory, docs), { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.') || ['public', 'superpowers'].includes(entry.name)) return []
    const path = directory + entry.name
    if (entry.isDirectory()) return pages(path + '/')
    if (!entry.isFile() || !path.endsWith('.md')) return []
    return [path === 'index.md' ? '/' : '/' + path.slice(0, -3)]
  })
}

export function pageData(path, base) {
  const file = path === '/' ? 'index.md' : path.slice(1) + '.md'
  const text = readFileSync(new URL(file, docs), 'utf8').replaceAll('\r\n', '\n')
  const meta = text.match(/^---\n([\s\S]+?)\n---\n/)
  const front = meta ? parse(meta[1]) : {}
  const toc = []
  const ids = new Set()
  const markdown = new MarkdownIt({ html: true })
  markdown.renderer.rules.heading_open = (tokens, index) => {
    const title = tokens[index + 1].children.map((t) => t.content).join('')
    const tag = tokens[index].tag
    if (tag === 'h1') front.title ??= title
    const slug = title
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
  // Keep the developer example identical to the Studio app tutorial.
  let code
  if (path === '/developers') {
    const sdk = readFileSync(new URL('docs/apps.md', docs), 'utf8').replaceAll('\r\n', '\n')
    code = sdk.match(/## Model a task[\s\S]*?```js\n([\s\S]*?)\n```/)?.[1]
    if (!code) throw new Error('Missing task example in docs/apps.md')
  }
  return { path, base, front, file, toc, code, before, after: after ?? '' }
}

export function searchIndex(base) {
  return pages()
    .filter((path) => path !== '/404')
    .map((path) => {
      const { before, after, front } = pageData(path, base)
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
      return { path, title: front.title || 'MALT', text }
    })
}
