import { describe, expect, it } from 'vitest'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStore } from '../server/store.mjs'

describe('JSON store', () => {
  it('starts fresh when the file does not exist', () => {
    const dir = mkdtempSync(join(tmpdir(), 'saathi-store-new-'))
    try {
      const store = createStore({ dataDir: dir })
      expect(store.data.users).toEqual([])
      expect(store.data.schemaVersion).toBe(1)
      expect(store.data.revisions).toEqual({ personal: {}, teamTasks: {} })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('backs up a corrupt file and fails loudly instead of wiping it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'saathi-store-corrupt-'))
    try {
      const file = join(dir, 'db.json')
      writeFileSync(file, '{ not json', 'utf8')
      expect(() => createStore({ dataDir: dir })).toThrow()
      const backups = readdirSync(dir).filter((name) => name.includes('.corrupt-'))
      expect(backups).toHaveLength(1)
      expect(readFileSync(join(dir, backups[0]), 'utf8')).toBe('{ not json')
      expect(readFileSync(file, 'utf8')).toBe('{ not json')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('allows reentrant use in one process and normalizes revision shapes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'saathi-store-reentrant-'))
    try {
      mkdirSync(dir, { recursive: true })
      writeFileSync(
        join(dir, 'db.json'),
        JSON.stringify({ users: [], teamTasks: { team1: [{ id: 'legacy', text: 'Old task' }] } }),
        'utf8',
      )
      const first = createStore({ dataDir: dir })
      expect(() => createStore({ dataDir: dir })).not.toThrow()
      expect(first.data.teamTasks.team1[0].version).toBe(1)
      expect(first.data.revisions.personal).toEqual({})
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
