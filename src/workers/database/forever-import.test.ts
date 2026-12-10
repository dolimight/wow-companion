import { afterEach, describe, expect, it } from 'vite-plus/test'
import { DatabaseRepository } from './repository'

const databases: DatabaseRepository[] = []
afterEach(() => { for (const database of databases.splice(0)) { try { database.close() } catch { /* closed */ } } })
function repo() { const database = new DatabaseRepository(':memory:'); databases.push(database); return database }
function record(overrides: Record<string, unknown> = {}) {
  return { guid: 'Player-1-ABC', region: 'us', realm: 'Realm One', name: 'Astra', className: 'Mage', raceName: 'Human', observedAt: '2026-12-09T10:00:00.000Z', sessionId: 'session-1', sequence: 1, itemLevel: 40, gear: [], ...overrides }
}
const envelope = (characters: Record<string, unknown>) => ({ schemaVersion: 1, addonVersion: '0.5.3', sourceProfileId: 'profile-a', exportedAt: '2026-12-09T12:00:00.000Z', characters })

describe('WoW: Forever characters', () => {
  it('imports an addon record into the Forever roster with its surname', () => {
    const db = repo()
    const id = db.importSnapshot(envelope({ 'Player-9-F': record({ guid: 'Player-9-F', edition: 'forever', surname: 'Dawnwhisper', realm: 'Forever' }) })).imported[0]!
    const character = db.getCharacter(id)!
    expect(character.edition).toBe('forever')
    expect(character.surname).toBe('Dawnwhisper')
    expect(character.sourceRefs[0]).toMatchObject({ provider: 'addon', edition: 'forever', characterKey: 'Player-9-F' })
  })
  it('keeps records from older addons in Retail', () => {
    const db = repo()
    const id = db.importSnapshot(envelope({ 'Player-1-ABC': record() })).imported[0]!
    expect(db.getCharacter(id)).toMatchObject({ edition: 'retail', surname: null })
  })
  it('never merges a Forever character into a Retail one with the same name and realm', () => {
    const db = repo()
    const retail = db.addCharacter({ name: 'Astra', realm: 'Realm One', region: 'us' })
    const id = db.importSnapshot(envelope({ 'Player-9-F': record({ guid: 'Player-9-F', edition: 'forever', surname: 'Dawnwhisper' }) })).imported[0]!
    expect(id).not.toBe(retail.id)
    expect(db.listCharacters(false).map(character => character.edition).sort()).toEqual(['forever', 'retail'])
  })
  it('accepts a Blizzard Forever profile without a matching realm', () => {
    const db = repo()
    const character = db.addCharacter({ name: 'Astra', surname: 'Dawnwhisper', realm: 'Forever', region: 'us', edition: 'forever' })
    expect(character.sourceRefs[0]).toMatchObject({ provider: 'manual', edition: 'forever', characterKey: 'Astra-Dawnwhisper' })
    const updated = db.applyBlizzardProfile(character.id, { characterId: 7, name: 'Astra', realm: 'Forever', realmSlug: 'forever', region: 'us', level: 42, itemLevel: 40, className: 'Warrior', specName: null, specId: null, raceName: 'Human', raceId: 1, sex: 'female', observedAt: '2026-12-09T09:00:00.000Z', gear: [], observedTransmog: {}, customization: [], renders: { main: null, inset: null, avatar: null, observedAt: null }, ratings: { mythicPlus: null, pvp: null }, collectedAppearanceIds: null } as never)
    expect(updated.level).toBe(42)
    expect(updated.sourceRefs.some(ref => ref.provider === 'blizzard' && ref.edition === 'forever')).toBe(true)
  })
})
