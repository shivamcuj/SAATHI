import { describe, expect, it } from 'vitest'
import {
  analyzeNewTaskPrediction,
  computeLeadDays,
  getTrainedModelSummary,
  predictDelayProbability,
} from '../src/lib/delayModel'
import type { Task } from '../src/types'

describe('Trained GBDT Delay Prediction Model', () => {
  it('loads the exported HistGradientBoostingClassifier metadata', () => {
    const meta = getTrainedModelSummary()
    expect(meta.modelClass).toBe('HistGradientBoostingClassifier')
    expect(meta.trainingRows).toBe(4000)
    expect(meta.metrics.rocAucOof).toBeCloseTo(0.9399, 4)
    expect(meta.metrics.accuracyOof).toBeCloseTo(0.8575, 4)
  })

  it('matches scikit-learn gbdt_delay_model.joblib probabilities across feature combinations', () => {
    // Verified reference values produced by C:\Users\skuma\Downloads\Samagra\Model Train\gbdt_delay_model.joblib
    const cases: Array<{
      priority: string
      repeatedTask: string
      leadDays: number | null
      expected: number
    }> = [
      { priority: 'low', repeatedTask: 'None', leadDays: 1, expected: 0.9423 },
      { priority: 'low', repeatedTask: 'None', leadDays: 14, expected: 0.9937 },
      { priority: 'low', repeatedTask: 'Daily', leadDays: 1, expected: 0.0214 },
      { priority: 'medium', repeatedTask: 'None', leadDays: 3, expected: 0.1220 },
      { priority: 'medium', repeatedTask: 'None', leadDays: 7, expected: 0.3436 },
      { priority: 'medium', repeatedTask: 'None', leadDays: 14, expected: 0.7078 },
      { priority: 'medium', repeatedTask: 'Daily', leadDays: 1, expected: 0.0014 },
      { priority: 'high', repeatedTask: 'None', leadDays: 1, expected: 0.0116 },
      { priority: 'high', repeatedTask: 'None', leadDays: 14, expected: 0.4382 },
      { priority: 'urgent', repeatedTask: 'None', leadDays: 1, expected: 0.0024 },
      { priority: 'low', repeatedTask: 'None', leadDays: null, expected: 0.9930 },
      { priority: 'medium', repeatedTask: 'None', leadDays: null, expected: 0.3429 },
      { priority: 'Unknown', repeatedTask: 'None', leadDays: 5, expected: 0.3044 },
    ]

    for (const c of cases) {
      const prob = predictDelayProbability({
        priority: c.priority,
        repeatedTask: c.repeatedTask,
        allocatedLeadDays: c.leadDays,
      })
      expect(prob).toBeCloseTo(c.expected, 3)
    }
  })

  it('computes calendar lead days safely relative to local date', () => {
    const now = new Date(2026, 11, 29, 10, 0, 0)
    expect(computeLeadDays(null, now)).toBeNull()
    expect(computeLeadDays('', now)).toBeNull()
    expect(computeLeadDays('2026-12-29', now)).toBe(0)
    expect(computeLeadDays('2026-12-30', now)).toBe(1)
    expect(computeLeadDays('2027-01-12', now)).toBe(14)
    expect(computeLeadDays('2026-12-20', now)).toBe(0)
  })

  it('provides actionable counterfactual recommendations when delay risk is elevated', () => {
    const now = new Date(2026, 11, 29, 10, 0, 0)

    // Medium + None + 14 days (~70.8% risk) -> suggests shorter deadline & higher priority
    const highRisk = analyzeNewTaskPrediction({
      priority: 'medium',
      repeatedTask: 'None',
      dueDate: '2027-01-12',
      now,
    })
    expect(highRisk.riskLevel).toBe('high')
    expect(highRisk.leadDays).toBe(14)
    expect(highRisk.recommendedLeadDays).toBeLessThan(14)
    expect(highRisk.recommendedDueDate).toBeTruthy()
    expect(highRisk.recommendedPriority).toBeTruthy()
    expect(highRisk.recommendedLeadRisk!).toBeLessThan(0.25)

    // Low + None + 7 days (~99.3% risk) -> also suggests Daily habit
    const lowNonRepeat = analyzeNewTaskPrediction({
      priority: 'low',
      repeatedTask: 'None',
      dueDate: '2027-01-05',
      now,
    })
    expect(lowNonRepeat.riskLevel).toBe('high')
    expect(lowNonRepeat.suggestRecurringHabit).toBe(true)
    expect(lowNonRepeat.recommendedPriority).toBe('high')

    // Urgent + Daily + tomorrow -> healthy low risk
    const healthy = analyzeNewTaskPrediction({
      priority: 'urgent',
      repeatedTask: 'Daily',
      dueDate: '2026-12-30',
      now,
    })
    expect(healthy.riskLevel).toBe('low')
    expect(healthy.delayProbability).toBeLessThan(0.01)
    expect(healthy.recommendedPriority).toBeNull()
  })

  it('summarizes open and overdue tasks in workspace backlog context', () => {
    const now = new Date(2026, 11, 29, 10, 0, 0)
    const tasks: Task[] = [
      {
        id: 'TSK-00001',
        text: 'Overdue task',
        done: false,
        priority: 'high',
        dueDate: '2026-12-27',
        dueTime: null,
        progress: 0,
        notes: '',
        createdAt: 1000,
      },
      {
        id: 'TSK-00002',
        text: 'Done task',
        done: true,
        priority: 'low',
        dueDate: '2026-12-20',
        dueTime: null,
        progress: 100,
        notes: '',
        createdAt: 1001,
      },
    ]

    const pred = analyzeNewTaskPrediction(
      { priority: 'medium', repeatedTask: 'None', dueDate: '2026-12-31', now },
      tasks,
    )
    expect(pred.backlogContext).toEqual({ openTasks: 1, overdueTasks: 1 })
  })
})
