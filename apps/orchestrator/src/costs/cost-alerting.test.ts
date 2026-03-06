import { describe, it, expect, beforeEach, vi } from 'vitest'
import { CostAlerting } from './cost-alerting.js'

vi.mock('@pipeline/logger', () => ({
  createLogger: vi.fn(() => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  })),
}))

describe('CostAlerting', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('evaluate', () => {
    it('no alerts when costs are below thresholds', () => {
      const alerting = new CostAlerting()

      const alerts = alerting.evaluate({
        dailyCost: 10,
        weeklyAvgDaily: 8,
        ampBalance: 200,
      })

      expect(alerts).toEqual([])
    })

    it('spike alert when daily > multiplier * avg AND > absolute', () => {
      const alerting = new CostAlerting({ dailyAbsoluteUsd: 20, dailyMultiplier: 2.0 })

      const alerts = alerting.evaluate({
        dailyCost: 60,
        weeklyAvgDaily: 10,
        ampBalance: 200,
      })

      const spike = alerts.find((a) => a.type === 'spike')
      expect(spike).toBeDefined()
      expect(spike!.severity).toBe('critical')
      expect(spike!.source).toBe('total')
      expect(spike!.currentValue).toBe(60)
    })

    it('no spike alert when daily > multiplier * avg but < absolute threshold', () => {
      const alerting = new CostAlerting({ dailyAbsoluteUsd: 100, dailyMultiplier: 2.0 })

      const alerts = alerting.evaluate({
        dailyCost: 30,
        weeklyAvgDaily: 10,
        ampBalance: 200,
      })

      const spike = alerts.find((a) => a.type === 'spike')
      expect(spike).toBeUndefined()
    })

    it('threshold alert when daily > absolute threshold', () => {
      const alerting = new CostAlerting({ dailyAbsoluteUsd: 25 })

      const alerts = alerting.evaluate({
        dailyCost: 30,
        weeklyAvgDaily: 28,
        ampBalance: 200,
      })

      const threshold = alerts.find((a) => a.type === 'threshold')
      expect(threshold).toBeDefined()
      expect(threshold!.severity).toBe('warning')
      expect(threshold!.message).toContain('$30.00')
    })

    it('balance low alert when Amp balance < threshold', () => {
      const alerting = new CostAlerting({ ampBalanceLowUsd: 50 })

      const alerts = alerting.evaluate({
        dailyCost: 5,
        weeklyAvgDaily: 5,
        ampBalance: 25,
      })

      const balanceLow = alerts.find((a) => a.type === 'balance_low')
      expect(balanceLow).toBeDefined()
      expect(balanceLow!.source).toBe('amp')
      expect(balanceLow!.currentValue).toBe(25)
    })

    it('no balance low alert when balance is 0 (not tracked yet)', () => {
      const alerting = new CostAlerting({ ampBalanceLowUsd: 50 })

      const alerts = alerting.evaluate({
        dailyCost: 5,
        weeklyAvgDaily: 5,
        ampBalance: 0,
      })

      const balanceLow = alerts.find((a) => a.type === 'balance_low')
      expect(balanceLow).toBeUndefined()
    })

    it('multiple alert types can fire simultaneously', () => {
      const alerting = new CostAlerting({
        dailyAbsoluteUsd: 20,
        dailyMultiplier: 2.0,
        ampBalanceLowUsd: 100,
      })

      const alerts = alerting.evaluate({
        dailyCost: 60,
        weeklyAvgDaily: 10,
        ampBalance: 30,
      })

      const types = alerts.map((a) => a.type)
      expect(types).toContain('spike')
      expect(types).toContain('threshold')
      expect(types).toContain('balance_low')
      expect(alerts.length).toBe(3)
    })
  })

  describe('cooldown', () => {
    it('prevents duplicate alerts within window', () => {
      const alerting = new CostAlerting({
        dailyAbsoluteUsd: 20,
        alertCooldownMs: 4 * 60 * 60 * 1000,
      })

      const first = alerting.evaluate({
        dailyCost: 30,
        weeklyAvgDaily: 28,
        ampBalance: 200,
      })
      expect(first).toHaveLength(1)

      const second = alerting.evaluate({
        dailyCost: 35,
        weeklyAvgDaily: 28,
        ampBalance: 200,
      })
      expect(second).toHaveLength(0)
    })

    it('creates new alert after cooldown window', () => {
      const alerting = new CostAlerting({
        dailyAbsoluteUsd: 20,
        alertCooldownMs: 1000,
      })

      const first = alerting.evaluate({
        dailyCost: 30,
        weeklyAvgDaily: 28,
        ampBalance: 200,
      })
      expect(first).toHaveLength(1)

      // Manually expire the cooldown by manipulating lastAlertTime
      // Use vi.advanceTimersByTime would be ideal but we can test with a short cooldown
      vi.useFakeTimers()
      vi.advanceTimersByTime(1500)

      const second = alerting.evaluate({
        dailyCost: 35,
        weeklyAvgDaily: 28,
        ampBalance: 200,
      })
      expect(second).toHaveLength(1)

      vi.useRealTimers()
    })
  })

  describe('acknowledgeAlert', () => {
    it('marks alert as acknowledged', () => {
      const alerting = new CostAlerting({ dailyAbsoluteUsd: 10 })

      const alerts = alerting.evaluate({
        dailyCost: 20,
        weeklyAvgDaily: 18,
        ampBalance: 200,
      })
      expect(alerts.length).toBeGreaterThan(0)

      const result = alerting.acknowledgeAlert(alerts[0].id)
      expect(result).toBe(true)

      const active = alerting.getActiveAlerts()
      const acked = active.find((a) => a.id === alerts[0].id)
      expect(acked!.acknowledged).toBe(true)
    })

    it('returns false for unknown ID', () => {
      const alerting = new CostAlerting()
      const result = alerting.acknowledgeAlert('nonexistent-id')
      expect(result).toBe(false)
    })
  })

  describe('clearAcknowledged', () => {
    it('removes acknowledged alerts', () => {
      const alerting = new CostAlerting({ dailyAbsoluteUsd: 10 })

      const alerts = alerting.evaluate({
        dailyCost: 20,
        weeklyAvgDaily: 18,
        ampBalance: 200,
      })

      alerting.acknowledgeAlert(alerts[0].id)
      const cleared = alerting.clearAcknowledged()

      expect(cleared).toBe(1)
      expect(alerting.getActiveAlerts().find((a) => a.id === alerts[0].id)).toBeUndefined()
    })

    it('returns 0 when no acknowledged alerts', () => {
      const alerting = new CostAlerting({ dailyAbsoluteUsd: 10 })

      alerting.evaluate({
        dailyCost: 20,
        weeklyAvgDaily: 18,
        ampBalance: 200,
      })

      const cleared = alerting.clearAcknowledged()
      expect(cleared).toBe(0)
    })
  })

  describe('getActiveAlerts', () => {
    it('returns copy of alerts', () => {
      const alerting = new CostAlerting({ dailyAbsoluteUsd: 10 })

      alerting.evaluate({
        dailyCost: 20,
        weeklyAvgDaily: 18,
        ampBalance: 200,
      })

      const first = alerting.getActiveAlerts()
      const second = alerting.getActiveAlerts()

      expect(first).toEqual(second)
      expect(first).not.toBe(second)
    })
  })

  describe('custom thresholds', () => {
    it('override defaults', () => {
      const alerting = new CostAlerting({
        dailyAbsoluteUsd: 100,
        dailyMultiplier: 3.0,
        ampBalanceLowUsd: 200,
      })

      // dailyCost=80 is below custom threshold of 100, no threshold alert
      const alerts = alerting.evaluate({
        dailyCost: 80,
        weeklyAvgDaily: 70,
        ampBalance: 300,
      })

      expect(alerts).toEqual([])
    })
  })
})
