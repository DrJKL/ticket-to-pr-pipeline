<script setup lang="ts">
import { computed } from 'vue'
import { Badge } from '@/components/ui/badge'
import type { TicketState } from '@/lib/api/types'

interface Props {
  state: TicketState
}

const props = defineProps<Props>()

const stateConfig: Record<
  TicketState,
  { variant: 'default' | 'secondary' | 'destructive' | 'outline'; label: string; class?: string }
> = {
  INTAKE: {
    variant: 'secondary',
    label: 'Intake',
    class: 'bg-blue-100 text-blue-800 border-blue-200',
  },
  RESEARCH: {
    variant: 'secondary',
    label: 'Research',
    class: 'bg-blue-100 text-blue-800 border-blue-200',
  },
  PLANNING: {
    variant: 'secondary',
    label: 'Planning',
    class: 'bg-blue-100 text-blue-800 border-blue-200',
  },
  IMPLEMENTATION: {
    variant: 'secondary',
    label: 'Implementing',
    class: 'bg-amber-100 text-amber-800 border-amber-200',
  },
  PR_CREATED: {
    variant: 'secondary',
    label: 'PR Created',
    class: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  DONE: {
    variant: 'secondary',
    label: 'Done',
    class: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  BLOCKED: { variant: 'destructive', label: 'Blocked' },
  ABANDONED: { variant: 'secondary', label: 'Abandoned' },
  FAILED: { variant: 'destructive', label: 'Failed' },
}

const config = computed(
  () => stateConfig[props.state] || { variant: 'outline' as const, label: props.state }
)
</script>

<template>
  <Badge :variant="config.variant" :class="config.class">
    {{ config.label }}
  </Badge>
</template>
