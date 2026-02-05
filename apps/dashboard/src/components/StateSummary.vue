<script setup lang="ts">
import { computed } from 'vue'
import { Card } from '@/components/ui/card'
import { TICKET_STATES, type Ticket, type TicketState } from '@/lib/api/types'

interface Props {
  tickets: Ticket[]
  selectedState?: TicketState | ''
}

const props = defineProps<Props>()

const emit = defineEmits<{
  (e: 'select', state: TicketState | ''): void
}>()

const stateCounts = computed(() => {
  const counts: Record<TicketState, number> = {} as Record<TicketState, number>
  for (const state of TICKET_STATES) {
    counts[state] = 0
  }
  for (const ticket of props.tickets) {
    counts[ticket.state]++
  }
  return counts
})

const activeStates = computed(() =>
  TICKET_STATES.filter((s) => !['ABANDONED', 'FAILED'].includes(s))
)

const stateConfig: Record<TicketState, { color: string; label: string }> = {
  INTAKE: { color: 'bg-slate-100 text-slate-800 border-slate-200', label: 'Intake' },
  RESEARCH: { color: 'bg-blue-100 text-blue-800 border-blue-200', label: 'Research' },
  PLANNING: { color: 'bg-indigo-100 text-indigo-800 border-indigo-200', label: 'Planning' },
  IMPLEMENTATION: { color: 'bg-amber-100 text-amber-800 border-amber-200', label: 'Building' },
  PR_CREATED: { color: 'bg-purple-100 text-purple-800 border-purple-200', label: 'PR Open' },
  DONE: { color: 'bg-emerald-100 text-emerald-800 border-emerald-200', label: 'Done' },
  BLOCKED: { color: 'bg-red-100 text-red-800 border-red-200', label: 'Blocked' },
  ABANDONED: { color: 'bg-gray-100 text-gray-800 border-gray-200', label: 'Abandoned' },
  FAILED: { color: 'bg-red-100 text-red-800 border-red-200', label: 'Failed' },
}

const getStateColor = (state: TicketState): string => stateConfig[state].color
const getStateLabel = (state: TicketState): string => stateConfig[state].label
</script>

<template>
  <div class="flex flex-wrap gap-2">
    <button
      v-for="state in activeStates"
      :key="state"
      class="transition-all"
      @click="emit('select', selectedState === state ? '' : state)"
    >
      <Card
        :class="`px-4 py-2 flex flex-col items-center min-w-[100px] border-2 transition-all ${getStateColor(state)} ${selectedState === state ? 'ring-2 ring-offset-2 ring-primary' : 'hover:scale-105'}`"
      >
        <span class="text-2xl font-bold font-mono">{{ stateCounts[state] }}</span>
        <span class="text-xs font-medium tracking-wide">{{ getStateLabel(state) }}</span>
      </Card>
    </button>
  </div>
</template>
