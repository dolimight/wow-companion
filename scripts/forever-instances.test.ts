import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { ForeverGuide } from '../src/shared/forever-instances'
import { buildForeverInstances, bundleIcons, placeKey, type ForeverTables, type JournalExtras } from './forever-instances'

const tables: ForeverTables = {
  Map: [
    { ID: 36, MapName_lang: 'Deadmines', InstanceType: 1, MaxPlayers: 10, LoadingScreenID: 142 },
    { ID: 249, MapName_lang: "Onyxia's Lair", InstanceType: 2, MaxPlayers: 40, LoadingScreenID: 61 },
    { ID: 3065, MapName_lang: 'The Hall of Thanes', InstanceType: 1, MaxPlayers: 0, LoadingScreenID: 693 },
    { ID: 1, MapName_lang: 'Deadmines', InstanceType: 0, MaxPlayers: 0, LoadingScreenID: 0 },
  ],
  DungeonEncounter: [
    { ID: 3, MapID: 36, Name_lang: 'Gilnid', OrderIndex: 2000, DifficultyID: 0 },
    { ID: 9, MapID: 36, Name_lang: 'Sneed', OrderIndex: 1000, DifficultyID: 198 },
    { ID: 2, MapID: 36, Name_lang: 'Sneed', OrderIndex: 1000, DifficultyID: 0 },
    { ID: 30, MapID: 249, Name_lang: 'Onyxia', OrderIndex: 0, DifficultyID: 0 },
    { ID: 40, MapID: 3065, Name_lang: 'Infurnus', OrderIndex: 0, DifficultyID: 0 },
  ],
  LoadingScreens: [
    { ID: 142, NarrowScreenFileDataID: 500, MainImageFileDataID: 0 },
    { ID: 693, NarrowScreenFileDataID: 0, MainImageFileDataID: 700 },
    { ID: 61, NarrowScreenFileDataID: 600 },
  ],
  SpellName: [
    { ID: 20, Name_lang: 'Fire Nova' },
    { ID: 10, Name_lang: 'Fire Nova' },
    { ID: 30, Name_lang: 'Cleave' },
  ],
  SpellMisc: [
    { SpellID: 10, SpellIconFileDataID: 135824 },
    { SpellID: 20, SpellIconFileDataID: 999 },
    { SpellID: 30, SpellIconFileDataID: 0 },
  ],
}

const source = { name: 'Method', url: 'https://www.method.gg/wow-forever/dungeons/the-deadmines', updated: '2026-11-19' }
const guides: Record<string, ForeverGuide> = {
  'the-deadmines': {
    instance: 'The Deadmines', map: 'Deadmines', kind: 'dungeon', source, level: { min: 17, max: 26 }, players: null, summary: 'Defias hideout',
    bosses: [
      { name: "Sneed and Sneed's Shredder", overview: 'Kill the shredder first', abilities: [{ name: 'Fire Nova', text: 'Burns nearby players' }, { name: 'Terrify', text: 'Fears' }], tank: ['Face it away'] },
      { name: 'Miner Johnson', rare: true, overview: 'A rare spawn', abilities: [] },
      { name: 'Gilnid', overview: 'Smelter', abilities: [{ name: 'Cleave', text: 'Hits in front' }], everyone: [] },
    ],
    trash: [{ name: 'Defias Pirate', note: 'Kill the parrot' }],
  },
  'hall-of-thanes': { instance: 'The Hall of Thanes', kind: 'dungeon', source, level: { min: 13, max: 13 }, players: null, summary: 'Dwarven halls', bosses: [{ name: 'Infurnus', overview: '', abilities: [] }] },
  'onyxias-lair': { instance: "Onyxia's Lair", kind: 'raid', source, level: { min: 60, max: 60 }, players: null, summary: 'Dragon', bosses: [{ name: 'Onyxia', overview: 'Three phases', abilities: [] }] },
  'the-drowned-city': { instance: 'The Drowned City', kind: 'dungeon', source, level: { min: 35, max: 40 }, players: null, summary: 'Newer than the files', bosses: [{ name: 'Tidecaller', overview: '', abilities: [] }, { name: 'Abyssal Maw', overview: '', abilities: [] }] },
}

