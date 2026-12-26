import { useImperativeHandle, useLayoutEffect, useState } from 'react'
import { computed, observable, reaction, runInAction, compareShallow } from 'mobx'

// Snapshots, SDK objects and file handles must retain identity. Never proxy
// their contents. A change publishes a replacement snapshot.
export function cell(initial) {
  const box = observable.box(initial, { deep: false })
  return {
    get value() {
      return box.get()
    },
    set value(next) {
      runInAction(() => box.set(next))
    }
  }
}

export function derived(read) {
  const result = computed(read)
  return {
    get value() {
      return result.get()
    }
  }
}

export function bindings(fields, actions, elementNames = []) {
  const domFields = new Set(elementNames)
  for (const [key, field] of Object.entries(fields)) {
    Object.defineProperty(actions, key, {
      get: () => field.value,
      set: (next) => {
        field.value = next
      }
    })
    if (domFields.has(key))
      actions[key + 'Ref'] = (node) => {
        field.value = node
      }
  }
  return actions
}

export async function afterRender() {
  await Promise.resolve()
  await Promise.resolve()
}

function lifecycle() {
  const starts = [],
    stops = [],
    observers = []
  function observe(source, effect, options = {}) {
    const read = (field) => (typeof field === 'function' ? field() : field.value)
    observers.push(() => {
      let cleanup
      const dispose = reaction(
        () => (Array.isArray(source) ? source.map(read) : read(source)),
        (value, previous) => {
          cleanup?.()
          cleanup = undefined
          effect(value, previous, (fn) => {
            cleanup = fn
          })
        },
        {
          fireImmediately: options.immediate,
          equals: Array.isArray(source) ? compareShallow : Object.is,
          scheduler: queueMicrotask
        }
      )
      return () => {
        dispose()
        cleanup?.()
      }
    })
  }
  return {
    start: (fn) => starts.push(fn),
    stop: (fn) => stops.push(fn),
    observe,
    mount() {
      const disposers = observers.map((start) => start())
      starts.forEach((start) => start())
      return () => {
        disposers.forEach((dispose) => dispose())
        stops.forEach((stop) => stop())
      }
    }
  }
}

export function useModel(create, { ref, ...input }) {
  const [instance] = useState(() => {
    const effects = lifecycle()
    const props = observable.object(input, {}, { deep: false })
    return { model: create(props, effects), effects, props }
  })
  useImperativeHandle(ref, () => instance.model, [instance])
  useLayoutEffect(() => {
    runInAction(() => {
      for (const key of Object.keys(instance.props)) if (!(key in input)) delete instance.props[key]
      Object.assign(instance.props, input)
    })
  })
  useLayoutEffect(() => instance.effects.mount(), [instance])
  return instance.model
}
