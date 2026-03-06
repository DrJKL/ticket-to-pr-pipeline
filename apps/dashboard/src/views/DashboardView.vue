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
import { RouterLink } from 'vue-router'
import {
  RefreshCw,
  CheckCircle2,
  XCircle,
  Loader2,
  Search,
  ArrowUpDown,
  Download,
  Moon,
  Sun,
  Keyboard,
  Activity,
} from 'lucide-vue-next'

type SortField = 'updated' | 'created' | 'state' | 'title'
type SortDirection = 'asc' | 'desc'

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
const sortField = ref<SortField>('updated')
const sortDirection = ref<SortDirection>('desc')
const darkMode = ref(localStorage.getItem('darkMode') === 'true')
const refreshCountdown = ref(30)
const selectedIndex = ref(-1)
const showKeyboardHelp = ref(false)

const REFRESH_INTERVAL = 30

const stateOrder: Record<TicketState, number> = {
  BLOCKED: 0,
  IMPLEMENTATION: 1,
  PLANNING: 2,
  RESEARCH: 3,
  INTAKE: 4,
  PR_CREATED: 5,
  DONE: 6,
  ABANDONED: 7,
  FAILED: 8,
}

const sortedAndFilteredTickets = computed(() => {
  let result = tickets.value

  if (searchQuery.value.trim()) {
    const query = searchQuery.value.toLowerCase()
    result = result.filter(
      (t) =>
        t.title?.toLowerCase().includes(query) ||
        t.id.toLowerCase().includes(query) ||
        t.metadata?.taskId?.toString().toLowerCase().includes(query)
    )
  }

  result = [...result].sort((a, b) => {
    let cmp = 0
    switch (sortField.value) {
      case 'updated':
        cmp = new Date(b.state_changed_at).getTime() - new Date(a.state_changed_at).getTime()
        break
      case 'created':
        cmp = new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        break
      case 'state':
        cmp = stateOrder[a.state] - stateOrder[b.state]
        break
      case 'title':
        cmp = (a.title || '').localeCompare(b.title || '')
        break
    }
    return sortDirection.value === 'asc' ? -cmp : cmp
  })

  return result
})

const stats = computed(() => {
  const done = allTickets.value.filter((t) => t.state === 'DONE').length
  const active = allTickets.value.filter(
    (t) => !['DONE', 'ABANDONED', 'FAILED'].includes(t.state)
  ).length
  const blocked = allTickets.value.filter((t) => t.state === 'BLOCKED').length
  const stuck = allTickets.value.filter((t) => {
    const hoursSinceUpdate =
      (Date.now() - new Date(t.state_changed_at).getTime()) / (1000 * 60 * 60)
    return hoursSinceUpdate > 24 && !['DONE', 'ABANDONED', 'FAILED'].includes(t.state)
  }).length
  return { done, active, blocked, stuck, total: allTickets.value.length }
})

let refreshInterval: ReturnType<typeof setInterval> | null = null
let countdownInterval: ReturnType<typeof setInterval> | null = null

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
    refreshCountdown.value = REFRESH_INTERVAL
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

function toggleSort(field: SortField) {
  if (sortField.value === field) {
    sortDirection.value = sortDirection.value === 'asc' ? 'desc' : 'asc'
  } else {
    sortField.value = field
    sortDirection.value = 'desc'
  }
}

function toggleDarkMode() {
  darkMode.value = !darkMode.value
  localStorage.setItem('darkMode', String(darkMode.value))
  document.documentElement.classList.toggle('dark', darkMode.value)
}

