<script setup lang="ts">
import { computed } from 'vue'
import { Card } from '@/components/ui/card'
import StateBadge from './StateBadge.vue'
import { formatRelativeTime } from '@/lib/utils'
import { ExternalLink, GitPullRequest, FileText, AlertTriangle, Clock } from 'lucide-vue-next'
import type { Ticket } from '@/lib/api/types'

interface Props {
  ticket: Ticket
  selected?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  selected: false,
})

const emit = defineEmits<{
  (e: 'click', ticket: Ticket): void
}>()

const sourceIcon = computed(() => (props.ticket.source === 'notion' ? FileText : ExternalLink))
const sourceUrl = computed(() => {
  if (props.ticket.source === 'notion' && props.ticket.notion_page_id) {
    return `https://notion.so/${props.ticket.notion_page_id.replace(/-/g, '')}`
  }
  return props.ticket.github_issue_url
})

const prUrl = computed(() => props.ticket.github_pr_url)
const displayTitle = computed(() => props.ticket.title || `Ticket ${props.ticket.id.slice(0, 8)}`)
const timeInState = computed(() => formatRelativeTime(props.ticket.state_changed_at))

const hoursSinceUpdate = computed(() => {
  return (Date.now() - new Date(props.ticket.state_changed_at).getTime()) / (1000 * 60 * 60)
})

const isStuck = computed(() => {
  return (
    hoursSinceUpdate.value > 24 && !['DONE', 'ABANDONED', 'FAILED'].includes(props.ticket.state)
  )
})

const isVeryStuck = computed(() => {
  return (
    hoursSinceUpdate.value > 72 && !['DONE', 'ABANDONED', 'FAILED'].includes(props.ticket.state)
  )
})

const taskId = computed(() => {
  const id = props.ticket.metadata?.taskId
  return id ? String(id) : null
})
</script>

<template>
  <Card
    :class="[
      'p-4 cursor-pointer transition-all',
      selected ? 'ring-2 ring-primary bg-accent' : 'hover:bg-accent/50',
      isVeryStuck ? 'border-l-4 border-l-red-500' : isStuck ? 'border-l-4 border-l-orange-400' : '',
    ]"
    @click="emit('click', ticket)"
  >
    <div class="flex items-center justify-between gap-4">
      <div class="flex items-center gap-3 min-w-0 flex-1">
        <div class="flex-shrink-0">
          <component :is="sourceIcon" class="h-4 w-4 text-muted-foreground" />
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            <h3 class="font-medium text-sm truncate">{{ displayTitle }}</h3>
            <AlertTriangle
              v-if="isStuck"
              :class="['h-4 w-4 flex-shrink-0', isVeryStuck ? 'text-red-500' : 'text-orange-400']"
              :title="isVeryStuck ? 'Stuck for 3+ days' : 'Stuck for 24+ hours'"
            />
          </div>
          <div class="flex items-center gap-2 text-xs text-muted-foreground font-mono">
            <span>{{ ticket.id.slice(0, 8) }}</span>
            <span v-if="taskId" class="text-primary">{{ taskId }}</span>
          </div>
        </div>
      </div>

      <div class="flex items-center gap-4 flex-shrink-0">
        <StateBadge :state="ticket.state" />

        <div class="flex items-center gap-1 text-xs text-muted-foreground whitespace-nowrap">
          <Clock class="h-3 w-3" />
          <span :class="isStuck ? (isVeryStuck ? 'text-red-500' : 'text-orange-400') : ''">
            {{ timeInState }}
          </span>
        </div>

        <div class="flex items-center gap-2">
          <a
            v-if="sourceUrl"
            :href="sourceUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="text-muted-foreground hover:text-foreground transition-colors"
            title="Open source"
            @click.stop
          >
            <component :is="sourceIcon" class="h-4 w-4" />
          </a>
          <a
            v-if="prUrl"
            :href="prUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="text-muted-foreground hover:text-foreground transition-colors"
            :title="`PR #${ticket.github_pr_number}`"
            @click.stop
          >
            <GitPullRequest class="h-4 w-4" />
          </a>
        </div>
      </div>
    </div>
  </Card>
</template>
