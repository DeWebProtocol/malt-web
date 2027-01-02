import { flushPromises, mount } from './render.mjs'
import { expect, it, vi } from 'vitest'
import BucketBranches from '../src/components/BucketBranches.jsx'
import { createBucketBranch, fetchBranchCommit } from '../src/lib/malt-client.mjs'
import { accountRequest } from '../src/lib/account-access.mjs'
import { branchChanges } from '../src/lib/branch-changes.mjs'

vi.mock('../src/lib/account-access.mjs', () => ({ accountRequest: vi.fn(async () => null) }))
vi.mock('../src/lib/malt-client.mjs', () => ({
  createBranchCommitReader: access => ref => fetchBranchCommit(access, ref),
  fetchBranchCommit: vi.fn(async (_, ref) => ({
    id: ref.commit_id, root: ref.root, base_root: 'base', format: 'ssh',
    signing_device: { method: 'device', label: 'Office laptop', name: 'Travel computer', key_id: 'key_test', credential_id: 'login_123' }
  })),
  createBucketBranch: vi.fn()
}))
vi.mock('../src/lib/branch-changes.mjs', () => ({ branchChanges: vi.fn() }))

const writer = { terminate: vi.fn() }
const createWriter = vi.fn(async () => writer)

it('inspects a saved conflict, compares it to main and names the exact commit', async () => {
  const main = { name: 'main', kind: 'main', root: 'main-root', commit_id: 'm' }
  const conflict = { name: 'conflicts/me/test', kind: 'conflict', root: 'other-root', commit_id: 'c' }
  const named = { ...conflict, name: 'heads/work', kind: 'explicit' }
  const loadBranches = vi.fn().mockResolvedValueOnce([main, conflict]).mockResolvedValue([main, conflict, named])
  createBucketBranch.mockResolvedValue(named)
  branchChanges.mockResolvedValue([{ status: 'Modified', path: 'docs/a.txt', from: 'old', to: 'new' }])
  const authorize = vi.fn()
  const wrapper = mount(BucketBranches, { props: {
    authorize, loadBranches,
    access: { bucketID: 'bucket' }, root: main.root, conflict: conflict.name,
    createWriter, writable: true
  } })
  wrapper.get('dialog').element.showModal = vi.fn()
  await wrapper.get('.branches-trigger').trigger('click')
  await flushPromises()
  expect(authorize).toHaveBeenCalledWith('read')
  expect(branchChanges).not.toHaveBeenCalled()
  await wrapper.get('.version-toggle').trigger('click')
  await flushPromises()
  expect(wrapper.text()).toContain('docs/a.txt')
  for (const field of ['Office laptop', 'Travel computer', 'SSH Ed25519', 'key_test', 'Device login', 'login_123']) {
    expect(wrapper.get('.signing-device').text()).toContain(field)
  }
  expect(branchChanges).toHaveBeenCalledWith(expect.anything(), 'base', conflict.root, writer, expect.any(Function))
  await wrapper.get('form input').setValue('work')
  await wrapper.get('input[type=checkbox]').setValue(true)
  await flushPromises()
  expect(branchChanges).toHaveBeenCalledWith(expect.anything(), main.root, conflict.root, writer, expect.any(Function))
  expect(wrapper.get('form input').element.value).toBe('work')
  authorize.mockRejectedValueOnce(new Error('Access revoked'))
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(authorize).toHaveBeenLastCalledWith('write')
  expect(createBucketBranch).not.toHaveBeenCalled()
  expect(wrapper.text()).toContain('Access revoked')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(createBucketBranch).toHaveBeenCalledWith(expect.anything(), conflict, 'work')
  expect(loadBranches).toHaveBeenCalledTimes(2)
  expect(wrapper.get('nav [aria-pressed=true]').text()).toContain(named.name)
  expect(wrapper.get('.success').text()).toContain('Created heads/work')
  wrapper.unmount()
})

