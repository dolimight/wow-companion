import { describe, expect, it } from 'vite-plus/test'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { abilityFlags, bossNotes, foreverBundle, foreverInstance, foreverInstances, journalBoss } from './instances'

describe('bundled WoW: Forever instances', () => {
  it('lists dungeons and raids with guides, bosses, levels, and art and icons that ship with the app', () => {
    expect(foreverBundle?.gameBuild).toMatch(/^1\.\d+\.\d+\.\d+$/)
    const all = [...foreverInstances('dungeon'), ...foreverInstances('raid')]
    expect(foreverInstances('dungeon').length).toBeGreaterThan(20)
    expect(foreverInstances('raid').map(raid => raid.name)).toEqual(expect.arrayContaining(["Onyxia's Lair", 'Hyjal Summit', 'The Barrow Deeps']))
    expect(new Set(all.map(instance => instance.slug)).size).toBe(all.length)
    for (const instance of all) {
      expect(instance.source?.url).toMatch(/^https:\/\//)
      expect(instance.bosses.length).toBeGreaterThan(0)
      expect(new Set(instance.bosses.map(boss => boss.encounterId)).size).toBe(instance.bosses.length)
      if (instance.level) expect(instance.level.min).toBeLessThanOrEqual(instance.level.max)
      if (instance.art) expect(existsSync(path.resolve('public/assets', instance.art))).toBe(true)
      for (const boss of instance.bosses) for (const icon of [boss.portrait, ...boss.abilities.map(ability => ability.icon), ...boss.loot.map(item => item.icon)]) if (icon) expect(existsSync(path.resolve('public/assets/icons', `${icon}.png`))).toBe(true)
    }
  })

  it('writes guide text without trailing periods', () => {
    for (const instance of [...foreverInstances('dungeon'), ...foreverInstances('raid')]) {
      const lines = [instance.summary, ...instance.trash.map(entry => entry.note), ...instance.bosses.flatMap(boss => [boss.overview, ...boss.abilities.map(ability => ability.text), ...Object.values(bossNotes(boss)).flat()])]
      for (const line of lines) if (line) expect(line.endsWith('.'), line).toBe(false)
    }
  })

  it('finds an instance by kind and slug', () => {
    const first = foreverInstances('raid')[0]!
    expect(foreverInstance('raid', first.slug)).toEqual(first)
    expect(foreverInstance('dungeon', first.slug)).toBeNull()
    expect(foreverInstance('raid', undefined)).toBeNull()
  })

  it('reads what an ability asks of each role', () => {
    expect(abilityFlags('Holy Light', 'Must be interrupted')).toEqual(['interruptible'])
    expect(abilityFlags('Curse of Tongues', 'Should be decursed')).toEqual(['curse'])
    expect(abilityFlags('Shadow Word: Pain', 'Dispellable')).toEqual(['magic'])
    expect(abilityFlags('Virulent Poison', 'Needs dispelling')).toEqual(['poison'])
    expect(abilityFlags('Singularity', 'Being sucked in is instant death')).toEqual(['deadly'])
    expect(abilityFlags('Shield Wall', 'Cannot be dispelled; wait it out')).toEqual([])
    expect(abilityFlags('Firestorm', 'Non-interruptible, so move out')).toEqual([])
    const boss = journalBoss(foreverInstances('dungeon')[0]!.bosses[0]!)
    expect(boss.tips).toEqual([])
    expect(new Set(boss.abilities.map(ability => ability.id)).size).toBe(boss.abilities.length)
  })
})
