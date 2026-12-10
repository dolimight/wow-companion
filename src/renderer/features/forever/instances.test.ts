import { describe, expect, it } from 'vite-plus/test'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { foreverBundle, foreverInstance, foreverInstances } from './instances'

describe('bundled WoW: Forever instances', () => {
  it('lists dungeons and raids with bosses, levels, and art that ships with the app', () => {
    expect(foreverBundle?.gameBuild).toMatch(/^1\.\d+\.\d+\.\d+$/)
    const all = [...foreverInstances('dungeon'), ...foreverInstances('raid')]
    expect(foreverInstances('dungeon').length).toBeGreaterThan(10)
    expect(foreverInstances('raid').length).toBeGreaterThan(0)
    expect(new Set(all.map(instance => instance.slug)).size).toBe(all.length)
    for (const instance of all) {
      expect(instance.bosses.length).toBeGreaterThan(0)
      expect(new Set(instance.bosses.map(boss => boss.name)).size).toBe(instance.bosses.length)
      if (instance.level) expect(instance.level.min).toBeLessThanOrEqual(instance.level.max)
      if (instance.art) expect(existsSync(path.resolve('public/assets', instance.art))).toBe(true)
    }
  })

  it('finds an instance by kind and slug', () => {
    const first = foreverInstances('raid')[0]!
    expect(foreverInstance('raid', first.slug)).toEqual(first)
    expect(foreverInstance('dungeon', first.slug)).toBeNull()
    expect(foreverInstance('raid', undefined)).toBeNull()
  })
})
