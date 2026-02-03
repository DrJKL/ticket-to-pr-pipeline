<script setup lang="ts">
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { TICKET_STATES, type TicketState } from '@/lib/api/types'

interface Props {
  modelValue?: TicketState | ''
}

defineProps<Props>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: TicketState | ''): void
}>()

const handleChange = (value: unknown) => {
  const strValue = typeof value === 'string' ? value : ''
  emit('update:modelValue', strValue as TicketState | '')
}
</script>

<template>
  <div class="flex items-center gap-2">
    <label class="text-sm font-medium text-muted-foreground">Filter by state:</label>
    <Select
      :model-value="modelValue || 'all'"
      @update:model-value="(v) => handleChange(v === 'all' ? '' : v)"
    >
      <SelectTrigger class="w-48">
        <SelectValue placeholder="Select state" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All states</SelectItem>
        <SelectItem v-for="state in TICKET_STATES" :key="state" :value="state">
          {{ state }}
        </SelectItem>
      </SelectContent>
    </Select>
  </div>
</template>
