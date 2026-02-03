import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import StateBadge from './StateBadge.vue'
import type { TicketState } from '@/lib/api/types'

describe('StateBadge', () => {
  const stateLabels: Record<TicketState, string> = {
    INTAKE: 'Intake',
    RESEARCH: 'Research',
    PLANNING: 'Planning',
    IMPLEMENTATION: 'Implementing',
    PR_CREATED: 'PR Created',
    DONE: 'Done',
    BLOCKED: 'Blocked',
    ABANDONED: 'Abandoned',
    FAILED: 'Failed',
  }

  it.each(Object.entries(stateLabels))('renders %s state with label "%s"', (state, label) => {
    const wrapper = mount(StateBadge, {
      props: { state: state as TicketState },
    })

    expect(wrapper.text()).toBe(label)
  })

  it('applies success styling for DONE state', () => {
    const wrapper = mount(StateBadge, {
      props: { state: 'DONE' as TicketState },
    })

    expect(wrapper.find('div').classes().join(' ')).toContain('emerald')
  })

  it('applies destructive styling for FAILED state', () => {
    const wrapper = mount(StateBadge, {
      props: { state: 'FAILED' as TicketState },
    })

    expect(wrapper.find('div').classes().join(' ')).toContain('destructive')
  })

  it('applies destructive styling for BLOCKED state', () => {
    const wrapper = mount(StateBadge, {
      props: { state: 'BLOCKED' as TicketState },
    })

    expect(wrapper.find('div').classes().join(' ')).toContain('destructive')
  })

  it('applies warning styling for IMPLEMENTATION state', () => {
    const wrapper = mount(StateBadge, {
      props: { state: 'IMPLEMENTATION' as TicketState },
    })

    expect(wrapper.find('div').classes().join(' ')).toContain('amber')
  })

  it('applies info styling for INTAKE state', () => {
    const wrapper = mount(StateBadge, {
      props: { state: 'INTAKE' as TicketState },
    })

    expect(wrapper.find('div').classes().join(' ')).toContain('blue')
  })
})
