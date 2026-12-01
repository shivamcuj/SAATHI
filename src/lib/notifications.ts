import { LocalNotifications } from '@capacitor/local-notifications'
import type { Task } from '../types'
import { isNativeApp } from './capacitor'
import { dateKey, parseDateKey, parseTime } from './tasks'

const PREF_KEY = 'saathi.notifications.enabled'
const STREAK_REMINDER_ID = 90001
const DEADLINE_ID_BASE = 10000
const MAX_SCHEDULED_DEADLINES = 40

export function getNotificationsEnabled(): boolean {
  try {
    return localStorage.getItem(PREF_KEY) === '1'
  } catch {
    return false
  }
}

export function setNotificationsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(PREF_KEY, enabled ? '1' : '0')
  } catch {}
}

export async function checkNotificationPermission(): Promise<'granted' | 'denied' | 'prompt'> {
  if (isNativeApp()) {
    try {
      const status = await LocalNotifications.checkPermissions()
      if (status.display === 'granted') return 'granted'
      if (status.display === 'denied') return 'denied'
      return 'prompt'
    } catch {
      return 'prompt'
    }
  }
  if (typeof Notification === 'undefined') return 'denied'
  return Notification.permission === 'default' ? 'prompt' : Notification.permission
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (isNativeApp()) {
    try {
      const current = await LocalNotifications.checkPermissions()
      if (current.display === 'granted') return true
      const next = await LocalNotifications.requestPermissions()
      return next.display === 'granted'
    } catch {
      return false
    }
  }
  if (typeof Notification === 'undefined') return false
  if (Notification.permission === 'granted') return true
  try {
    const result = await Notification.requestPermission()
    return result === 'granted'
  } catch {
    return false
  }
}

/** Computes a deterministic notification ID in [10000..89999] for a task. */
function notificationIdForTask(taskId: string, index: number): number {
  let hash = 0
  for (let i = 0; i < taskId.length; i++) {
    hash = (hash * 31 + taskId.charCodeAt(i)) >>> 0
  }
  return DEADLINE_ID_BASE + ((hash + index) % 79000)
}

/** Computes the local Date when a deadline reminder should fire, or null if in the past. */
export function computeReminderTrigger(task: Task, now: Date = new Date()): Date | null {
  if (task.done || !task.dueDate) return null
  const parsedDate = parseDateKey(task.dueDate)
  if (!parsedDate) return null

  const time = parseTime(task.dueTime)
  if (time) {
    const [hour, minute] = time.split(':').map(Number)
    const dueInstant = new Date(
      parsedDate.getFullYear(),
      parsedDate.getMonth(),
      parsedDate.getDate(),
      hour,
      minute,
      0,
      0,
    )
    // Remind 30 minutes before the deadline (or at the deadline if < 30m away).
    const thirtyMinsBefore = new Date(dueInstant.getTime() - 30 * 60_000)
    if (thirtyMinsBefore.getTime() > now.getTime() + 5_000) return thirtyMinsBefore
    if (dueInstant.getTime() > now.getTime() + 5_000) return dueInstant
    return null
  }

  // Date-only task: remind at 09:00 AM local time on due date.
  const morningReminder = new Date(
    parsedDate.getFullYear(),
    parsedDate.getMonth(),
    parsedDate.getDate(),
    9,
    0,
    0,
    0,
  )
  if (morningReminder.getTime() > now.getTime() + 5_000) return morningReminder

  // If created/viewed later on the due date before 6 PM, schedule a gentle afternoon nudge at 5 PM.
  if (task.dueDate === dateKey(now)) {
    const eveningNudge = new Date(
      parsedDate.getFullYear(),
      parsedDate.getMonth(),
      parsedDate.getDate(),
      17,
      0,
      0,
      0,
    )
    if (eveningNudge.getTime() > now.getTime() + 5_000) return eveningNudge
  }
  return null
}

/**
 * Cancels previously scheduled SAATHI local notifications and schedules fresh ones
 * for upcoming task deadlines and incomplete Daily streak tasks.
 */
export async function syncTaskNotifications(tasks: Task[], now: Date = new Date()): Promise<number> {
  if (!getNotificationsEnabled()) {
    await cancelAllTaskNotifications()
    return 0
  }

  if (!isNativeApp()) {
    return 0
  }

  const perm = await checkNotificationPermission()
  if (perm !== 'granted') return 0

  try {
    await cancelAllTaskNotifications()

    const upcoming = tasks
      .map((task, idx) => ({ task, trigger: computeReminderTrigger(task, now), idx }))
      .filter((item): item is { task: Task; trigger: Date; idx: number } => item.trigger !== null)
      .sort((a, b) => a.trigger.getTime() - b.trigger.getTime())
      .slice(0, MAX_SCHEDULED_DEADLINES)

    const notifications = upcoming.map(({ task, trigger, idx }) => ({
      id: notificationIdForTask(task.id, idx),
      title: task.repeatedTask === 'Daily' ? 'Daily Streak Reminder' : 'Task Deadline Reminder',
      body: task.dueTime ? `${task.text} (due at ${task.dueTime})` : task.text,
      schedule: { at: trigger, allowWhileIdle: true },
    }))

    // Evening streak safeguard at 8:00 PM if any Daily task is still pending today.
    const pendingDaily = tasks.filter((t) => !t.done && t.repeatedTask === 'Daily')
    if (pendingDaily.length > 0) {
      const eightPm = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 20, 0, 0, 0)
      if (eightPm.getTime() > now.getTime() + 10_000) {
        notifications.push({
          id: STREAK_REMINDER_ID,
          title: 'Keep Your Daily Streak Alive',
          body: `${pendingDaily.length} daily ${pendingDaily.length === 1 ? 'task' : 'tasks'} still waiting to be completed today.`,
          schedule: { at: eightPm, allowWhileIdle: true },
        })
      }
    }

    if (notifications.length > 0) {
      await LocalNotifications.schedule({ notifications })
    }
    return notifications.length
  } catch {
    return 0
  }
}

export async function cancelAllTaskNotifications(): Promise<void> {
  if (!isNativeApp()) return
  try {
    const pending = await LocalNotifications.getPending()
    if (pending.notifications.length > 0) {
      await LocalNotifications.cancel({
        notifications: pending.notifications.map((n) => ({ id: n.id })),
      })
    }
  } catch {
    // Ignore cleanup failures when permissions aren't granted.
  }
}

export async function sendTestNotification(): Promise<{ ok: boolean; message: string }> {
  const granted = await requestNotificationPermission()
  if (!granted) {
    return { ok: false, message: 'Notification permission was denied.' }
  }

  if (isNativeApp()) {
    try {
      await LocalNotifications.schedule({
        notifications: [
          {
            id: 99999,
            title: 'SAATHI Reminders Enabled',
            body: 'You will receive alerts for upcoming deadlines and daily streaks.',
            schedule: { at: new Date(Date.now() + 2000), allowWhileIdle: true },
          },
        ],
      })
      return { ok: true, message: 'Android reminder test scheduled.' }
    } catch {
      return { ok: false, message: 'Could not schedule Android notification.' }
    }
  }

  if (typeof Notification !== 'undefined') {
    try {
      new Notification('SAATHI Reminders Enabled', {
        body: 'Deadline & daily streak reminders are active on this device.',
      })
      return { ok: true, message: 'Browser notifications enabled.' }
    } catch {
      return { ok: true, message: 'Notifications preference saved.' }
    }
  }
  return { ok: true, message: 'Notifications preference saved.' }
}
