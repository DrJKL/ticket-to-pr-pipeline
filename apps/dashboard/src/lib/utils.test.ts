import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cn, formatRelativeTime, formatDateTime } from './utils'

describe('cn', () => {
  it('merges class names correctly', () => {
    expect(cn('foo', 'bar')).toBe('foo bar')
  })

  it('handles conditional classes', () => {
    const condition = false
    expect(cn('foo', condition && 'bar', 'baz')).toBe('foo baz')
  })

  it('merges tailwind classes correctly', () => {
    expect(cn('p-4', 'p-2')).toBe('p-2')
  })

  it('handles undefined and null', () => {
    expect(cn('foo', undefined, null, 'bar')).toBe('foo bar')
  })
})

describe('formatRelativeTime', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2024-01-15T12:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns "just now" for times less than a minute ago', () => {
    const thirtySecondsAgo = new Date('2024-01-15T11:59:30Z')
    expect(formatRelativeTime(thirtySecondsAgo)).toBe('just now')
  })

  it('returns minutes ago for times less than an hour', () => {
    const fifteenMinutesAgo = new Date('2024-01-15T11:45:00Z')
    expect(formatRelativeTime(fifteenMinutesAgo)).toBe('15m ago')
  })

  it('returns hours ago for times less than a day', () => {
    const threeHoursAgo = new Date('2024-01-15T09:00:00Z')
    expect(formatRelativeTime(threeHoursAgo)).toBe('3h ago')
  })

  it('returns days ago for times less than 30 days', () => {
    const fiveDaysAgo = new Date('2024-01-10T12:00:00Z')
    expect(formatRelativeTime(fiveDaysAgo)).toBe('5d ago')
  })

  it('returns formatted date for times more than 30 days ago', () => {
    const twoMonthsAgo = new Date('2023-11-15T12:00:00Z')
    const result = formatRelativeTime(twoMonthsAgo)
    expect(result).toMatch(/\d{1,2}\/\d{1,2}\/\d{4}/)
  })

  it('accepts string date format', () => {
    expect(formatRelativeTime('2024-01-15T11:30:00Z')).toBe('30m ago')
  })
})

describe('formatDateTime', () => {
  it('formats date and time correctly', () => {
    const date = new Date('2024-01-15T12:30:00Z')
    const result = formatDateTime(date)
    expect(typeof result).toBe('string')
    expect(result.length).toBeGreaterThan(0)
  })

  it('accepts string date format', () => {
    const result = formatDateTime('2024-01-15T12:30:00Z')
    expect(typeof result).toBe('string')
    expect(result.length).toBeGreaterThan(0)
  })
})
