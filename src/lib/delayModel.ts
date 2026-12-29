import type { Priority, RecurrenceCadence, Task } from '../types'
import rawModelData from './delayModelData.json'
import {
  buildTaskPrediction,
  computeLeadDaysFromDates,
  evaluateDelayModel,
  normalizePriorityLabel,
  normalizeRecurrenceLabel,
  type DelayModelData,
  type DelayRiskLevel,
  type PredictInput,
  type TaskPrediction,
} from './delayCore.js'

const MODEL_DATA = rawModelData as unknown as DelayModelData

export type { DelayModelData, DelayRiskLevel, PredictInput, TaskPrediction }

/** Returns the positive-class (`is_delayed = 1`) probability from the trained GBDT model. */
export function predictDelayProbability(input: {
  priority: Priority | string
  repeatedTask?: RecurrenceCadence | string | null
  allocatedLeadDays: number | null
}): number {
  return evaluateDelayModel(
    MODEL_DATA,
    normalizePriorityLabel(input.priority),
    normalizeRecurrenceLabel(input.repeatedTask),
    input.allocatedLeadDays,
  )
}

/** Computes calendar days from today until `dueDate` (clamped >= 0), or null if unset. */
export function computeLeadDays(dueDate: string | null | undefined, now: Date = new Date()): number | null {
  return computeLeadDaysFromDates(dueDate, now)
}

/** Produces full GBDT prediction, risk band, and 1-click optimization suggestions. */
export function analyzeNewTaskPrediction(
  input: PredictInput,
  historyTasks?: Task[],
): TaskPrediction {
  return buildTaskPrediction(MODEL_DATA, input, historyTasks)
}

/** Training metadata & cross-validation metrics from `model_metadata.json`. */
export function getTrainedModelSummary() {
  return {
    modelClass: MODEL_DATA.modelClass,
    trainingRows: MODEL_DATA.trainingRows,
    positiveClassRate: MODEL_DATA.positiveClassRate,
    features: MODEL_DATA.features,
    metrics: MODEL_DATA.metrics,
    permutationImportance: MODEL_DATA.permutationImportance,
  }
}
