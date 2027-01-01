import MarkdownIt from 'markdown-it'

// Notes are user data. Keep links readable without giving a note the
// ability to navigate the app frame or request an external image.
const markdown = new MarkdownIt({ html: false, breaks: true, linkify: false })
markdown.disable('image')
markdown.renderer.rules.link_open = () => '<span class="link-label">'
markdown.renderer.rules.link_close = () => '</span>'
export const renderNote = source => markdown.render(source)

export function summary(source) {
  return source.split(/\r?\n/).map(line => line.trim()).find(Boolean)
    ?.replace(/^#{1,6}\s+/, '').replace(/[*_`]/g, '').slice(0, 110) || ''
}
