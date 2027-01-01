import { afterEach, expect, it, vi } from 'vitest'
import { createVerifiedContentCache } from '../src/lib/verified-content-cache.mjs'
import { readContent } from '../src/lib/malt-client.mjs'
import { verifyAuthenticatedContent } from '../src/lib/authenticated-unixfs.mjs'
import { resolveWriterBinding } from '../src/lib/writer-lookup.mjs'
import { candidateShape, typedRoot, label, rawCID } from './helpers/authentication.mjs'

const root = typedRoot(), child = typedRoot(2, 1, 1)
const arc = (name, cid) => ({ label: label(name), target: { '/': cid } })
const body = new TextEncoder().encode('verified body')
const payload = await rawCID(body)

function session(layout) {
  const entries = layout === 'flat-v1' ? [arc('docs/hello', payload)] : [arc('docs', child)]
  return { root, layout, objects: new Map([
    [root, { candidate: candidateShape(root, entries) }],
    [child, { candidate: candidateShape(child, [arc('hello', payload), arc('@payload', payload)]) }]
  ]) }
}
afterEach(() => vi.unstubAllGlobals())

it.each(['flat-v1', 'rooted-v1'])('reads from a verified %s binding and still checks payload bytes', async layout => {
  const writer = session(layout)
  const contentCache = createVerifiedContentCache({ resolveBinding: q => resolveWriterBinding(writer, q) })
  const request = { root, layout, baseURL: 'https://example.test', bucketID: 'bkt_one', path: 'docs/hello', contentCache }
  const http = vi.fn(async () => new Response(body))
  vi.stubGlobal('fetch', http)
  const file = await readContent(request)
  expect(http).toHaveBeenCalledTimes(1)
  expect(String(http.mock.calls[0][0])).toContain('/cas/' + payload)
  const verify = file => contentCache.verify({ ...request, payload: file }, (candidate, local) =>
    verifyAuthenticatedContent({ payload: candidate, expectedRoot: root, expectedPath: request.path, layout, local }))
  expect(await verify(file)).toMatchObject({ valid: true, payloadBound: true })
  const cached = await readContent(request)
  expect(http).toHaveBeenCalledTimes(1)
  cached.bytes[0] ^= 1
  await expect(verify(cached)).rejects.toThrow('display bytes')
  file.key = child
  await expect(verify(file)).rejects.toThrow('binding')
  contentCache.clear()
  http.mockImplementationOnce(async () => new Response('changed'))
  await expect(readContent(request)).rejects.toThrow()
})

it('keeps a leading BOM distinct from plain labels and reserved names', () => {
  const writer = session('rooted-v1')
  writer.objects.set(root, { candidate: candidateShape(root, [arc('\uFEFFa', payload), arc('\uFEFF@payload', payload)]) })
  const resolve = path => resolveWriterBinding(writer, { layout: writer.layout, root, path })
  expect(resolve('a')).toBeUndefined()
  expect(resolve('')).toBeUndefined()
  expect(resolve('\uFEFFa')).toMatchObject({ key: payload })
  writer.objects.set(root, { candidate: candidateShape(root, [arc('a', payload)]) })
  expect(resolve('\uFEFFa')).toBeUndefined()
  expect(resolve('a')).toMatchObject({ key: payload })
})

it('rejects other snapshots and missing ArcSets and binds a list root separately from its range', () => {
  const writer = session('rooted-v1')
  const request = { layout: writer.layout, root, path: 'docs' }
  expect(resolveWriterBinding(writer, request)).toMatchObject({ key: child, payload })
  expect(resolveWriterBinding(writer, { ...request, path: 'docs/@payload' })).toBeUndefined()
  expect(resolveWriterBinding(writer, { ...request, root: child })).toBeUndefined()
  writer.objects.delete(child)
  expect(resolveWriterBinding(writer, request)).toBeUndefined()
  const flat = session('flat-v1')
  flat.objects.set(root,{candidate:candidateShape(root,[arc('file',typedRoot(1,1,2,2))])})
  expect(resolveWriterBinding(flat,{layout:flat.layout,root,path:'file'})).toMatchObject({payloadKind:'positional'})
})
