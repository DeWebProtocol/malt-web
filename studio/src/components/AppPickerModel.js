import { searchTerms } from '../i18n/todo-listing.js'
import { migrationPlan } from '../apps/migration.mjs'
import { getCatalog, getPackage, inspectRelease, pickerReleases } from '../apps/packages.mjs'
import { transportLimit } from '../../../studio-apps/release.mjs'
import { cell, derived, bindings } from '../state/store.js'

// The review service reserves both IDs. App names and ID prefixes cannot
// establish ownership.
const officialPublishers = new Set(['studio', 'malt'])
export function publisherName(id) {
  return officialPublishers.has(id) ? 'MALT' : id
}

export function createAppPickerModel(props, effects) {
  const selection = {
    get value() {
      return props.modelValue
    },
    set value(next) {
      props.onUpdateModelValue(next)
    }
  }
  const catalog = cell([])
  const loading = cell(!props.localOnly)
  const query = cell('')
  const tag = cell('')
  const tags = derived(() => [...new Set(catalog.value.flatMap((entry) => entry.tagIds))].sort())
  const results = derived(() => {
    const term = query.value.trim().toLowerCase()
    return catalog.value.filter(
      ({ manifest, tagIds, publisherId }) =>
        (!tag.value || tagIds.includes(tag.value)) &&
        [manifest.id, manifest.name, manifest.description, publisherId, publisherName(publisherId), ...tagIds, ...searchTerms(manifest,publisherId,tagIds)].some((text) =>
          text.toLowerCase().includes(term)
        )
    )
  })
  const groups = derived(() => {
    if (props.current) return [{ title: '', items: results.value }]
    const official = [], thirdParty = []
    for (const item of results.value) {
      const group = officialPublishers.has(item.publisherId) ? official : thirdParty
      group.push(item)
    }
    return [
      { title: 'MALT apps', items: official, empty: 'No MALT apps available yet.' },
      { title: 'Third-party apps', items: thirdParty, empty: 'No third-party apps available yet.' }
    ]
  })
  const loadingPackage = cell(false)
  const failure = cell('')
  const input = cell()
  const controller = new AbortController()
  effects.start(async () => {
    if (props.localOnly) return
    try {
      const entries = await getCatalog(controller.signal)
      catalog.value = pickerReleases(entries, props.current)
    } catch {
      failure.value = 'Store unavailable. You can still preview a local release.'
    } finally {
      loading.value = false
    }
  })
  effects.stop(() => controller.abort())

  async function select(load) {
    if (loadingPackage.value || props.disabled) return
    failure.value = ''
    selection.value = null
    loadingPackage.value = true
    try {
      const app = await load()
      if (controller.signal.aborted) return
      if (props.current && app.pkg.manifest.id !== props.current.pkg.manifest.id) {
        throw new Error('Select a release of ' + props.current.pkg.manifest.id + '.')
      }
      if (props.current && app.pkg.manifest.dataVersion !== props.current.pkg.manifest.dataVersion) {
        migrationPlan(props.current, app)
      }
      selection.value = app
    } catch (err) {
      failure.value = err instanceof SyntaxError ? 'Invalid package JSON.' : err.message
    } finally {
      loadingPackage.value = false
    }
  }

  function importFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    select(async () => {
      if (file.size > transportLimit) throw new Error('Studio release exceeds 16 MiB')
      return inspectRelease(new Uint8Array(await file.arrayBuffer()))
    })
  }
  return bindings(
    { selection, catalog, loading, query, tag, tags, results, groups, loadingPackage, failure, input },
    { controller, select, importFile, getPackage },
    ['input']
  )
}
