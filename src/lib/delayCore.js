/**
 * Shared scikit-learn HistGradientBoostingClassifier evaluator and counterfactual
 * advisor used identically across React (Web & Offline Android) and Node backend.
 */

const PRIORITY_MAP = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
}

const APP_PRIORITIES = ['low', 'medium', 'high', 'urgent']

const RECURRENCE_MAP = {
  none: 'None',
  '': 'None',
  daily: 'Daily',
  weekly: 'Weekly',
  'bi-weekly': 'Bi-weekly',
  biweekly: 'Bi-weekly',
  monthly: 'Monthly',
}

export function normalizePriorityLabel(priority) {
  if (typeof priority !== 'string') return 'Medium'
  const key = priority.trim().toLowerCase()
  return PRIORITY_MAP[key] ?? priority.trim()
}

export function normalizeRecurrenceLabel(repeatedTask) {
  if (typeof repeatedTask !== 'string') return 'None'
  const trimmed = repeatedTask.trim()
  const key = trimmed.toLowerCase()
  return RECURRENCE_MAP[key] ?? (trimmed || 'None')
}

export function formatLocalDateKey(date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function computeLeadDaysFromDates(dueDate, now = new Date()) {
  if (typeof dueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
    return null
  }
  const [y, m, d] = dueDate.split('-').map(Number)
  const target = new Date(y, m - 1, d)
  if (Number.isNaN(target.getTime())) return null
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const diffDays = Math.round((target.getTime() - today.getTime()) / 86_400_000)
  return Math.max(0, diffDays)
}

export function addDaysLocalKey(days, now = new Date()) {
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days)
  return formatLocalDateKey(target)
}

/**
 * Evaluates the exported HistGradientBoostingClassifier ensemble exactly matching
 * scikit-learn's `predict_proba` positive-class probability for `is_delayed`.
 */
export function evaluateDelayModel(modelData, priorityLabel, repeatLabel, leadDays) {
  const [priorityCats, repeatCats] = modelData.categories
  const pStr = priorityLabel == null ? 'None' : String(priorityLabel)
  const rStr = repeatLabel == null ? 'None' : String(repeatLabel)

  const pIdx = priorityCats.indexOf(pStr)
  const rIdx = repeatCats.indexOf(rStr)
  const numericLead =
    leadDays === null || leadDays === undefined || Number.isNaN(Number(leadDays))
      ? null
      : Number(leadDays)

  const features = [pIdx, rIdx, numericLead]
  let raw = Number(modelData.baseline)

  const trees = modelData.trees
  for (let t = 0; t < trees.length; t++) {
    const tree = trees[t]
    const nodes = tree.n
    const bitsets = tree.b
    let idx = 0
    while (true) {
      const node = nodes[idx]
      if (node[0] === 1) {
        raw += node[8]
        break
      }
      const fv = features[node[1]]
      let goLeft
      if (node[2] === 1) {
        const ci = Math.trunc(fv)
        goLeft = ci < 0 ? node[5] === 1 : ci < 32 && ((bitsets[node[3]] >>> ci) & 1) === 1
      } else {
        goLeft = fv === null ? node[5] === 1 : fv <= node[4]
      }
      idx = goLeft ? node[6] : node[7]
    }
  }

  return 1 / (1 + Math.exp(-raw))
}

function riskBandFor(prob) {
  if (prob >= 0.55) return 'high'
  if (prob >= 0.25) return 'moderate'
  return 'low'
}

/**
 * Generates live delay risk prediction and GBDT-backed recommendations
 * (suggested priority upgrade & optimal deadline window) for a task being created.
 */