function exportToCsv() {
  const headers = ['ID', 'Title', 'State', 'Source', 'Created', 'Updated', 'PR URL']
  const rows = sortedAndFilteredTickets.value.map((t) => [
    t.id,
    `"${(t.title || '').replace(/"/g, '""')}"`,
    t.state,
    t.source,
    t.created_at,
    t.state_changed_at,
    t.github_pr_url || '',
  ])

  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
  const blob = new Blob([csv], { type: 'text/csv' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `tickets-${new Date().toISOString().split('T')[0]}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

function handleKeydown(e: KeyboardEvent) {
  if (detailOpen.value) return
  if (e.target instanceof HTMLInputElement) return

  const ticketCount = sortedAndFilteredTickets.value.length

  switch (e.key) {
    case 'j':
      e.preventDefault()
      selectedIndex.value = Math.min(selectedIndex.value + 1, ticketCount - 1)
      break
    case 'k':
      e.preventDefault()
      selectedIndex.value = Math.max(selectedIndex.value - 1, 0)
      break
    case 'Enter':
      e.preventDefault()
      if (selectedIndex.value >= 0 && selectedIndex.value < ticketCount) {
        openDetail(sortedAndFilteredTickets.value[selectedIndex.value])
      }
      break
    case 'Escape':
      e.preventDefault()
      selectedIndex.value = -1
      showKeyboardHelp.value = false
      break
    case 'r':
      e.preventDefault()
      fetchTickets()
      break
    case 'd':
      e.preventDefault()
      toggleDarkMode()
      break
    case '?':
      e.preventDefault()
      showKeyboardHelp.value = !showKeyboardHelp.value
      break
    case '/':
      e.preventDefault()
      document.querySelector<HTMLInputElement>('input[placeholder*="Search"]')?.focus()
      break
  }
}

function setupAutoRefresh() {
  if (refreshInterval) clearInterval(refreshInterval)
  if (countdownInterval) clearInterval(countdownInterval)

  if (autoRefresh.value) {
    refreshInterval = setInterval(() => {
      fetchTickets()
      fetchHealth()
    }, REFRESH_INTERVAL * 1000)

    countdownInterval = setInterval(() => {
      refreshCountdown.value = Math.max(0, refreshCountdown.value - 1)
    }, 1000)
  }
}

watch(autoRefresh, setupAutoRefresh)
watch(selectedState, fetchTickets)
watch(darkMode, (val) => {
  document.documentElement.classList.toggle('dark', val)
})

onMounted(() => {
  fetchTickets()
  fetchHealth()
  setupAutoRefresh()
  document.addEventListener('keydown', handleKeydown)
  document.documentElement.classList.toggle('dark', darkMode.value)
})

onUnmounted(() => {
  if (refreshInterval) clearInterval(refreshInterval)
  if (countdownInterval) clearInterval(countdownInterval)
  document.removeEventListener('keydown', handleKeydown)
})
</script>

<template>
  <div class="min-h-screen bg-background text-foreground transition-colors">
    <!-- Keyboard Help Modal -->
    <div
      v-if="showKeyboardHelp"
      class="fixed inset-0 bg-black/50 z-50 flex items-center justify-center"
      @click="showKeyboardHelp = false"
    >
      <Card class="p-6 max-w-md" @click.stop>
        <h3 class="font-semibold mb-4 flex items-center gap-2">
          <Keyboard class="h-5 w-5" /> Keyboard Shortcuts
        </h3>
        <div class="space-y-2 text-sm">
          <div class="flex justify-between">
            <span class="text-muted-foreground">Navigate down</span>
            <kbd class="px-2 py-0.5 bg-muted rounded text-xs font-mono">j</kbd>
          </div>
          <div class="flex justify-between">
            <span class="text-muted-foreground">Navigate up</span>
            <kbd class="px-2 py-0.5 bg-muted rounded text-xs font-mono">k</kbd>
          </div>
          <div class="flex justify-between">
            <span class="text-muted-foreground">Open ticket</span>
            <kbd class="px-2 py-0.5 bg-muted rounded text-xs font-mono">Enter</kbd>
          </div>
          <div class="flex justify-between">
            <span class="text-muted-foreground">Clear selection</span>
            <kbd class="px-2 py-0.5 bg-muted rounded text-xs font-mono">Esc</kbd>
          </div>
          <div class="flex justify-between">
            <span class="text-muted-foreground">Refresh</span>
            <kbd class="px-2 py-0.5 bg-muted rounded text-xs font-mono">r</kbd>
          </div>
          <div class="flex justify-between">
            <span class="text-muted-foreground">Toggle dark mode</span>
            <kbd class="px-2 py-0.5 bg-muted rounded text-xs font-mono">d</kbd>
          </div>
          <div class="flex justify-between">
            <span class="text-muted-foreground">Focus search</span>
            <kbd class="px-2 py-0.5 bg-muted rounded text-xs font-mono">/</kbd>
          </div>
          <div class="flex justify-between">
            <span class="text-muted-foreground">Show this help</span>
            <kbd class="px-2 py-0.5 bg-muted rounded text-xs font-mono">?</kbd>
          </div>
        </div>
      </Card>
    </div>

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

          <div class="flex items-center gap-3">
            <RouterLink to="/operations">
              <Button variant="ghost" size="sm" title="Operations">
                <Activity class="h-4 w-4" />
              </Button>
            </RouterLink>
            <Button
              variant="ghost"
              size="sm"
              title="Keyboard shortcuts (?)"
              @click="showKeyboardHelp = true"
            >
              <Keyboard class="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              :title="darkMode ? 'Light mode (d)' : 'Dark mode (d)'"
              @click="toggleDarkMode"
            >
              <Moon v-if="!darkMode" class="h-4 w-4" />
              <Sun v-else class="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="sm" title="Export CSV" @click="exportToCsv">
              <Download class="h-4 w-4" />
            </Button>
            <div class="flex items-center gap-2 border-l pl-3 ml-1">
              <Switch :checked="autoRefresh" @update:checked="autoRefresh = $event" />
              <label class="text-sm text-muted-foreground">
                Auto
                <span v-if="autoRefresh" class="tabular-nums">({{ refreshCountdown }}s)</span>
              </label>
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
        <span v-if="stats.stuck > 0" class="text-orange-600">
          <strong>{{ stats.stuck }}</strong> stuck &gt;24h
        </span>
      </section>

      <!-- Filter & Sort Bar -->
      <section class="mb-6 flex items-center justify-between gap-4 flex-wrap">
        <div class="flex items-center gap-4 flex-1 min-w-0">
          <StateFilter v-model="selectedState" />
          <div class="relative max-w-xs flex-1">
            <Search
              class="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
            />
            <Input v-model="searchQuery" placeholder="Search tickets... (/)" class="pl-9" />
          </div>
        </div>
        <div class="flex items-center gap-2">
          <span class="text-xs text-muted-foreground">Sort:</span>
          <Button
            v-for="field in ['updated', 'created', 'state', 'title'] as SortField[]"
            :key="field"
            variant="ghost"
            size="sm"
            :class="sortField === field ? 'bg-muted' : ''"
            @click="toggleSort(field)"
          >
            {{
              field === 'updated'
                ? 'Updated'
                : field === 'created'
                  ? 'Created'
                  : field === 'state'
                    ? 'State'
                    : 'Title'
            }}
            <ArrowUpDown v-if="sortField === field" class="h-3 w-3 ml-1" />
          </Button>
        </div>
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
      <Card v-else-if="sortedAndFilteredTickets.length === 0" class="p-12 text-center">
        <p class="text-muted-foreground">No tickets found</p>
        <p v-if="selectedState || searchQuery" class="text-sm text-muted-foreground mt-1">
          Try clearing the filter or search
        </p>
      </Card>

      <!-- Ticket List -->
      <div v-else class="space-y-2">
        <TicketCard
          v-for="(ticket, index) in sortedAndFilteredTickets"
          :key="ticket.id"
          :ticket="ticket"
          :selected="index === selectedIndex"
          @click="openDetail"
        />
      </div>

      <!-- Footer Stats -->
      <p
        v-if="!loading && sortedAndFilteredTickets.length > 0"
        class="text-xs text-muted-foreground mt-6 text-center"
      >
        Showing {{ sortedAndFilteredTickets.length }}
        <span v-if="searchQuery"> matching</span>
        of {{ total }} tickets
        <span class="mx-2">·</span>
        <button class="hover:underline" @click="showKeyboardHelp = true">
          Keyboard shortcuts (?)
        </button>
      </p>
    </main>

    <!-- Ticket Detail Modal -->
    <TicketDetail v-model:open="detailOpen" :ticket="selectedTicket" />
  </div>
</template>
