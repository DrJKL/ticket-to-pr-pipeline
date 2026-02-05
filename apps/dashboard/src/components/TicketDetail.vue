<script setup lang="ts">
import { computed } from 'vue'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import StateBadge from './StateBadge.vue'
import { formatDateTime, formatRelativeTime } from '@/lib/utils'
import { ExternalLink, GitPullRequest, FileText, Clock, ArrowRight } from 'lucide-vue-next'
import type { Ticket } from '@/lib/api/types'

interface Props {
  ticket: Ticket | null
  open: boolean
}

const props = defineProps<Props>()

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
}>()

const sourceUrl = computed(() => {
  if (!props.ticket) return null
  if (props.ticket.source === 'notion' && props.ticket.notion_page_id) {
    return `https://notion.so/${props.ticket.notion_page_id.replace(/-/g, '')}`
  }
  return props.ticket.github_issue_url
})

const prUrl = computed(() => props.ticket?.github_pr_url)
const displayTitle = computed(() => props.ticket?.title || `Ticket ${props.ticket?.id.slice(0, 8)}`)
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent class="max-w-2xl">
      <template v-if="ticket">
        <DialogHeader>
          <div class="flex items-start justify-between gap-4">
            <div class="min-w-0 flex-1">
              <DialogTitle class="text-xl font-semibold font-mono leading-tight break-words">
                {{ displayTitle }}
              </DialogTitle>
              <p class="text-sm text-muted-foreground font-mono mt-1">
                {{ ticket.id }}
              </p>
            </div>
            <StateBadge :state="ticket.state" />
          </div>
        </DialogHeader>

        <div class="space-y-6">
          <div class="grid grid-cols-2 gap-4 text-sm">
            <div class="space-y-1">
              <p class="text-muted-foreground">Source</p>
              <p class="font-medium capitalize">{{ ticket.source }}</p>
            </div>
            <div class="space-y-1">
              <p class="text-muted-foreground">Created</p>
              <p class="font-medium">{{ formatDateTime(ticket.created_at) }}</p>
            </div>
            <div class="space-y-1">
              <p class="text-muted-foreground">Time in state</p>
              <p class="font-medium">{{ formatRelativeTime(ticket.state_changed_at) }}</p>
            </div>
            <div v-if="ticket.agent_vm_id" class="space-y-1">
              <p class="text-muted-foreground">Agent</p>
              <p class="font-mono text-xs">{{ ticket.agent_vm_id }}</p>
            </div>
          </div>

          <div v-if="ticket.previous_state" class="flex items-center gap-2 text-sm">
            <Clock class="h-4 w-4 text-muted-foreground" />
            <span class="text-muted-foreground">Previous state:</span>
            <StateBadge :state="ticket.previous_state" />
            <ArrowRight class="h-4 w-4 text-muted-foreground" />
            <StateBadge :state="ticket.state" />
          </div>

          <!-- Agent Context Section -->
          <div
            v-if="ticket.origin_context || ticket.last_context"
            class="grid grid-cols-2 gap-4 text-sm border-t pt-4"
          >
            <div v-if="ticket.origin_context" class="space-y-1">
              <p class="text-muted-foreground">Created From</p>
              <div class="font-mono text-xs space-y-0.5">
                <p class="font-medium">
                  {{ ticket.origin_context.vm_id || ticket.origin_context.hostname }}
                </p>
                <p class="text-muted-foreground truncate" :title="ticket.origin_context.repo_path">
                  {{ ticket.origin_context.repo_path }}
                </p>
              </div>
            </div>
            <div v-if="ticket.last_context" class="space-y-1">
              <p class="text-muted-foreground">Last Worked From</p>
              <div class="font-mono text-xs space-y-0.5">
                <p class="font-medium">
                  {{ ticket.last_context.vm_id || ticket.last_context.hostname }}
                </p>
                <p class="text-muted-foreground truncate" :title="ticket.last_context.repo_path">
                  {{ ticket.last_context.repo_path }}
                </p>
              </div>
            </div>
          </div>

          <div v-if="ticket.branch || ticket.working_repo" class="space-y-1 text-sm">
            <p class="text-muted-foreground">Branch</p>
            <code class="font-mono text-xs">
              <template v-if="ticket.working_repo">{{ ticket.working_repo }}:</template
              >{{ ticket.branch }}
            </code>
          </div>

          <div class="flex flex-wrap gap-2">
            <a v-if="sourceUrl" :href="sourceUrl" target="_blank" rel="noopener noreferrer">
              <Button variant="outline" size="sm">
                <FileText class="h-4 w-4 mr-2" />
                {{ ticket.source === 'notion' ? 'Open in Notion' : 'View Issue' }}
                <ExternalLink class="h-3 w-3 ml-2" />
              </Button>
            </a>
            <a v-if="prUrl" :href="prUrl" target="_blank" rel="noopener noreferrer">
              <Button variant="outline" size="sm">
                <GitPullRequest class="h-4 w-4 mr-2" />
                PR #{{ ticket.github_pr_number }}
                <ExternalLink class="h-3 w-3 ml-2" />
              </Button>
            </a>
          </div>

          <div v-if="Object.keys(ticket.metadata || {}).length > 0" class="space-y-2">
            <p class="text-sm text-muted-foreground">Metadata</p>
            <pre class="text-xs bg-muted p-3 rounded-md overflow-auto font-mono">{{
              JSON.stringify(ticket.metadata, null, 2)
            }}</pre>
          </div>
        </div>
      </template>
    </DialogContent>
  </Dialog>
</template>
