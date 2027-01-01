import { afterEach, expect, it, vi } from 'vitest'
import Submissions from '../src/components/Submissions.jsx'
import { mount } from './render.mjs'

const repository = 'https://github.com/alice/reader'
const commit = 'e'.repeat(40)
const row = {
  id: 'submission-1', publisher: 'publisher-1', username: 'alice', status: 'pending',
  submitted_at: '2026-01-02T00:00:00Z',
  proposal: {
    repository, commit, listing: { tagIds: ['books'], releaseNotes: 'First release' },
    manifest: { id: 'books.reader', name: 'Reader', version: '0.0.1', description: 'Track books', api: 1, dataVersion: 1 }
  }
}
let wrapper
function open(handler, admin = false) {
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    expect(options.credentials).toBe('include')
    expect(options.cache).toBe('no-store')
    return handler(url, options)
  }))
  wrapper = mount(Submissions, { attachTo: document.body, props: {
    baseURL: 'https://studio.example/api', admin, account: { username: admin ? 'sam' : 'alice' }
  } })
}
const button = name => wrapper.findAll('button').find(b => b.text() === name)
afterEach(() => { wrapper?.unmount(); vi.unstubAllGlobals() })

it('submits only the repository and renders the returned immutable snapshot', async () => {
  const bodies = []
  open((url, options) => {
    expect(url.pathname).toBe('/api/v1/profile/app-submissions')
    if (options.method === 'POST') {
      bodies.push(JSON.parse(options.body))
      if (bodies.length === 1) return Response.json({ message: 'Missing manifest.json' }, { status: 422 })
      return Response.json({ submission: row }, { status: 201 })
    }
    return Response.json({ submissions: [] })
  })
  await vi.waitFor(() => expect(wrapper.text()).toContain('will appear here'))
  expect(wrapper.findAll('input')).toHaveLength(1)
  await wrapper.get('input').setValue(repository)
  await wrapper.get('form').trigger('submit')
  await vi.waitFor(() => expect(wrapper.get('[role=alert]').text()).toContain('Missing manifest.json'))
  expect(wrapper.get('input').element.value).toBe(repository)
  await wrapper.get('form').trigger('submit')
  await vi.waitFor(() => expect(wrapper.get('summary').text()).toContain('Reader'))
  expect(bodies).toEqual([{ repository }, { repository }])
  expect(wrapper.get('a').attributes('href')).toBe(repository + '/tree/' + commit)
  expect(wrapper.find('textarea').exists()).toBe(false)
})

it('lets an author reuse the reviewed repository after requested changes', async () => {
  open(() => Response.json({ submissions: [{ ...row, status: 'rejected', feedback: 'Fix metadata', reviewed_at: row.submitted_at }] }))
  await vi.waitFor(() => expect(wrapper.text()).toContain('Fix metadata'))
  await button('Use repository again').trigger('click')
  expect(wrapper.get('input').element.value).toBe(repository)
  expect(fetch).toHaveBeenCalledOnce()
})

it.each([['Approve', 'approved'], ['Request changes', 'rejected']])('confirms %s for the selected snapshot and shows it in history', async (label, status) => {
  const decisions = []
  const feedback = 'Review of this commit'
  open((url, options) => {
    if (options.method === 'PATCH') {
      expect(url.pathname).toBe('/api/v1/admin/app-submissions/' + row.id)
      decisions.push(JSON.parse(options.body))
      return Response.json({ submission: { ...row, status, feedback } })
    }
    expect(url.pathname).toBe('/api/v1/admin/app-submissions')
    return Response.json({ submissions: url.searchParams.get('queue') === 'history'
      ? [{ ...row, status, feedback, reviewed_at: row.submitted_at }] : [row] })
  }, true)
  await vi.waitFor(() => expect(wrapper.text()).toContain('@alice'))
  expect(button(label).element.disabled).toBe(true)
  await wrapper.get('textarea').setValue(feedback)
  await button(label).trigger('click')
  expect(decisions).toHaveLength(0)
  await button('Confirm decision').trigger('click')
  await vi.waitFor(() => expect(wrapper.text()).toContain('Decision recorded'))
  expect(decisions).toEqual([{ status, feedback }])
  await button('Reviewed').trigger('click')
  await vi.waitFor(() => expect(wrapper.get('.review-feedback').text()).toContain(feedback))
  expect(wrapper.find('textarea').exists()).toBe(false)
})

it('prevents self-review and does not lose existing rows during pagination', async () => {
  open(url => Response.json(url.searchParams.get('before') === 'cursor'
    ? { submissions: [row] }
    : { submissions: [{ ...row, id: 'own', username: 'sam' }], next: 'cursor' }), true)
  await vi.waitFor(() => expect(wrapper.text()).toContain('Another administrator'))
  expect(wrapper.find('textarea').exists()).toBe(false)
  await button('Load more').trigger('click')
  await vi.waitFor(() => expect(wrapper.findAll('summary')).toHaveLength(2))
  expect(wrapper.findAll('textarea')).toHaveLength(1)
})
