import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { buildForeverInstances, type ForeverTables } from './forever-instances'

const tables: ForeverTables = {
  Map: [
    { ID: 36, MapName_lang: 'Deadmines', InstanceType: 1, MaxPlayers: 10, LoadingScreenID: 142 },
    { ID: 429, MapName_lang: 'Dire Maul', InstanceType: 1, MaxPlayers: 5, LoadingScreenID: 82 },
    { ID: 249, MapName_lang: "Onyxia's Lair", InstanceType: 2, MaxPlayers: 40, LoadingScreenID: 61 },
    { ID: 3065, MapName_lang: 'The Hall of Thanes', InstanceType: 1, MaxPlayers: 0, LoadingScreenID: 693 },
    { ID: 209, MapName_lang: "Zul'Farrak", InstanceType: 1, MaxPlayers: 10, LoadingScreenID: 0 },
    { ID: 13, MapName_lang: 'Test Dungeon', InstanceType: 1, MaxPlayers: 0, LoadingScreenID: 61 },
    { ID: 2720, MapName_lang: 'The Searing Basin', InstanceType: 1, MaxPlayers: 0, LoadingScreenID: 4 },
    { ID: 1, MapName_lang: 'Kalimdor', InstanceType: 0, MaxPlayers: 0, LoadingScreenID: 0 },
  ],
  DungeonEncounter: [
    { ID: 3, MapID: 36, Name_lang: 'Gilnid', OrderIndex: 2000, DifficultyID: 0 },
    { ID: 1, MapID: 36, Name_lang: "Rhahk'Zor", OrderIndex: 0, DifficultyID: 0 },
    { ID: 2, MapID: 36, Name_lang: 'Sneed', OrderIndex: 1000, DifficultyID: 0 },
    { ID: 9, MapID: 36, Name_lang: 'Sneed', OrderIndex: 1000, DifficultyID: 198 },
    { ID: 10, MapID: 36, Name_lang: 'Later only', OrderIndex: 3000, DifficultyID: 198 },
    { ID: 20, MapID: 429, Name_lang: 'Zevrim Thornhoof', OrderIndex: 0, DifficultyID: 0 },
    { ID: 30, MapID: 249, Name_lang: 'Onyxia', OrderIndex: 0, DifficultyID: 0 },
    { ID: 40, MapID: 3065, Name_lang: 'Faldrim Anvilmar', OrderIndex: 0, DifficultyID: 0 },
    { ID: 50, MapID: 209, Name_lang: 'Gahz\'rilla', OrderIndex: 0, DifficultyID: 0 },
    { ID: 60, MapID: 13, Name_lang: 'Rahuz', OrderIndex: 0, DifficultyID: 0 },
    { ID: 70, MapID: 2720, Name_lang: 'Testwerk', OrderIndex: 0, DifficultyID: 0 },
  ],
  LFGDungeons: [
    { ID: 5, Name_lang: 'Deadmines', TypeID: 0, ContentTuningID: 1 },
    { ID: 33, Name_lang: 'Dire Maul - East', TypeID: 0, ContentTuningID: 2 },
    { ID: 37, Name_lang: 'Dire Maul - North', TypeID: 0, ContentTuningID: 3 },
    { ID: 45, Name_lang: 'Onyxia', TypeID: 0, ContentTuningID: 4 },
    { ID: 3273, Name_lang: 'Hall of Thanes', TypeID: 0, ContentTuningID: 5 },
    { ID: 23, Name_lang: "Zul'Farak", TypeID: 0, ContentTuningID: 6 },
    { ID: 57, Name_lang: 'Elwynn Forest', TypeID: 4, ContentTuningID: 1 },
  ],
  ContentTuning: [
    { ID: 1, MinLevelSquish: 16, MaxLevelSquish: 16 },
    { ID: 2, MinLevelSquish: 54, MaxLevelSquish: 54 },
    { ID: 3, MinLevelSquish: 56, MaxLevelSquish: 58 },
    { ID: 4, MinLevelSquish: 60, MaxLevelSquish: 60 },
    { ID: 5, MinLevelSquish: 13, MaxLevelSquish: 13 },
    { ID: 6, MinLevelSquish: 42, MaxLevelSquish: 0 },
  ],
  LoadingScreens: [
    { ID: 142, NarrowScreenFileDataID: 500, MainImageFileDataID: 0 },
    { ID: 693, NarrowScreenFileDataID: 0, MainImageFileDataID: 700 },
    { ID: 61, NarrowScreenFileDataID: 600 },
  ],
}

describe('Forever instances', () => {
  const { bundle, art } = buildForeverInstances(tables, '1.60.1.71346', new Date('2026-12-09T00:00:00Z'))
  const named = (name: string) => bundle.instances.find(instance => instance.name === name)

  it('keeps only the dungeons and raids the dungeon finder lists, by level', () => {
    assert.deepEqual(bundle.instances.map(instance => instance.name), ['The Hall of Thanes', 'Deadmines', "Zul'Farrak", 'Dire Maul', "Onyxia's Lair"])
    assert.equal(bundle.gameBuild, '1.60.1.71346')
    assert.equal(bundle.generatedAt, '2026-12-09T00:00:00.000Z')
  })

  it('orders normal-difficulty bosses once each', () => {
    assert.deepEqual(named('Deadmines')!.bosses, [{ encounterId: 1, name: "Rhahk'Zor" }, { encounterId: 2, name: 'Sneed' }, { encounterId: 3, name: 'Gilnid' }])
  })

  it('spans the levels of every listed wing, and keeps the raid size for raids only', () => {
    assert.deepEqual(named('Dire Maul')!.level, { min: 54, max: 58 })
    assert.deepEqual(named("Zul'Farrak")!.level, { min: 42, max: 42 })
    assert.equal(named('Dire Maul')!.players, null)
    assert.equal(named("Onyxia's Lair")!.kind, 'raid')
    assert.equal(named("Onyxia's Lair")!.players, 40)
  })

  it('picks widescreen art over the classic frame', () => {
    assert.deepEqual(art['the-hall-of-thanes'], { wide: 700, classic: 0 })
    assert.deepEqual(art.deadmines, { wide: 0, classic: 500 })
    assert.equal(art.zulfarrak, undefined)
    assert.ok(bundle.instances.every(instance => instance.art === null))
  })
})
