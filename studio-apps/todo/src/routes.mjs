import { computed, onMounted, onUnmounted, ref } from 'vue'

// The iframe has its own document history. A push records exactly one
// browser step and leaves the parent Studio URL and SDK session intact.
export function readPage(hash) {
  const match = /^#\/(list|task)\/([a-z0-9-]{1,64})$/.exec(hash)
  if (match) return { view: match[1], id: match[2] }
  const view = hash ? hash.slice(2) : 'now'
  return { view: ['now','today','inbox','board','calendar','graph','waiting','next','habits','review'].includes(view) ? view : 'tree', id: null }
}

export function usePages(editing, blocked) {
  const route = ref(readPage(location.hash))
  const taskId = computed(() => route.value.view === 'task' ? route.value.id : null)
  const listId = computed(() => route.value.view === 'list' ? route.value.id : null)
  const flat = computed(() => route.value.view === 'next')
  function navigate(view, id = null, replace = false) {
    const hash = '#/' + view + (id ? '/' + id : '')
    if (hash !== location.hash) history[replace ? 'replaceState' : 'pushState'](null, '', hash)
    route.value = readPage(hash)
  }
  function restore() {
    const next = readPage(location.hash)
    if (route.value.view === next.view && route.value.id === next.id) return
    if (editing.value) {
      navigate(route.value.view, route.value.id)
      blocked()
      return
    }
    route.value = next
  }
  onMounted(() => window.addEventListener('popstate', restore))
  onUnmounted(() => window.removeEventListener('popstate', restore))
  return { taskId, listId, flat, navigate, view: computed(() => route.value.view) }
}
