import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import BucketBranches from '../src/components/BucketBranches.vue'
import { createBucketBranch } from '../src/lib/malt-client.mjs'
import { branchChanges } from '../src/lib/branch-changes.mjs'

vi.mock('../src/lib/malt-client.mjs', () => ({
  fetchBranchCommit: vi.fn(async (_, ref) => ({
    id: ref.commit_id, root: ref.root, base_root: 'base', format: 'ssh',
    signing_device: { method: 'device', label: 'Office laptop', name: 'Travel computer', key_id: 'key_test', credential_id: 'login_123' }
  })),
  createBucketBranch: vi.fn()
}))
vi.mock('../src/lib/branch-changes.mjs', () => ({ branchChanges: vi.fn() }))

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
    verify: (_, operation) => operation('verifier'), writable: true
  } })
  wrapper.get('dialog').element.showModal = vi.fn()
  await wrapper.get('.branches-trigger').trigger('click')
  await flushPromises()
  expect(authorize).toHaveBeenCalledWith('read')
  expect(wrapper.text()).toContain('docs/a.txt')
  for (const field of ['Office laptop', 'Travel computer', 'SSH Ed25519', 'key_test', 'Device login', 'login_123']) {
    expect(wrapper.get('.signing-device').text()).toContain(field)
  }
  expect(branchChanges).toHaveBeenCalledWith(expect.anything(), 'base', conflict.root, 'verifier')
  await wrapper.get('form input').setValue('work')
  await wrapper.get('input[type=checkbox]').setValue(true)
  await flushPromises()
  expect(branchChanges).toHaveBeenCalledWith(expect.anything(), main.root, conflict.root, 'verifier')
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
    verify: (_, operation) => operation('verifier'), writable: false
  } })
  const dialog = wrapper.get('dialog').element
  dialog.showModal = vi.fn()
  dialog.close = vi.fn()
  await wrapper.get('.branches-trigger').trigger('click')
  await flushPromises()
  expect(wrapper.find('form').exists()).toBe(false)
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
  expect(wrapper.get('input[type=search]').element.value).toBe('')
  await wrapper.setProps({ access: { ...access, bucketID: 'two' } })
  expect(dialog.close).toHaveBeenCalledOnce()
  expect(wrapper.text()).not.toContain(other.name)
  expect(wrapper.find('.change').exists()).toBe(false)
  wrapper.unmount()
})