export function buildTaskPrediction(modelData, input, historyTasks = []) {
  const now = input?.now instanceof Date ? input.now : new Date()
  const priority =
    typeof input?.priority === 'string' && APP_PRIORITIES.includes(input.priority.toLowerCase())
      ? input.priority.toLowerCase()
      : 'medium'
  const repeatedLabel = normalizeRecurrenceLabel(input?.repeatedTask)
  const leadDays =
    input?.allocatedLeadDays !== undefined
      ? input.allocatedLeadDays === null
        ? null
        : Math.max(0, Number(input.allocatedLeadDays))
      : computeLeadDaysFromDates(input?.dueDate, now)

  const modelPriority = normalizePriorityLabel(priority)
  const delayProbability = evaluateDelayModel(modelData, modelPriority, repeatedLabel, leadDays)
  const onTimeProbability = 1 - delayProbability
  const riskLevel = riskBandFor(delayProbability)

  // Search higher priority alternatives while preserving recurrence & lead time
  let recommendedPriority = null
  let recommendedPriorityRisk = null
  if (delayProbability >= 0.25) {
    const startIdx = APP_PRIORITIES.indexOf(priority)
    for (let i = startIdx + 1; i < APP_PRIORITIES.length; i++) {
      const candidate = APP_PRIORITIES[i]
      const candidateProb = evaluateDelayModel(
        modelData,
        normalizePriorityLabel(candidate),
        repeatedLabel,
        leadDays,
      )
      if (delayProbability - candidateProb >= 0.15) {
        recommendedPriority = candidate
        recommendedPriorityRisk = candidateProb
        if (candidateProb < 0.25) break
      }
    }
  }

  // Search deadline lead-time alternatives in [1..14] days
  let recommendedLeadDays = null
  let recommendedLeadRisk = null
  const candidateWindows = [1, 2, 3, 4, 5, 7, 10, 14]
  if (leadDays === null) {
    // When no deadline is set yet, suggest the widest healthy window (or lowest risk window)
    let bestDay = 3
    let bestProb = 1
    for (let i = 0; i < candidateWindows.length; i++) {
      const d = candidateWindows[i]
      const prob = evaluateDelayModel(modelData, modelPriority, repeatedLabel, d)
      if (prob < bestProb - 0.02 || (prob <= 0.2 && bestProb <= 0.2 && d <= 4)) {
        bestDay = d
        bestProb = prob
      }
    }
    recommendedLeadDays = bestDay
    recommendedLeadRisk = bestProb
  } else if (delayProbability >= 0.25) {
    // Find widest shorter deadline that noticeably lowers delay risk
    const shorter = candidateWindows.filter((d) => d < leadDays)
    let bestDay = null
    let bestProb = delayProbability
    for (let i = shorter.length - 1; i >= 0; i--) {
      const d = shorter[i]
      const prob = evaluateDelayModel(modelData, modelPriority, repeatedLabel, d)
      if (delayProbability - prob >= 0.12 && prob < bestProb) {
        if (prob < 0.25) {
          bestDay = d
          bestProb = prob
          break
        }
        bestDay = d
        bestProb = prob
      }
    }
    if (bestDay !== null) {
      recommendedLeadDays = bestDay
      recommendedLeadRisk = bestProb
    }
  }

  // Optional live board workload context
  let overdueBacklogCount = 0
  let totalOpenCount = 0
  if (Array.isArray(historyTasks) && historyTasks.length > 0) {
    const todayKey = formatLocalDateKey(now)
    for (const task of historyTasks) {
      if (!task || task.done) continue
      totalOpenCount++
      if (typeof task.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(task.dueDate) && task.dueDate < todayKey) {
        overdueBacklogCount++
      }
    }
  }

  const pct = Math.round(delayProbability * 100)
  const onTimePct = 100 - pct
  const leadLabel = leadDays === null ? 'no deadline' : leadDays === 0 ? 'today (0d)' : `${leadDays}d window`

  let summary
  if (riskLevel === 'high') {
    summary = `${pct}% predicted delay risk for ${modelPriority} priority (${leadLabel}).`
  } else if (riskLevel === 'moderate') {
    summary = `${pct}% delay risk with ${leadLabel} — tighten deadline or raise priority.`
  } else {
    summary = `${onTimePct}% predicted On Time fit (${modelPriority}, ${leadLabel}).`
  }

  const shouldSuggestHabit =
    priority === 'low' && repeatedLabel === 'None' && delayProbability >= 0.6

  return {
    delayProbability,
    onTimeProbability,
    riskLevel,
    leadDays,
    modelPriority,
    repeatedTask: repeatedLabel,
    summary,
    recommendedPriority,
    recommendedPriorityRisk,
    recommendedLeadDays,
    recommendedLeadRisk,
    recommendedDueDate: recommendedLeadDays !== null ? addDaysLocalKey(recommendedLeadDays, now) : null,
    suggestRecurringHabit: shouldSuggestHabit,
    backlogContext:
      totalOpenCount > 0 ? { openTasks: totalOpenCount, overdueTasks: overdueBacklogCount } : null,
    modelInfo: {
      modelClass: modelData.modelClass,
      rocAucOof: modelData.metrics?.rocAucOof ?? 0,
      accuracyOof: modelData.metrics?.accuracyOof ?? 0,
      trainingRows: modelData.trainingRows ?? 0,
    },
  }
}
