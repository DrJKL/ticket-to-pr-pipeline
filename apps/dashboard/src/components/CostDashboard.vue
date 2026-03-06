<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Loader2, DollarSign, Wallet } from 'lucide-vue-next'
import { getCosts } from '@/lib/api/orchestrator'
import type { CostSummary, CostTrend } from '@/lib/api/orchestrator'

const summary = ref<CostSummary | null>(null)
const trends = ref<CostTrend[]>([])
const loading = ref(true)
const error = ref<string | null>(null)
const selectedPeriod = ref<'daily' | 'weekly' | 'monthly'>('daily')

const periodLabel = computed(() => {
  switch (selectedPeriod.value) {
    case 'daily':
      return 'Today'
    case 'weekly':
      return 'This Week'
    case 'monthly':
      return 'This Month'
    default:
      return 'Today'
  }
})

function formatCost(amount: number): string {
  return `$${amount.toFixed(2)}`
}

async function fetchCosts() {
  try {
    loading.value = true
    error.value = null
    const data = await getCosts(30)
    summary.value = data.summary
    trends.value = data.trends
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Failed to fetch costs'
  } finally {
    loading.value = false
  }
}

onMounted(fetchCosts)
</script>

<template>
  <Card class="p-6">
    <div class="flex items-center justify-between mb-4">
      <h3 class="text-lg font-semibold flex items-center gap-2">
        <DollarSign class="h-5 w-5" />
        Cost Overview
      </h3>
      <div class="flex gap-1">
        <Button
          v-for="period in ['daily', 'weekly', 'monthly'] as const"
          :key="period"
          variant="ghost"
          size="sm"
          :class="selectedPeriod === period ? 'bg-muted' : ''"
          @click="selectedPeriod = period"
        >
          {{ period === 'daily' ? 'Day' : period === 'weekly' ? 'Week' : 'Month' }}
        </Button>
      </div>
    </div>

    <div v-if="loading" class="flex items-center justify-center py-8">
      <Loader2 class="h-6 w-6 animate-spin text-muted-foreground" />
    </div>

    <div v-else-if="error" class="text-sm text-destructive">{{ error }}</div>

    <div v-else-if="summary" class="space-y-4">
      <!-- Total -->
      <div class="p-4 rounded-lg bg-muted/50">
        <div class="text-sm text-muted-foreground">{{ periodLabel }} Total</div>
        <div class="text-2xl font-bold tabular-nums">
          {{ formatCost(summary.total[selectedPeriod]) }}
        </div>
      </div>

      <!-- Breakdown -->
      <div class="grid grid-cols-3 gap-3">
        <div class="p-3 rounded-lg border">
          <div class="text-xs text-muted-foreground mb-1">GCP</div>
          <div class="text-lg font-semibold tabular-nums">
            {{ formatCost(summary.gcp[selectedPeriod]) }}
          </div>
        </div>
        <div class="p-3 rounded-lg border">
          <div class="text-xs text-muted-foreground mb-1">Amp</div>
          <div class="text-lg font-semibold tabular-nums">
            {{ formatCost(summary.amp[selectedPeriod]) }}
          </div>
        </div>
        <div class="p-3 rounded-lg border">
          <div class="text-xs text-muted-foreground mb-1">Dispatch</div>
          <div class="text-lg font-semibold tabular-nums">
            {{ formatCost(summary.dispatch[selectedPeriod]) }}
          </div>
        </div>
      </div>

      <!-- Amp Balance -->
      <div
        class="flex items-center gap-2 p-3 rounded-lg border"
        :class="
          summary.amp.balance < 50
            ? 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950'
            : ''
        "
      >
        <Wallet class="h-4 w-4 text-muted-foreground" />
        <span class="text-sm">Amp Balance:</span>
        <span class="font-semibold tabular-nums">{{ formatCost(summary.amp.balance) }}</span>
      </div>

      <!-- Trend bars (simple) -->
      <div v-if="trends.length > 0" class="pt-2">
        <div class="text-sm font-medium mb-2">30-Day Trend</div>
        <div class="flex items-end gap-0.5 h-16">
          <div
            v-for="(t, i) in trends.slice(-30)"
            :key="i"
            class="flex-1 bg-primary/60 rounded-t-sm min-w-[2px] transition-all hover:bg-primary"
            :style="{
              height: `${Math.max(4, (t.total / Math.max(...trends.map((x) => x.total))) * 100)}%`,
            }"
            :title="`${t.date}: ${formatCost(t.total)}`"
          />
        </div>
      </div>
    </div>
  </Card>
</template>