it('keeps the inspection open on parent renders and clears it when changing Bucket', async () => {
  const main = { name: 'main', kind: 'main', root: 'a', commit_id: 'a', revision: 3 }
  const other = { name: 'heads/review', kind: 'explicit', root: 'b', commit_id: 'b', revision: 1 }
  const loadBranches = vi.fn().mockResolvedValueOnce([main, other])
  branchChanges.mockResolvedValue(Array.from({ length: 65 }, (_, i) => ({
    status: 'Added', path: 'docs/file-' + i, to: 'new'
  })))
  const access = { bucketID: 'one', baseURL: '/api', layout: 'flat-v1' }
  const wrapper = mount(BucketBranches, { props: {
    authorize: vi.fn(), loadBranches, access, root: main.root,
    createWriter, writable: true
  } })
  const dialog = wrapper.get('dialog').element
  dialog.showModal = vi.fn()
  dialog.close = vi.fn()
  await wrapper.get('.branches-trigger').trigger('click')
  await flushPromises()
  expect(wrapper.find('.change').exists()).toBe(false)
  await wrapper.get('.version-toggle').trigger('click')
  await flushPromises()
  expect(wrapper.get('nav [aria-pressed=true]').text()).toContain('main')
  expect(wrapper.get('.branch-title').text()).toContain('Current root')
  expect(wrapper.findAll('.change')).toHaveLength(60)
  await wrapper.get('.more').trigger('click')
  expect(wrapper.findAll('.change')).toHaveLength(65)
  await wrapper.get('input[type=search]').setValue('DOCS/File-64')
  expect(wrapper.findAll('.change')).toHaveLength(1)
  await wrapper.setProps({ access: { ...access } })
  expect(dialog.close).not.toHaveBeenCalled()
  expect(wrapper.get('.change').text()).toContain('docs/file-64')
  await wrapper.get('select').setValue(other.name)
  await flushPromises()
  expect(wrapper.get('.branch-title').text()).toContain(other.name)
  expect(wrapper.get('.branch-title').text()).not.toContain('Current root')
  expect(wrapper.find('input[type=search]').exists()).toBe(false)
  expect(wrapper.find('.change').exists()).toBe(false)
  await wrapper.setProps({ access: { ...access, bucketID: 'two' } })
  expect(dialog.close).toHaveBeenCalledOnce()
  expect(wrapper.text()).not.toContain(other.name)
  expect(wrapper.find('.change').exists()).toBe(false)
  wrapper.unmount()
})

it('loads the signed first parent without reading files, then cancels a single version delta', async () => {
  const main = { name: 'main', kind: 'main', root: 'merged', commit_id: 'm' }
  fetchBranchCommit.mockResolvedValueOnce({
    id: 'm', root: main.root, base_root: 'parent-root', parents: ['parent', 'candidate'], signer: 'gateway'
  })
  branchChanges.mockClear()
  let finish
  branchChanges.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const wrapper = mount(BucketBranches, { props: {
    authorize: vi.fn(), loadBranches: async () => [main], access: { bucketID: 'one' },
    createWriter, writable: true
  } })
  wrapper.get('dialog').element.showModal = vi.fn()
  await wrapper.get('.branches-trigger').trigger('click')
  await flushPromises()
  expect(wrapper.find('.previous-version').exists()).toBe(false)
  expect(fetchBranchCommit).toHaveBeenLastCalledWith(expect.anything(), { commit_id: 'parent', root: 'parent-root' })
  expect(branchChanges).not.toHaveBeenCalled()
  const versions = wrapper.findAll('.version-toggle')
  expect(versions).toHaveLength(2)
  await versions[1].trigger('click')
  await flushPromises()
  expect(branchChanges).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'base', 'parent-root', writer, expect.any(Function))
  const signal = branchChanges.mock.calls[0][0].signal
  await wrapper.get('.delta-progress button').trigger('click')
  expect(signal.aborted).toBe(true)
  finish([{ path: 'stale', status: 'Added' }])
  await flushPromises()
  expect(wrapper.find('.change').exists()).toBe(false)
  expect(wrapper.find('.delta-progress').exists()).toBe(false)
  wrapper.unmount()
})

