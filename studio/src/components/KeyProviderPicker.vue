<script setup>
import { computed, onUnmounted, ref, watch } from 'vue'

const props = defineProps({
  modelValue: { type: String, required: true },
  disabled: Boolean,
  customName: { type: String, default: '' },
  probe: { type: Function, required: true }
})
const emit = defineEmits(['update:modelValue'])
const managed = computed(() => Boolean(props.customName) || props.modelValue === 'custom')
const detection = ref('checking')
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

watch([managed, () => props.probe], refresh, { immediate: true })
onUnmounted(() => { attempt++ })
</script>

<template>
  <section class="providers malt-app__passkeys" aria-label="Key provider">
    <div>
      <h3>Key provider</h3>
      <p v-if="managed">Your host manages signing with <strong>{{ customName || 'a custom provider' }}</strong>.</p>
      <p v-else>Choose where this browser keeps your signing keys.</p>
    </div>
    <template v-if="!managed">
      <div class="malt-app__passkey-list">
        <div>
          <div>
            <strong>MALT Extension</strong> <span class="recommended">Recommended</span>
            <p>Keep keys separate from the Console.</p>
            <small>
              <a href="https://github.com/DeWebProtocol/malt-extension/tree/e95476f9493c38fda995145beffcf68cb828680b#build-and-install" target="_blank" rel="noopener noreferrer">Installation guide</a>
              · Developer preview · Load unpacked
            </small>
          </div>
          <button type="button" aria-label="Use MALT Extension" :aria-pressed="modelValue === 'extension'"
            :disabled="disabled || modelValue === 'extension' || detection !== 'available'"
            @click="emit('update:modelValue', 'extension')">
            {{ modelValue === 'extension' ? 'Selected' : 'Use extension' }}
          </button>
        </div>
        <div>
          <div>
            <strong>Built-in provider</strong>
            <p>Store keys in this browser. No installation needed.</p>
          </div>
          <button type="button" aria-label="Use built-in provider" :aria-pressed="modelValue === 'builtin'"
            :disabled="disabled || modelValue === 'builtin'" @click="emit('update:modelValue', 'builtin')">
            {{ modelValue === 'builtin' ? 'Selected' : 'Use built-in' }}
          </button>
        </div>
      </div>
      <div class="availability">
        <span role="status">
          <template v-if="detection === 'checking'">Checking for MALT Extension…</template>
          <template v-else-if="detection === 'available'">MALT Extension detected.</template>
          <template v-else-if="detection === 'failed'">Could not reach MALT Extension.</template>
          <template v-else>MALT Extension not detected.</template>
        </span>
        <button type="button" :disabled="disabled || detection === 'checking'" @click="refresh">Check again</button>
      </div>
      <p>
        Finish pending writes before switching. Each provider has its own keys and app permissions.
        Encrypted Buckets always open in MALT Extension, regardless of this choice.
      </p>
    </template>
  </section>
</template>

<style scoped>
.providers { min-width: 0; max-width: 680px; overflow-wrap: anywhere; }
.providers p, .providers small { color: var(--malt-gh-muted); }
.providers a { color: var(--malt-gh-link); }
.providers button { flex-shrink: 0; }
.providers .recommended { display: inline-block; margin-left: 4px; color: var(--malt-gh-success); font-size: 12px; }
.availability { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
@media (max-width: 640px) {
  .malt-app__passkey-list > div { flex-direction: column; align-items: start; }
}
</style>
