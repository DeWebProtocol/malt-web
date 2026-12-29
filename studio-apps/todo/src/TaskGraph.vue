<script setup>
import { computed } from 'vue'
import { openBackground } from './interactions.mjs'
const props = defineProps({ tree: Object, writable: Boolean })
const emit = defineEmits(['open','edit','split'])
const root = defineModel('root', { default:'' })
const diagram = computed(() => {
  const nodes = new Map(), lines = [], layers = []
  function visit(t) {
    if (nodes.has(t.id)) return nodes.get(t.id)
    const inputs = [...t.children, ...(t.dependsOn || []).map(id => props.tree.nodes.get(id))]
    const prev = inputs.map(visit)
    const layer = Math.max(0,...prev.map(p => p.layer + 1))
    const center = prev.length ? Math.round(prev.reduce((n,p) => n + p.row, 0) / prev.length) : 0
    const row = Math.max(layers[layer] || 0, center)
    layers[layer] = row + 1
    const node = { t, layer, row, x: layer * 248 + 4, y: row * 105 + 4 }
    nodes.set(t.id,node)
    prev.forEach((p,i) => lines.push({
      dependency:i>=t.children.length,
      d: layer === p.layer + 1
        ? 'M'+(p.x+182)+' '+(p.y+40)+' C'+(p.x+224)+' '+(p.y+40)+' '+(node.x-42)+' '+(node.y+40)+' '+(node.x-4)+' '+(node.y+40)
        : 'M'+(p.x+182)+' '+(p.y+40)+' h25 V'+(p.y+92)+' H'+(node.x-29)+' V'+(node.y+40)+' h25'
    }))
    return node
  }
  const selected = props.tree.roots.find(t=>t.id===root.value)
  if (selected) visit(selected)
  else props.tree.roots.forEach(visit)
  return { nodes:[...nodes.values()], lines, width: Math.max(190,layers.length*248-58), height: Math.max(1,...layers)*105 }
})
</script>
<template>
  <div class="dayline">
    <small>实线表示子任务汇入目标，虚线表示前置依赖。点编辑可连线。</small>
    <select aria-label="聚焦目标" v-model="root">
      <option value="">全部目标</option><option v-for="t in tree.roots" :key="t.id" :value="t.id">{{ t.title }}</option>
    </select>
  </div>
  <div class="graph" v-if="diagram.nodes.length">
    <div :style="{width:diagram.width+'px',height:diagram.height+'px',position:'relative'}">
      <svg :width="diagram.width" :height="diagram.height" aria-hidden="true">
        <defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10" fill="#55847a"/></marker></defs>
        <path v-for="(line,i) in diagram.lines" :key="i" :d="line.d" marker-end="url(#arrow)" stroke-width="1.6" fill="none" :stroke="line.dependency?'#af713b':'#73a298'" :stroke-dasharray="line.dependency?'5 3':null"/>
      </svg>
      <div class="node clickable" v-for="{t,x,y} in diagram.nodes" :key="t.id" :style="{left:x+'px',top:y+'px'}" :class="{blocked:t.blockers.length,complete:t.done}"
        @click="openBackground($event, id => emit('open',id), t.id)">
        <button :title="t.title" @click="$emit('open',t.id)">{{ t.title }}</button>
        <div><small>{{ t.done?'已完成':t.blockers.length?'受阻 '+t.blockers.length:t.children.length?t.finished+'/'+t.total:t.stage==='waiting'?'等待中':t.stage==='review'?'待验收':t.inProgress?'进行中':'可执行' }}</small>
          <button v-if="writable" @click="$emit('edit',t.id)">编辑</button>
          <button v-if="writable && t.path.length<4 && (t.parentId || tree.roots.includes(t))" @click="$emit('split',t.id)">拆分</button>
        </div>
      </div>
    </div>
  </div>
  <p v-else class="empty">新建一个目标，再拆成子任务。</p>
</template>
