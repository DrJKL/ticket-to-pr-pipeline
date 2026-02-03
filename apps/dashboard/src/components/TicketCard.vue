<script setup lang="ts">
import { computed } from 'vue'
import { Card } from '@/components/ui/card'
import StateBadge from './StateBadge.vue'
import { formatRelativeTime } from '@/lib/utils'
import { ExternalLink, GitPullRequest, FileText } from 'lucide-vue-next'
import type { Ticket } from '@/lib/api/types'

interface Props {
  ticket: Ticket
}

const props = defineProps<Props>()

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
</script>

<template>
  <Card
    class="p-4 hover:bg-accent/50 cursor-pointer transition-colors"
    @click="emit('click', ticket)"
  >
    <div class="flex items-center justify-between gap-4">
      <div class="flex items-center gap-3 min-w-0 flex-1">
        <div class="flex-shrink-0">
          <component :is="sourceIcon" class="h-4 w-4 text-muted-foreground" />
        </div>
        <div class="min-w-0 flex-1">
          <h3 class="font-medium text-sm truncate">{{ displayTitle }}</h3>
          <p class="text-xs text-muted-foreground font-mono">
            {{ ticket.id.slice(0, 8) }}
          </p>
        </div>
      </div>

      <div class="flex items-center gap-4 flex-shrink-0">
        <StateBadge :state="ticket.state" />

        <span class="text-xs text-muted-foreground whitespace-nowrap">
          {{ timeInState }}
        </span>

        <div class="flex items-center gap-2">
          <a
            v-if="sourceUrl"
            :href="sourceUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="text-muted-foreground hover:text-foreground transition-colors"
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
            @click.stop
          >
            <GitPullRequest class="h-4 w-4" />
          </a>
        </div>
      </div>
    </div>
  </Card>
</template>
