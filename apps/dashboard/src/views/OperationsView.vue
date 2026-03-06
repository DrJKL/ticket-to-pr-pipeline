<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowLeft, RefreshCw } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import OrchestratorControls from '@/components/OrchestratorControls.vue'
import CostDashboard from '@/components/CostDashboard.vue'
import AlertBanner from '@/components/AlertBanner.vue'
import { getAlerts, acknowledgeAlert } from '@/lib/api/orchestrator'
import type { CostAlert } from '@/lib/api/orchestrator'

const alerts = ref<CostAlert[]>([])
const alertsLoading = ref(true)

let refreshInterval: ReturnType<typeof setInterval> | null = null

async function fetchAlerts() {
  try {
    alertsLoading.value = true
    const data = await getAlerts()
    alerts.value = data.alerts.filter((a) => !a.acknowledged)
  } catch {
    // Silently fail — alerts are non-critical
  } finally {
    alertsLoading.value = false
  }
}

async function handleAcknowledge(alertId: string) {
  try {
    await acknowledgeAlert(alertId)
    alerts.value = alerts.value.filter((a) => a.id !== alertId)
  } catch {
    // Silently fail
  }
}

onMounted(() => {
  fetchAlerts()
  refreshInterval = setInterval(fetchAlerts, 60_000)
})

onUnmounted(() => {
  if (refreshInterval) clearInterval(refreshInterval)
})
</script>

<template>
  <div class="min-h-screen bg-background text-foreground transition-colors">
    <header class="border-b bg-card">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-4">
            <RouterLink to="/">
              <Button variant="ghost" size="sm">
                <ArrowLeft class="h-4 w-4 mr-2" />
                Dashboard
              </Button>
            </RouterLink>
            <h1 class="text-xl font-semibold font-mono tracking-tight">Operations</h1>
          </div>
          <Button variant="outline" size="sm" @click="fetchAlerts">
            <RefreshCw class="h-4 w-4 mr-2" />
            Refresh
          </Button>
        </div>
      </div>
    </header>

    <main class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <!-- Alerts -->
      <AlertBanner :alerts="alerts" @acknowledge="handleAcknowledge" />

      <!-- Two-column layout -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <OrchestratorControls />
        <CostDashboard />
      </div>
    </main>
  </div>
</template>
