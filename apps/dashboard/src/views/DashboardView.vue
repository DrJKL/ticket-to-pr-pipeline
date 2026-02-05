<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { listTickets, checkHealth } from '@/lib/api/client'
import type { Ticket, TicketState } from '@/lib/api/types'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import TicketCard from '@/components/TicketCard.vue'
import TicketDetail from '@/components/TicketDetail.vue'
import StateFilter from '@/components/StateFilter.vue'
import StateSummary from '@/components/StateSummary.vue'
import { RefreshCw, CheckCircle2, XCircle, Loader2, Search } from 'lucide-vue-next'

const tickets = ref<Ticket[]>([])
const allTickets = ref<Ticket[]>([])
const total = ref(0)
const loading = ref(true)
const error = ref<string | null>(null)
const selectedState = ref<TicketState | ''>('')
const searchQuery = ref('')
const autoRefresh = ref(true)
const lastUpdated = ref<Date | null>(null)
const apiHealthy = ref<boolean | null>(null)
const selectedTicket = ref<Ticket | null>(null)
const detailOpen = ref(false)

const filteredTickets = computed(() => {
  if (!searchQuery.value.trim()) return tickets.value
  const query = searchQuery.value.toLowerCase()
  return tickets.value.filter(
    (t) =>
      t.title?.toLowerCase().includes(query) ||
      t.id.toLowerCase().includes(query) ||
      t.metadata?.taskId?.toString().toLowerCase().includes(query)
  )
})

const stats = computed(() => {
  const done = allTickets.value.filter((t) => t.state === 'DONE').length
  const active = allTickets.value.filter(
    (t) => !['DONE', 'ABANDONED', 'FAILED'].includes(t.state)
  ).length
  const blocked = allTickets.value.filter((t) => t.state === 'BLOCKED').length
  return { done, active, blocked, total: allTickets.value.length }
})

let refreshInterval: ReturnType<typeof setInterval> | null = null

async function fetchTickets() {
  try {
    loading.value = true
    error.value = null

    const [filteredResult, allResult] = await Promise.all([
      listTickets({
        state: selectedState.value || undefined,
        limit: 100,
      }),
      selectedState.value ? listTickets({ limit: 100 }) : Promise.resolve(null),
    ])

    tickets.value = filteredResult.tickets
    total.value = filteredResult.total
    allTickets.value = allResult ? allResult.tickets : filteredResult.tickets
    lastUpdated.value = new Date()
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Failed to fetch tickets'
  } finally {
    loading.value = false
  }
}

async function fetchHealth() {
  try {
    const health = await checkHealth()
    apiHealthy.value = health.status === 'healthy'
  } catch {
    apiHealthy.value = false
  }
}

function openDetail(ticket: Ticket) {
  selectedTicket.value = ticket
  detailOpen.value = true
}

function setupAutoRefresh() {
  if (refreshInterval) {
    clearInterval(refreshInterval)
  }
  if (autoRefresh.value) {
    refreshInterval = setInterval(() => {
      fetchTickets()
      fetchHealth()
    }, 30000)
  }
}

watch(autoRefresh, setupAutoRefresh)
watch(selectedState, fetchTickets)

onMounted(() => {
  fetchTickets()
  fetchHealth()
  setupAutoRefresh()
})

onUnmounted(() => {
  if (refreshInterval) {
    clearInterval(refreshInterval)
  }
})
</script>

