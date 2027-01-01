import { cell, derived, bindings } from '../state/store.js'
export function createKeyProviderPickerModel(props, effects) {
  const managed = derived(() => Boolean(props.customName) || props.modelValue === 'custom')
  const detection = cell('checking')
  let attempt = 0

  async function refresh() {
    const current = ++attempt
    if (managed.value) return
    detection.value = 'checking'
    try {
      const detected = await props.probe()
      if (current === attempt) detection.value = detected === true ? 'available' : 'missing'
    } catch {
      if (current === attempt) detection.value = 'failed'
    }
  }

  effects.observe([managed, () => props.probe], refresh, { immediate: true })
  effects.stop(() => {
    attempt++
  })
  return bindings({ managed, detection }, { refresh })
}