const journal: JournalExtras = (instance, boss) => instance === 'Deadmines' && boss === 'Gilnid'
  ? { portrait: 77, loot: [{ id: 5199, name: 'Smelting Pants', quality: 3, slot: 'Legs', inventoryType: 7, armor: 'Leather', icon: 134586, requiredLevel: 15 }] }
  : { portrait: null, loot: [] }

describe('Forever instances', () => {
  const { bundle, art } = buildForeverInstances(guides, tables, '1.60.1.71346', journal, new Date('2026-12-09T00:00:00Z'))
  const slug = (name: string) => bundle.instances.find(instance => instance.slug === name)!

  it('lists every guide by level, including content newer than the game files', () => {
    assert.deepEqual(bundle.instances.map(instance => instance.slug), ['hall-of-thanes', 'the-deadmines', 'the-drowned-city', 'onyxias-lair'])
    assert.equal(bundle.gameBuild, '1.60.1.71346')
    assert.equal(bundle.generatedAt, '2026-12-09T00:00:00.000Z')
  })

  it('matches the game map by its own name or the guide map hint', () => {
    assert.equal(slug('the-deadmines').mapId, 36)
    assert.equal(slug('hall-of-thanes').mapId, 3065)
    assert.equal(slug('onyxias-lair').mapId, 249)
    assert.equal(slug('the-drowned-city').mapId, null)
    assert.equal(placeKey('The Hall of Thanes'), placeKey('Hall of Thanes'))
  })

  it('takes encounter ids from the normal difficulty, and gives unlisted bosses ids clear of the game', () => {
    assert.deepEqual(slug('the-deadmines').bosses.map(boss => boss.encounterId).slice(0, 1), [2])
    assert.equal(slug('the-deadmines').bosses[2]!.encounterId, 3)
    const unlisted = [slug('the-deadmines').bosses[1]!, ...slug('the-drowned-city').bosses].map(boss => boss.encounterId)
    assert.ok(unlisted.every(id => id >= 900000))
    assert.equal(new Set(unlisted).size, unlisted.length)
  })

  it('keeps the guide strategy, marks rare spawns, and drops empty notes', () => {
    const [sneed, johnson, gilnid] = slug('the-deadmines').bosses
    assert.deepEqual(sneed!.tank, ['Face it away'])
    assert.equal(johnson!.rare, true)
    assert.equal(sneed!.rare, undefined)
    assert.equal('everyone' in gilnid!, false)
    assert.deepEqual(slug('the-deadmines').trash, [{ name: 'Defias Pirate', note: 'Kill the parrot' }])
  })

  it('takes ability icons from the first game spell of that name', () => {
    assert.deepEqual(slug('the-deadmines').bosses[0]!.abilities.map(ability => ability.icon), [135824, null])
    assert.equal(slug('the-deadmines').bosses[2]!.abilities[0]!.icon, null)
  })

  it('adds journal portraits and loot, and lists every icon to bundle', () => {
    const gilnid = slug('the-deadmines').bosses[2]!
    assert.equal(gilnid.portrait, 77)
    assert.deepEqual(gilnid.loot.map(item => item.id), [5199])
    assert.deepEqual(bundleIcons(bundle), [77, 134586, 135824])
  })

  it('picks widescreen art over the classic frame, and raid size from the map', () => {
    assert.deepEqual(art['hall-of-thanes'], { wide: 700, classic: 0 })
    assert.deepEqual(art['the-deadmines'], { wide: 0, classic: 500 })
    assert.equal(art['the-drowned-city'], undefined)
    assert.ok(bundle.instances.every(instance => instance.art === null))
    assert.equal(slug('onyxias-lair').players, 40)
    assert.equal(slug('the-deadmines').players, null)
  })
})
