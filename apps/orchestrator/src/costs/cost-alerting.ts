import { createLogger } from '@pipeline/logger'

const logger = createLogger({ service: 'cost-alerting' })

export interface CostAlert {
  id: string
  type: 'spike' | 'threshold' | 'balance_low'
  severity: 'warning' | 'critical'
  message: string
  source: 'gcp' | 'amp' | 'dispatch' | 'total'
  currentValue: number
  threshold: number
  createdAt: Date
  acknowledged: boolean
}

export interface AlertThresholds {
  dailyAbsoluteUsd: number
  dailyMultiplier: number
  ampBalanceLowUsd: number
  alertCooldownMs: number
}

const DEFAULT_THRESHOLDS: AlertThresholds = {
  dailyAbsoluteUsd: 50,
  dailyMultiplier: 2.0,
  ampBalanceLowUsd: 50,
  alertCooldownMs: 4 * 60 * 60 * 1000, // 4 hours
}

export class CostAlerting {
  private thresholds: AlertThresholds
  private activeAlerts: CostAlert[] = []
  private lastAlertTime: Map<string, number> = new Map()

  constructor(thresholds: Partial<AlertThresholds> = {}) {
    this.thresholds = { ...DEFAULT_THRESHOLDS, ...thresholds }
  }

  evaluate(params: { dailyCost: number; weeklyAvgDaily: number; ampBalance: number }): CostAlert[] {
    const newAlerts: CostAlert[] = []

    // Spike: daily cost > multiplier * 7-day avg AND > absolute threshold
    if (
      params.dailyCost > this.thresholds.dailyMultiplier * params.weeklyAvgDaily &&
      params.dailyCost > this.thresholds.dailyAbsoluteUsd
    ) {
      const alert = this.createAlert(
        'spike',
        'critical',
        `Daily cost $${params.dailyCost.toFixed(2)} exceeds ${this.thresholds.dailyMultiplier}x 7-day avg ($${params.weeklyAvgDaily.toFixed(2)}/day)`,
        'total',
        params.dailyCost,
        this.thresholds.dailyAbsoluteUsd
      )
      if (alert) newAlerts.push(alert)
    }

    // Threshold: daily cost > absolute threshold
    if (params.dailyCost > this.thresholds.dailyAbsoluteUsd) {
      const alert = this.createAlert(
        'threshold',
        'warning',
        `Daily cost $${params.dailyCost.toFixed(2)} exceeds $${this.thresholds.dailyAbsoluteUsd} threshold`,
        'total',
        params.dailyCost,
        this.thresholds.dailyAbsoluteUsd
      )
      if (alert) newAlerts.push(alert)
    }

    // Amp balance low
    if (params.ampBalance > 0 && params.ampBalance < this.thresholds.ampBalanceLowUsd) {
      const alert = this.createAlert(
        'balance_low',
        'warning',
        `Amp balance low: $${params.ampBalance.toFixed(2)} remaining`,
        'amp',
        params.ampBalance,
        this.thresholds.ampBalanceLowUsd
      )
      if (alert) newAlerts.push(alert)
    }

    return newAlerts
  }

  getActiveAlerts(): CostAlert[] {
    return [...this.activeAlerts]
  }

  acknowledgeAlert(alertId: string): boolean {
    const alert = this.activeAlerts.find((a) => a.id === alertId)
    if (alert) {
      alert.acknowledged = true
      return true
    }
    return false
  }

  clearAcknowledged(): number {
    const before = this.activeAlerts.length
    this.activeAlerts = this.activeAlerts.filter((a) => !a.acknowledged)
    return before - this.activeAlerts.length
  }

  private createAlert(
    type: CostAlert['type'],
    severity: CostAlert['severity'],
    message: string,
    source: CostAlert['source'],
    currentValue: number,
    threshold: number
  ): CostAlert | null {
    const dedupKey = `${type}:${source}`
    const lastTime = this.lastAlertTime.get(dedupKey) ?? 0
    const now = Date.now()

    if (now - lastTime < this.thresholds.alertCooldownMs) {
      return null // Still in cooldown
    }

    const alert: CostAlert = {
      id: `alert-${now}-${type}`,
      type,
      severity,
      message,
      source,
      currentValue,
      threshold,
      createdAt: new Date(),
      acknowledged: false,
    }

    this.activeAlerts.push(alert)
    this.lastAlertTime.set(dedupKey, now)
    logger.warn({ alert: { type, severity, source, currentValue, threshold } }, message)

    return alert
  }
}
