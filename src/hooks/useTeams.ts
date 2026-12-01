import { useCallback, useEffect, useRef, useState } from 'react'
import type { Team } from '../types'
import {
  ApiError,
  addTeamMember,
  cancelTeamInvite,
  createTeam as apiCreateTeam,
  deleteTeam as apiDeleteTeam,
  getTeams,
  leaveTeam as apiLeaveTeam,
  removeTeamMember,
  renameTeam as apiRenameTeam,
} from '../lib/api'
import { cacheTeams, loadCachedTeams } from '../lib/offlineQueue'

function describe(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected error'
}

/** The signed-in user's teams, refreshed when the tab regains focus. */
export function useTeams() {
  const [teams, setTeams] = useState<Team[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const upsert = useCallback((team: Team) => {
    setTeams((current) => {
      const index = current.findIndex((entry) => entry.id === team.id)
      if (index === -1) return [...current, team]
      const next = [...current]
      next[index] = team
      return next
    })
  }, [])

  const remove = useCallback((teamId: string) => {
    setTeams((current) => current.filter((entry) => entry.id !== teamId))
  }, [])

  const refresh = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const list = await getTeams()
      if (!alive.current) return
      setTeams(list)
      cacheTeams(list)
      setError(null)
    } catch (err) {
      if (err instanceof ApiError && err.status === 0) {
        const cached = loadCachedTeams()
        if (cached.length > 0 && alive.current) {
          setTeams(cached)
          setError(null)
          return
        }
      }
      if (alive.current && !silent) setError(describe(err))
    } finally {
      if (alive.current && !silent) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    function maybeRefresh() {
      if (document.visibilityState === 'visible') void refresh(true)
    }
    const interval = window.setInterval(maybeRefresh, 20000)
    document.addEventListener('visibilitychange', maybeRefresh)
    window.addEventListener('focus', maybeRefresh)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', maybeRefresh)
      window.removeEventListener('focus', maybeRefresh)
    }
  }, [refresh])

  const createTeam = useCallback(
    async (name: string) => {
      const team = await apiCreateTeam(name)
      if (alive.current) upsert(team)
      return team
    },
    [upsert],
  )

  const renameTeam = useCallback(
    async (teamId: string, name: string) => {
      const team = await apiRenameTeam(teamId, name)
      if (alive.current) upsert(team)
      return team
    },
    [upsert],
  )

  const deleteTeam = useCallback(
    async (teamId: string) => {
      await apiDeleteTeam(teamId)
      if (alive.current) remove(teamId)
    },
    [remove],
  )

  const addMember = useCallback(
    async (teamId: string, email: string) => {
      const result = await addTeamMember(teamId, email)
      if (alive.current) upsert(result.team)
      return result
    },
    [upsert],
  )

  const removeMember = useCallback(
    async (teamId: string, userId: string) => {
      const team = await removeTeamMember(teamId, userId)
      if (alive.current) upsert(team)
      return team
    },
    [upsert],
  )

  const cancelInvite = useCallback(
    async (teamId: string, inviteId: string) => {
      const team = await cancelTeamInvite(teamId, inviteId)
      if (alive.current) upsert(team)
      return team
    },
    [upsert],
  )

  const leaveTeam = useCallback(
    async (teamId: string) => {
      await apiLeaveTeam(teamId)
      if (alive.current) remove(teamId)
    },
    [remove],
  )

  return {
    teams,
    loading,
    error,
    refresh,
    createTeam,
    renameTeam,
    deleteTeam,
    addMember,
    removeMember,
    cancelInvite,
    leaveTeam,
  }
}
