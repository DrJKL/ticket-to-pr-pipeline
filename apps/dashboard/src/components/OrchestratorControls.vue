<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Loader2, Play, Pause, Shield, ShieldAlert, Activity } from 'lucide-vue-next'
import { getOrchestratorStatus, pauseWorkflow, resumeWorkflow } from '@/lib/api/orchestrator'
import type { OrchestratorStatus } from '@/lib/api/orchestrator'

const status = ref<OrchestratorStatus | null>(null)
const loading = ref(true)
const actionLoading = ref<string | null>(null)
const error = ref<string | null>(null)

async function fetchStatus() {
  try {
    loading.value = true
    error.value = null
    status.value = await getOrchestratorStatus()
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Failed to fetch status'
  } finally {
    loading.value = false
  }
}

async function toggleWorkflow(workflow: 'all' | 'reviews' | 'tickets') {
  if (!status.value) return
  actionLoading.value = workflow
  try {
    const isPaused = status.value.paused[workflow]
    const result = isPaused ? await resumeWorkflow(workflow) : await pauseWorkflow(workflow)
    status.value = { ...status.value, paused: result.paused }
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Action failed'
  } finally {
    actionLoading.value = null
  }
}

onMounted(fetchStatus)
</script>

<template>
  <Card class="p-6">
    <h3 class="text-lg font-semibold mb-4 flex items-center gap-2">
      <Activity class="h-5 w-5" />
      Orchestrator Controls
    </h3>

    <div v-if="loading" class="flex items-center justify-center py-8">
      <Loader2 class="h-6 w-6 animate-spin text-muted-foreground" />
    </div>

    <div v-else-if="error" class="text-sm text-destructive">{{ error }}</div>

    <div v-else-if="status" class="space-y-4">
      <!-- Mode & Status -->
      <div class="flex items-center gap-4 pb-4 border-b">
        <div class="flex items-center gap-2">
          <Shield v-if="status.mode === 'shadow'" class="h-4 w-4 text-amber-500" />
          <ShieldAlert v-else class="h-4 w-4 text-emerald-500" />
          <span class="text-sm font-medium uppercase">{{ status.mode }}</span>
        </div>
        <span class="text-xs text-muted-foreground">
          Uptime: {{ Math.floor(status.uptime / 3600) }}h
          {{ Math.floor((status.uptime % 3600) / 60) }}m
        </span>
      </div>

      <!-- Kill Switch (All) -->
      <div
        class="flex items-center justify-between p-3 rounded-lg border"
        :class="
          status.paused.all
            ? 'border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-950'
            : 'border-border'
        "
      >
        <div>
          <div class="font-medium text-sm">Global Kill Switch</div>
          <div class="text-xs text-muted-foreground">Pause all orchestrator activity</div>
        </div>
        <div class="flex items-center gap-2">
          <Loader2 v-if="actionLoading === 'all'" class="h-4 w-4 animate-spin" />
          <Button
            v-else
            :variant="status.paused.all ? 'default' : 'destructive'"
            size="sm"
            @click="toggleWorkflow('all')"
          >
            <Play v-if="status.paused.all" class="h-4 w-4 mr-1" />
            <Pause v-else class="h-4 w-4 mr-1" />
            {{ status.paused.all ? 'Resume All' : 'Pause All' }}
          </Button>
        </div>
      </div>

      <!-- Individual Workflows -->
      <div
        v-for="wf in ['reviews', 'tickets'] as const"
        :key="wf"
        class="flex items-center justify-between p-3 rounded-lg border"
      >
        <div>
          <div class="font-medium text-sm capitalize">{{ wf }}</div>
          <div class="text-xs text-muted-foreground">
            {{ wf === 'reviews' ? 'Code review pipeline' : 'New ticket intake pipeline' }}
          </div>
        </div>
        <div class="flex items-center gap-3">
          <span
            :class="[
              'text-xs font-medium',
              status.paused[wf] ? 'text-red-600' : 'text-emerald-600',
            ]"
          >
            {{ status.paused[wf] ? 'Paused' : 'Active' }}
          </span>
          <Switch
            :checked="!status.paused[wf]"
            :disabled="status.paused.all || actionLoading === wf"
            @update:checked="toggleWorkflow(wf)"
          />
        </div>
      </div>
    </div>
  </Card>
</template>
