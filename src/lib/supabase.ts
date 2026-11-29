import { createClient } from '@supabase/supabase-js'
import type { Task } from '../types'
import { computeTaskAnalytics } from './analytics'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    supabaseUrl !== 'https://your-project-id.supabase.co' &&
    !supabaseUrl.includes('your-project-id'),
)

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    })
  : null

/** Converts local Task model to Supabase SQL row matching schema.sql */
export function taskToDbRow(task: Task, userId?: string) {
  const analytics = computeTaskAnalytics(task)

  return {
    id: task.id,
    user_id: userId,
    task_name: task.text,
    category: task.category ?? 'Software Engineering',
    priority: analytics.priority,
    done: task.done,
    progress: task.progress,
    notes: task.notes ?? '',
    task_creation_date: analytics.taskCreationDate,
    due_date: analytics.dueDate,
    date_shifted: task.dateShifted || null,
    deadline: analytics.deadline,
    date_completed: task.completedAt || null,
    repeated_task: task.repeatedTask ?? 'None',
    is_shifted: analytics.isShifted,
    shift_count: task.shiftCount ?? 0,
    shift_days: analytics.shiftDays,
    shift_reason: task.shiftReason ?? 'None',
    subtasks: task.subtasks ?? [],
    tags: task.tags ?? [],
    updated_at: new Date().toISOString(),
  }
}

/** Converts Supabase SQL row back to local Task model */
export function dbRowToTask(row: Record<string, unknown>): Task {
  const priorityRaw = String(row.priority || 'Medium').toLowerCase()
  const priority =
    priorityRaw === 'urgent'
      ? 'urgent'
      : priorityRaw === 'high'
        ? 'high'
        : priorityRaw === 'low'
          ? 'low'
          : 'medium'

  return {
    id: String(row.id),
    text: String(row.task_name || 'Untitled'),
    category: typeof row.category === 'string' ? row.category : 'Software Engineering',
    done: Boolean(row.done),
    progress: typeof row.progress === 'number' ? row.progress : 0,
    priority,
    notes: typeof row.notes === 'string' ? row.notes : '',
    createdAt: row.task_creation_date ? new Date(String(row.task_creation_date)).getTime() : Date.now(),
    dueDate: typeof row.deadline === 'string' ? row.deadline : (row.due_date as string | null),
    originalDueDate: row.due_date ? String(row.due_date) : null,
    dateShifted: row.date_shifted ? String(row.date_shifted) : null,
    deadline: row.deadline ? String(row.deadline) : null,
    completedAt: row.date_completed ? String(row.date_completed) : null,
    repeatedTask: (row.repeated_task as Task['repeatedTask']) ?? 'None',
    shiftCount: typeof row.shift_count === 'number' ? row.shift_count : 0,
    shiftDays: typeof row.shift_days === 'number' ? row.shift_days : 0,
    shiftReason: (row.shift_reason as Task['shiftReason']) ?? 'None',
    subtasks: Array.isArray(row.subtasks) ? row.subtasks : [],
    tags: Array.isArray(row.tags) ? row.tags : [],
    dueTime: null,
  }
}

/** Simple Email & Password Auth helpers */
export async function signUpWithEmail(email: string, password: string) {
  if (!supabase) throw new Error('Supabase is not configured')
  return supabase.auth.signUp({ email, password })
}

export async function signInWithEmail(email: string, password: string) {
  if (!supabase) throw new Error('Supabase is not configured')
  return supabase.auth.signInWithPassword({ email, password })
}

export async function signOutSupabase() {
  if (!supabase) return
  return supabase.auth.signOut()
}

export async function getSupabaseSession() {
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  return data.session
}
