import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchBucketRefs, publicationBucketRefs, watchBucketHead } from '../src/lib/malt-client.mjs'

const head = { bucket_id: 'bkt_one', name: 'main', kind: 'main', state: 'open', revision: 0, root: '', commit_id: '' }
const event = { ...head, refs_revision: 1 }
const access = { baseURL: 'https://gateway.example/api', bucketID: head.bucket_id }
const read = async signal => (await fetchBucketRefs({ ...access, signal })).branches[0]
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
const stream = (data) => new Response(new ReadableStream({ start(controller) {
  const bytes = new TextEncoder().encode(data)
  // Split across both UTF-8/event framing boundaries.
  controller.enqueue(bytes.slice(0, 13)); controller.enqueue(bytes.slice(13)); controller.close()
} }), { headers: { 'Content-Type': 'text/event-stream' } })
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Bucket head stream', () => {
  it('validates initial events, refreshes on reconnect, and stops on cancellation', async () => {
    const controller = new AbortController(), observed = [], paths = []
    vi.stubGlobal('fetch', vi.fn(async (input, options) => {
      const url = new URL(String(input)); paths.push(url.pathname)
      expect(options).toMatchObject({ cache: 'no-store', credentials: 'include', signal: expect.any(AbortSignal) })
      if (url.pathname.endsWith('/branches')) return json({ revision: 1, default_branch: 'main', branches: [head] })
      return stream(`event: ping\ndata: {}\n\nevent: head\ndata: ${JSON.stringify(event)}\n\n`)
    }))
    watchBucketHead({ ...access, read, signal: controller.signal, pollInterval: 5,
      onHead: (value) => { observed.push(value); if (observed.length === 3) controller.abort() } })
    await vi.waitFor(() => expect(controller.signal.aborted).toBe(true))
    expect(observed).toEqual([event, head, event])
    expect(paths).toEqual(['/api/v1/buckets/bkt_one/head/events', '/api/v1/buckets/bkt_one/branches', '/api/v1/buckets/bkt_one/head/events'])
  })

  it('never exposes an event from a different Bucket and stops retrying revoked access', async () => {
    const controller = new AbortController(), onHead = vi.fn(), errors = []
    vi.stubGlobal('fetch', vi.fn(async (input) => String(input).endsWith('/events')
      ? stream(`event: head\ndata: ${JSON.stringify({ ...head, bucket_id: 'bkt_other' })}\n\n`)
      : json({ message: 'revoked' }, 403)))
    watchBucketHead({ ...access, read, signal: controller.signal, pollInterval: 5,
      onHead, onError: (error) => errors.push(error) })
    await vi.waitFor(() => expect(errors).toHaveLength(2))
    expect(onHead).not.toHaveBeenCalled()
    expect(errors[0].message).toContain('different Bucket')
    expect(errors[1].status).toBe(403)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('rejects invalid event cursors and falls back to a conditional check', async () => {
    const controller = new AbortController(), onHead = vi.fn(), onError = vi.fn()
    vi.stubGlobal('fetch', vi.fn(async () =>
      stream(`event: head\ndata: ${JSON.stringify({ ...head, refs_revision: 0 })}\n\n`)))
    const check = vi.fn(async () => { controller.abort(); return head })
    watchBucketHead({ ...access, signal: controller.signal, read: check, onHead, onError })
    await vi.waitFor(() => expect(check).toHaveBeenCalledOnce())
    expect(onError.mock.calls[0][0].message).toContain('event cursor')
    expect(onHead).not.toHaveBeenCalled()
  })

  it('checks refs while the Bucket stream stays open and rechecks when online', async () => {
    vi.useFakeTimers()
    const controller = new AbortController()
    const requests = []
    vi.stubGlobal('fetch', vi.fn(async input => {
      const url = new URL(input)
      if (url.pathname.endsWith('/events')) {
        const body = new ReadableStream({ start(stream) {
          stream.enqueue(new TextEncoder().encode(`event: head\ndata: ${JSON.stringify(event)}\n\n`))
        } })
        return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } })
      }
      requests.push(url.search)
      return json({ revision: 8, unchanged: true })
    }))
    watchBucketHead({ ...access, signal: controller.signal, onHead: vi.fn(),
      read: async signal => {
        await fetchBucketRefs({ ...access, signal, since: 8 })
        return head
      }
    })
    try {
      await vi.advanceTimersByTimeAsync(30_001)
      expect(requests).toEqual(['?since=8'])
      window.dispatchEvent(new Event('online'))
      await vi.advanceTimersByTimeAsync(1)
      expect(requests).toEqual(['?since=8', '?since=8'])
    } finally {
      controller.abort()
    }
    await vi.advanceTimersByTimeAsync(30_001)
    expect(requests).toHaveLength(2)
  })
})

describe('Bucket ref snapshots', () => {
  it('opens a Bucket with an empty named branch before its first commit', async () => {
    const empty = { ...head, name: 'heads/review', kind: 'explicit' }
    vi.stubGlobal('fetch', async () => json({ revision: 2, default_branch: 'main', branches: [empty, head] }))
    expect(await fetchBucketRefs(access)).toEqual({ revision: 2, default_branch: 'main', branches: [head, empty] })
  })

  it.each([
    { revision: 8, default_branch: 'heads/review', branches: [head] },
    { revision: 0, branches: [head] },
    { revision: 6, unchanged: true },
    { revision: 7, unchanged: true, branches: [head] },
    { revision: 5, branches: [head] },
    { revision: 8, branches: [] },
    { revision: 8, branches: [head, head] },
    { revision: 8, branches: [head, { ...head, name: 'conflicts/user/zero', kind: 'conflict' }] },
    { revision: 8, branches: [{ ...head, bucket_id: 'bkt_two' }] }
  ])('rejects invalid or stale snapshots %#', async payload => {
    vi.stubGlobal('fetch', async () => json({ default_branch: 'main', ...payload }))
    await expect(fetchBucketRefs({ ...access, since: 7 })).rejects.toThrow()
  })

  it('requires an embedded snapshot to include the saved branch and at least the Push head', () => {
    const main = { ...head, revision: 3, commit_id: 'c3', root: 'bafkqaaa' }
    const branch = { ...main, revision: 1, name: 'conflicts/a/c2', kind: 'conflict', commit_id: 'c2' }
    const check = branches => publicationBucketRefs({
      status: 'branched', head: main, branch, bucket_head: { revision: 6, default_branch: 'main', branches }
    }, head.bucket_id)
    expect(() => check([head, branch])).toThrow('published head')
    expect(() => check([{ ...main, commit_id: 'other' }, branch])).toThrow('published head')
    expect(() => check([main])).toThrow('saved conflict')
    expect(() => check([main, { ...branch, commit_id: 'tampered' }])).toThrow('saved conflict')
    const advanced = { ...main, revision: 4, commit_id: 'c4' }
    expect(check([branch, advanced]).branches).toEqual([advanced, branch])
  })
})