it('lets a reader open only an explicitly selected verified copy, with no write or comparison', async () => {
  const main = { name: 'main', kind: 'main', root: 'current', commit_id: 'new' }
  const saved = { name: 'conflicts/me/edit', kind: 'conflict', root: 'saved', commit_id: 'old' }
  const openVersion = vi.fn()
  branchChanges.mockClear()
  const wrapper = mount(BucketBranches, { props: {
    authorize: vi.fn(), loadBranches: async () => [main, saved], access: { bucketID: 'one' },
    root: main.root, writable: false, openVersion, selectionLocked: true
  } })
  const dialog = wrapper.get('dialog').element
  dialog.showModal = vi.fn()
  dialog.close = vi.fn()
  await wrapper.get('.branches-trigger').trigger('click')
  await flushPromises()
  await wrapper.get('select').setValue(saved.name)
  await flushPromises()
  await wrapper.get('.version-toggle').trigger('click')
  expect(openVersion).not.toHaveBeenCalled()
  expect(wrapper.get('.version-delta button').element.disabled).toBe(true)
  await wrapper.setProps({ selectionLocked: false })
  await wrapper.get('.version-delta button').trigger('click')
  expect(openVersion).toHaveBeenCalledExactlyOnceWith('saved')
  expect(branchChanges).not.toHaveBeenCalled()
  expect(dialog.close).toHaveBeenCalledOnce()
  wrapper.unmount()
})

it('loads five signed versions at a time and stops at the first commit without loading deltas', async () => {
  const main = { name: 'main', kind: 'main', root: 'r11', commit_id: 'c11' }
  fetchBranchCommit.mockClear()
  branchChanges.mockClear()
  for (let i = 11; i > 0; i--) {
    fetchBranchCommit.mockResolvedValueOnce({
      id: 'c' + i, root: 'r' + i, base_root: 'r' + (i - 1), parents: i > 1 ? ['c' + (i - 1)] : []
    })
  }
  const wrapper = mount(BucketBranches, { props: {
    authorize: vi.fn(), loadBranches: async () => [main], access: { bucketID: 'one' },
    createWriter, writable: true
  } })
  wrapper.get('dialog').element.showModal = vi.fn()
  for (const count of [5, 10, 11]) {
    await wrapper.get(count === 5 ? '.branches-trigger' : '.previous-version').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('.version-toggle')).toHaveLength(count)
    expect(fetchBranchCommit).toHaveBeenCalledTimes(count)
    expect(fetchBranchCommit.mock.lastCall[1]).toMatchObject({ commit_id: 'c' + (12 - count), root: 'r' + (12 - count) })
    expect(branchChanges).not.toHaveBeenCalled()
  }
  expect(wrapper.find('.previous-version').exists()).toBe(false)
  wrapper.unmount()
})

it('keeps the signed history readable without requesting writer data for a reader', async () => {
  const main = { name: 'main', kind: 'main', root: 'a', commit_id: 'a' }
  const createWriter = vi.fn()
  const wrapper = mount(BucketBranches, { props: {
    authorize: vi.fn(), loadBranches: async () => [main], access: { bucketID: 'one' },
    createWriter, writable: false
  } })
  wrapper.get('dialog').element.showModal = vi.fn()
  await wrapper.get('.branches-trigger').trigger('click')
  await flushPromises()
  await wrapper.get('.version-toggle').trigger('click')
  await flushPromises()
  expect(wrapper.text()).toContain('requires write access')
  expect(wrapper.find('form').exists()).toBe(false)
  expect(createWriter).not.toHaveBeenCalled()
  wrapper.unmount()
})

it('requests only the latest commit until the reader expands history', async () => {
  accountRequest.mockResolvedValueOnce({bucket_id:'one',history:'latest'})
  fetchBranchCommit.mockClear()
  fetchBranchCommit.mockResolvedValueOnce({id:'new',root:'r1',parents:['old'],base_root:'r0'})
  const main = {name:'main',kind:'main',root:'r1',commit_id:'new'}
  const wrapper = mount(BucketBranches, {props:{
    authorize:vi.fn(), loadBranches:async () => [main], access:{bucketID:'one'}, root:'r1', writable:false
  }})
  wrapper.get('dialog').element.showModal = vi.fn()
  await wrapper.get('.branches-trigger').trigger('click')
  await flushPromises()
  expect(fetchBranchCommit).toHaveBeenCalledTimes(1)
  expect(wrapper.get('.previous-version').text()).toContain('Show history')
  await wrapper.get('.previous-version').trigger('click')
  await flushPromises()
  expect(fetchBranchCommit).toHaveBeenCalledTimes(2)
  wrapper.unmount()
})
