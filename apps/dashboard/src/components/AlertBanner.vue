<script setup lang="ts">
import { AlertTriangle, X, Bell } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import type { CostAlert } from '@/lib/api/orchestrator'

defineProps<{
  alerts: CostAlert[]
}>()

const emit = defineEmits<{
  acknowledge: [alertId: string]
}>()

function severityClass(severity: string) {
  return severity === 'critical'
    ? 'bg-red-50 border-red-200 text-red-800 dark:bg-red-950 dark:border-red-800 dark:text-red-200'
    : 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950 dark:border-amber-800 dark:text-amber-200'
}
</script>

<template>
  <div v-if="alerts.length > 0" class="space-y-2">
    <div
      v-for="alert in alerts"
      :key="alert.id"
      :class="[
        'flex items-center justify-between p-3 rounded-lg border',
        severityClass(alert.severity),
      ]"
    >
      <div class="flex items-center gap-2">
        <AlertTriangle v-if="alert.severity === 'critical'" class="h-4 w-4 flex-shrink-0" />
        <Bell v-else class="h-4 w-4 flex-shrink-0" />
        <span class="text-sm font-medium">{{ alert.message }}</span>
      </div>
      <Button variant="ghost" size="sm" @click="emit('acknowledge', alert.id)">
        <X class="h-4 w-4" />
      </Button>
    </div>
  </div>
</template>
