import { computed, onMounted, onUnmounted, shallowRef } from 'vue'

// The iframe has its own document history. A push records exactly one
// browser step and leaves the parent Studio URL and SDK session intact.
export function readPage(hash) {
  const match = /^#\/(list|task)\/([a-z0-9-]{1,64})$/.exec(hash)
  if (match) return { view: match[1], id: match[2] }
  const view = !hash || hash==='#/now' ? 'today' : hash.slice(2)
  return { view: ['today','inbox','board','calendar','graph','next','habits','review'].includes(view) ? view : 'tree', id: null }
}

// A detail is one history layer above its source. Following a subtask or
// breadcrumb changes that layer, so returning never pushes a duplicate list.
// Only entries created by this live document can request a browser Back.
export function createPages(win, editing, blocked, snapshot, render) {
  const { location, history } = win
  const session = crypto.randomUUID()
  const initial = readPage(location.hash)
  const entry = shallowRef({ ...initial, session, hash:location.hash || '#/today' })
  const returning = shallowRef(false)
  const source = computed(() => entry.value.source ?? { view:'tree', id:null })
  const taskId = computed(() => entry.value.view === 'task' ? entry.value.id : null)
  const listId = computed(() => entry.value.view === 'list' ? entry.value.id : null)
  const view = computed(() => entry.value.view)
  const flat = computed(() => view.value === 'next')
  function display(next) {
    entry.value = next
    returning.value = false
    render(next.position)
  }
  function navigate(view, id = null, replace = false) {
    const hash = '#/' + view + (id ? '/' + id : '')
    const previous = entry.value
    if (hash === previous.hash) return
    if (!replace && previous.source?.view === view && previous.source.id === id) return backToSource()
    const next = { ...readPage(hash), hash, session }
    if (view === 'task') {
      if (previous.view === 'task') {
        replace = true
        next.source = previous.source
      } else if (!replace) {
        next.source = { view:previous.view, id:previous.id }
      }
    }
    if (!replace) {
      history.replaceState({ ...previous, position:snapshot() }, '', previous.hash)
    }
    history[replace ? 'replaceState' : 'pushState'](next, '', hash)
    display(next)
  }
  function backToSource() {
    if (returning.value) return
    if (entry.value.source && history.state?.session === session && history.state.hash === entry.value.hash) {
      returning.value = true
      history.back()
    } else {
      navigate(source.value.view, source.value.id, true)
    }
  }
  function restore() {
    const previous = entry.value
    if (previous.hash === location.hash) return
    if (editing.value) {
      history.pushState(previous, '', previous.hash)
      blocked()
      return
    }
    const saved = history.state
    const hash = location.hash || '#/today'
    display(saved?.session === session && saved.hash === hash ? saved : { ...readPage(hash), hash, session })
  }
  return { taskId, listId, flat, navigate, view, source, returning, backToSource, restore }
}

export function usePages(...args) {
  const pages = createPages(window, ...args)
  const restoration = history.scrollRestoration
  onMounted(() => {
    history.scrollRestoration = 'manual'
    window.addEventListener('popstate', pages.restore)
  })
  onUnmounted(() => {
    history.scrollRestoration = restoration
    window.removeEventListener('popstate', pages.restore)
  })
  return pages
}
