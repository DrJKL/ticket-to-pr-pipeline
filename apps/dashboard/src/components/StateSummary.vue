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
  TICKET_STATES.filter((s) => !['DONE', 'ABANDONED', 'FAILED'].includes(s))
)

const getStateColor = (state: TicketState): string => {
  const colors: Record<TicketState, string> = {
    INTAKE: 'bg-blue-100 text-blue-800 border-blue-200',
    RESEARCH: 'bg-blue-100 text-blue-800 border-blue-200',
    PLANNING: 'bg-blue-100 text-blue-800 border-blue-200',
    IMPLEMENTATION: 'bg-amber-100 text-amber-800 border-amber-200',
    PR_CREATED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    DONE: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    BLOCKED: 'bg-red-100 text-red-800 border-red-200',
    ABANDONED: 'bg-gray-100 text-gray-800 border-gray-200',
    FAILED: 'bg-red-100 text-red-800 border-red-200',
  }
  return colors[state]
}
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
        <span class="text-xs font-medium uppercase tracking-wide">{{ state }}</span>
      </Card>
    </button>
  </div>
</template>
