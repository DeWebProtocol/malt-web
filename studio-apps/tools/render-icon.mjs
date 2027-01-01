// Short-lived child. Only the rasterizer receives artwork, as bytes in WASM.
// Never give the renderer a directory, fonts, external images or a URL loader.
import { readFile } from 'node:fs/promises'
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import { SaxesParser } from 'saxes'
import { validateIcon } from '../format.mjs'

const elements = new Set([
  'svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line',
  'title', 'desc', 'defs', 'linearGradient', 'radialGradient', 'stop', 'clipPath'
])
const attributes = new Set([
  'xmlns', 'id', 'viewBox', 'width', 'height', 'preserveAspectRatio', 'transform',
  'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'd', 'points',
  'fill', 'fill-rule', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-linecap',
  'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset',
  'stroke-opacity', 'opacity', 'color', 'clip-path', 'clip-rule', 'clipPathUnits',
  'offset', 'stop-color', 'stop-opacity', 'gradientUnits', 'gradientTransform', 'fx', 'fy'
])

function svgSource(bytes) {
  const svg = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  let count = 0, depth = 0
  const parser = new SaxesParser()
  const reject = () => { throw new Error('Use a static SVG with local shapes and paints only') }
  parser.on('doctype', reject)
  parser.on('processinginstruction', reject)
  parser.on('opentag', tag => {
    if (++depth > 32 || ++count > 2048 || !elements.has(tag.name) ||
        (count === 1) !== (tag.name === 'svg')) reject()
    for (const [key, value] of Object.entries(tag.attributes)) {
      if (!attributes.has(key) || (key === 'xmlns' && value !== 'http://www.w3.org/2000/svg')) reject()
      if (/url\s*\(/i.test(value) && !/^url\(#[\w.-]+\)$/.test(value)) reject()
    }
  })
  parser.on('closetag', () => { depth-- })
  parser.write(svg).close()
  return svg
}

function pngSource(bytes) {
  if (bytes.length < 33 || bytes.readBigUInt64BE() !== 0x89504e470d0a1a0an ||
      bytes.toString('ascii', 12, 16) !== 'IHDR' || bytes.readUInt32BE(16) !== bytes.readUInt32BE(20) ||
      !bytes.readUInt32BE(16) || bytes.readUInt32BE(16) > 2048) {
    throw new Error('Expected a square PNG up to 2048px')
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="256" height="256">
    <image width="256" height="256" xlink:href="data:image/png;base64,${bytes.toString('base64')}"/>
  </svg>`
}

try {
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  const input = Buffer.concat(chunks)
  const svg = process.argv[2] === 'icon.png' ? pngSource(input) : svgSource(input)
  await initWasm(await readFile(new URL(import.meta.resolve('@resvg/resvg-wasm/index_bg.wasm'))))
  const renderer = new Resvg(svg, { fitTo: { mode: 'width', value: 256 }, font: { loadSystemFonts: false } })
  if (renderer.width !== renderer.height || !renderer.width || renderer.width > 8192 ||
      renderer.imagesToResolve().length) throw new Error('Expected a square, self-contained icon')
  const image = renderer.render()
  if (!image.pixels.some((value, i) => i % 4 === 3 && value)) throw new Error('Empty or invalid icon')
  const png = image.asPng()
  validateIcon(png)
  process.stdout.write(png)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
