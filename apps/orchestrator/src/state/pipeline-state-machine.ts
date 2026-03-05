import type { PipelineState, ReviewState, MaintenanceState } from '../types.js'
import {
  PIPELINE_TRANSITIONS,
  REVIEW_TRANSITIONS,
  MAINTENANCE_TRANSITIONS,
} from './transitions.js'

export interface TransitionMetadata {
  trigger?: string
  actor?: string
}

export interface TransitionResult<S extends string> {
  state: S
  timestamp: string
  trigger?: string
  actor?: string
}

export class TransitionError extends Error {
  constructor(
    public readonly from: string,
    public readonly to: string,
    public readonly lifecycle: string,
  ) {
    super(`Invalid transition: ${from} → ${to} in ${lifecycle} lifecycle`)
    this.name = 'TransitionError'
  }
}

type LifecycleMap = {
  pipeline: { state: PipelineState; transitions: Record<PipelineState, PipelineState[]> }
  review: { state: ReviewState; transitions: Record<ReviewState, ReviewState[]> }
  maintenance: {
    state: MaintenanceState
    transitions: Record<MaintenanceState, MaintenanceState[]>
  }
}

const TRANSITION_MAPS: {
  pipeline: Record<PipelineState, PipelineState[]>
  review: Record<ReviewState, ReviewState[]>
  maintenance: Record<MaintenanceState, MaintenanceState[]>
} = {
  pipeline: PIPELINE_TRANSITIONS,
  review: REVIEW_TRANSITIONS,
  maintenance: MAINTENANCE_TRANSITIONS,
}

export class PipelineStateMachine {
  transition<L extends keyof LifecycleMap>(
    lifecycle: L,
    current: LifecycleMap[L]['state'],
    next: LifecycleMap[L]['state'],
    metadata?: TransitionMetadata,
  ): TransitionResult<LifecycleMap[L]['state']> {
    const map = TRANSITION_MAPS[lifecycle] as Record<string, string[]>
    const valid = map[current as string]

    if (!valid || !valid.includes(next as string)) {
      throw new TransitionError(current as string, next as string, lifecycle)
    }

    return {
      state: next,
      timestamp: new Date().toISOString(),
      ...(metadata?.trigger != null ? { trigger: metadata.trigger } : {}),
      ...(metadata?.actor != null ? { actor: metadata.actor } : {}),
    }
  }

  canTransition<L extends keyof LifecycleMap>(
    lifecycle: L,
    current: LifecycleMap[L]['state'],
    next: LifecycleMap[L]['state'],
  ): boolean {
    const map = TRANSITION_MAPS[lifecycle] as Record<string, string[]>
    const valid = map[current as string]
    return valid != null && valid.includes(next as string)
  }

  getValidTransitions<L extends keyof LifecycleMap>(
    lifecycle: L,
    current: LifecycleMap[L]['state'],
  ): LifecycleMap[L]['state'][] {
    const map = TRANSITION_MAPS[lifecycle] as Record<string, string[]>
    return (map[current as string] ?? []) as LifecycleMap[L]['state'][]
  }
}
