import type { Priority, RecurrenceCadence, Task } from '../types'

export interface DelayModelData {
  modelClass: string
  trainingRows: number
  positiveClassRate: number
  features: string[]
  metrics: {
    rocAucOof: number
    accuracyOof: number
    precisionOof: number
    recallOof: number
    f1Oof: number
  }
  permutationImportance: Record<string, number>
  categories: [string[], string[]]
  baseline: number
  leadThresholds: number[]
  trees: Array<{ n: number[][]; b: number[] }>
}

export type DelayRiskLevel = 'low' | 'moderate' | 'high'

export interface TaskPrediction {
  delayProbability: number
  onTimeProbability: number
  riskLevel: DelayRiskLevel
  leadDays: number | null
  modelPriority: string
  repeatedTask: string
  summary: string
  recommendedPriority: Priority | null
  recommendedPriorityRisk: number | null
  recommendedLeadDays: number | null
  recommendedLeadRisk: number | null
  recommendedDueDate: string | null
  suggestRecurringHabit: boolean
  backlogContext: { openTasks: number; overdueTasks: number } | null
  modelInfo: {
    modelClass: string
    rocAucOof: number
    accuracyOof: number
    trainingRows: number
  }
}

export interface PredictInput {
  priority: Priority | string
  repeatedTask?: RecurrenceCadence | string | null
  dueDate?: string | null
  allocatedLeadDays?: number | null
  now?: Date
}

export function normalizePriorityLabel(priority: string | null | undefined): string
export function normalizeRecurrenceLabel(repeatedTask: string | null | undefined): string
export function formatLocalDateKey(date: Date): string
export function computeLeadDaysFromDates(dueDate: string | null | undefined, now?: Date): number | null
export function addDaysLocalKey(days: number, now?: Date): string
export function evaluateDelayModel(
  modelData: DelayModelData,
  priorityLabel: string | null | undefined,
  repeatLabel: string | null | undefined,
  leadDays: number | null | undefined,
): number
export function buildTaskPrediction(
  modelData: DelayModelData,
  input: PredictInput,
  historyTasks?: Task[],
): TaskPrediction