<template>
  <div class="min-h-screen bg-background">
    <!-- Header -->
    <header class="border-b bg-card">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-4">
            <h1 class="text-xl font-semibold font-mono tracking-tight">Pipeline Dashboard</h1>
            <div class="flex items-center gap-1.5">
              <span
                v-if="apiHealthy === true"
                class="flex items-center gap-1 text-xs text-emerald-600"
              >
                <CheckCircle2 class="h-3.5 w-3.5" />
                API
              </span>
              <span
                v-else-if="apiHealthy === false"
                class="flex items-center gap-1 text-xs text-red-600"
              >
                <XCircle class="h-3.5 w-3.5" />
                API
              </span>
            </div>
          </div>

          <div class="flex items-center gap-4">
            <div class="flex items-center gap-2">
              <Switch :checked="autoRefresh" @update:checked="autoRefresh = $event" />
              <label class="text-sm text-muted-foreground">Auto-refresh</label>
            </div>
            <Button variant="outline" size="sm" :disabled="loading" @click="fetchTickets">
              <RefreshCw :class="['h-4 w-4 mr-2', loading && 'animate-spin']" />
              Refresh
            </Button>
          </div>
        </div>
      </div>
    </header>

    <!-- Main Content -->
    <main class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      <!-- State Summary Cards -->
      <section class="mb-6">
        <StateSummary
          :tickets="allTickets"
          :selected-state="selectedState"
          @select="selectedState = $event"
        />
      </section>

      <!-- Stats Row -->
      <section class="mb-4 flex items-center gap-6 text-sm text-muted-foreground">
        <span
          ><strong class="text-foreground">{{ stats.total }}</strong> total</span
        >
        <span
          ><strong class="text-emerald-600">{{ stats.done }}</strong> completed</span
        >
        <span
          ><strong class="text-amber-600">{{ stats.active }}</strong> active</span
        >
        <span v-if="stats.blocked > 0" class="text-red-600">
          <strong>{{ stats.blocked }}</strong> blocked
        </span>
      </section>

      <!-- Filter Bar -->
      <section class="mb-6 flex items-center justify-between gap-4">
        <div class="flex items-center gap-4 flex-1">
          <StateFilter v-model="selectedState" />
          <div class="relative max-w-xs flex-1">
            <Search
              class="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
            />
            <Input v-model="searchQuery" placeholder="Search tickets..." class="pl-9" />
          </div>
        </div>
        <p v-if="lastUpdated" class="text-xs text-muted-foreground">
          Last updated: {{ lastUpdated.toLocaleTimeString() }}
        </p>
      </section>

      <!-- Loading State -->
      <div v-if="loading && tickets.length === 0" class="flex flex-col items-center py-12">
        <Loader2 class="h-8 w-8 animate-spin text-muted-foreground" />
        <p class="mt-4 text-sm text-muted-foreground">Loading tickets...</p>
      </div>

      <!-- Error State -->
      <Card v-else-if="error" class="p-6 border-destructive bg-destructive/10">
        <div class="flex items-start gap-3">
          <XCircle class="h-5 w-5 text-destructive flex-shrink-0" />
          <div>
            <h3 class="font-medium text-destructive">Failed to load tickets</h3>
            <p class="text-sm text-muted-foreground mt-1">{{ error }}</p>
            <Button variant="outline" size="sm" class="mt-4" @click="fetchTickets">
              Try again
            </Button>
          </div>
        </div>
      </Card>

      <!-- Empty State -->
      <Card v-else-if="filteredTickets.length === 0" class="p-12 text-center">
        <p class="text-muted-foreground">No tickets found</p>
        <p v-if="selectedState || searchQuery" class="text-sm text-muted-foreground mt-1">
          Try clearing the filter or search
        </p>
      </Card>

      <!-- Ticket List -->
      <div v-else class="space-y-2">
        <TicketCard
          v-for="ticket in filteredTickets"
          :key="ticket.id"
          :ticket="ticket"
          @click="openDetail"
        />
      </div>

      <!-- Footer Stats -->
      <p
        v-if="!loading && filteredTickets.length > 0"
        class="text-xs text-muted-foreground mt-6 text-center"
      >
        Showing {{ filteredTickets.length }}
        <span v-if="searchQuery"> matching</span>
        of {{ total }} tickets
      </p>
    </main>

    <!-- Ticket Detail Modal -->
    <TicketDetail v-model:open="detailOpen" :ticket="selectedTicket" />
  </div>
</template>
