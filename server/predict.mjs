import { readFileSync } from 'node:fs'
import { buildTaskPrediction, evaluateDelayModel, normalizePriorityLabel, normalizeRecurrenceLabel } from '../src/lib/delayCore.js'

const modelData = JSON.parse(
  readFileSync(new URL('../src/lib/delayModelData.json', import.meta.url), 'utf8'),
)

export function predictTaskDelay(input, historyTasks = []) {
  return buildTaskPrediction(modelData, input ?? {}, historyTasks)
}

export function predictRawProbability(priority, repeatedTask, allocatedLeadDays) {
  return evaluateDelayModel(
    modelData,
    normalizePriorityLabel(priority),
    normalizeRecurrenceLabel(repeatedTask),
    allocatedLeadDays,
  )
}
