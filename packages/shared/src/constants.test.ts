import { describe, it, expect } from 'vitest'
import { STATE_TO_NOTION_STATUS, NOTION_STATUS_TO_STATE } from './constants.js'

describe('STATE_TO_NOTION_STATUS', () => {
  it('maps INTAKE to In Progress', () => {
    expect(STATE_TO_NOTION_STATUS.INTAKE).toBe('In Progress')
  })

  it('maps RESEARCH to In Progress', () => {
    expect(STATE_TO_NOTION_STATUS.RESEARCH).toBe('In Progress')
  })

  it('maps PLANNING to In Progress', () => {
    expect(STATE_TO_NOTION_STATUS.PLANNING).toBe('In Progress')
  })

  it('maps IMPLEMENTATION to In Progress', () => {
    expect(STATE_TO_NOTION_STATUS.IMPLEMENTATION).toBe('In Progress')
  })

  it('maps BLOCKED to In Progress', () => {
    expect(STATE_TO_NOTION_STATUS.BLOCKED).toBe('In Progress')
  })

  it('maps PR_CREATED to In Review', () => {
    expect(STATE_TO_NOTION_STATUS.PR_CREATED).toBe('In Review')
  })

  it('maps DONE to Done', () => {
    expect(STATE_TO_NOTION_STATUS.DONE).toBe('Done')
  })

  it('maps ABANDONED to Not Started', () => {
    expect(STATE_TO_NOTION_STATUS.ABANDONED).toBe('Not Started')
  })

  it('has mappings for most ticket states', () => {
    const mappedStates = Object.keys(STATE_TO_NOTION_STATUS)
    expect(mappedStates.length).toBeGreaterThanOrEqual(8)
  })
})

describe('NOTION_STATUS_TO_STATE', () => {
  it('maps Not Started to INTAKE', () => {
    expect(NOTION_STATUS_TO_STATE['Not Started']).toBe('INTAKE')
  })

  it('maps In Progress to IMPLEMENTATION', () => {
    expect(NOTION_STATUS_TO_STATE['In Progress']).toBe('IMPLEMENTATION')
  })

  it('maps In Review to PR_CREATED', () => {
    expect(NOTION_STATUS_TO_STATE['In Review']).toBe('PR_CREATED')
  })

  it('maps Done to DONE', () => {
    expect(NOTION_STATUS_TO_STATE.Done).toBe('DONE')
  })

  it('returns undefined for unknown status', () => {
    expect(NOTION_STATUS_TO_STATE['Unknown Status']).toBeUndefined()
  })
})

describe('bidirectional mapping consistency', () => {
  it('DONE state maps bidirectionally', () => {
    const notionStatus = STATE_TO_NOTION_STATUS.DONE
    const backToState = NOTION_STATUS_TO_STATE[notionStatus]
    expect(backToState).toBe('DONE')
  })

  it('PR_CREATED state maps bidirectionally', () => {
    const notionStatus = STATE_TO_NOTION_STATUS.PR_CREATED
    const backToState = NOTION_STATUS_TO_STATE[notionStatus]
    expect(backToState).toBe('PR_CREATED')
  })
})
