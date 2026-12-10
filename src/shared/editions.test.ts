import { describe, expect, it } from 'vite-plus/test'
import { allowsWorkspace, editionOf, inEdition, workspaceLinks } from './editions'
import { appSettingsSchema, characterSchema } from './domain'

describe('editions', () => {
  it('keeps Retail-only planning pages out of Forever', () => {
    expect(workspaceLinks('retail')).toEqual(['characters', 'tonight', 'week', 'models'])
    expect(workspaceLinks('forever')).toEqual(['characters', 'models'])
    expect(allowsWorkspace('forever', 'tonight')).toBe(false)
    expect(allowsWorkspace('forever', 'models')).toBe(true)
  })
  it('treats characters saved before editions as Retail', () => {
    const saved = characterSchema.parse({ id: 'a', region: 'us', realm: 'Realm', name: 'Astra' })
    expect(saved.edition).toBe('retail')
    expect(editionOf(saved)).toBe('retail')
    expect(editionOf({ edition: 'forever' })).toBe('forever')
    expect(editionOf(null)).toBe('retail')
  })
  it('splits the roster by edition', () => {
    const roster = [{ id: 'r', edition: 'retail' as const }, { id: 'f', edition: 'forever' as const }, { id: 'old' }]
    expect(inEdition(roster, 'retail').map(entry => entry.id)).toEqual(['r', 'old'])
    expect(inEdition(roster, 'forever').map(entry => entry.id)).toEqual(['f'])
  })
  it('opens Retail and keeps old settings valid', () => {
    const settings = appSettingsSchema.parse({ lastCharacterId: 'r' })
    expect(settings.edition).toBe('retail')
    expect(settings.lastCharacterIds).toEqual({})
    expect(appSettingsSchema.parse({ edition: 'forever', lastCharacterIds: { forever: 'f' } }).lastCharacterIds.forever).toBe('f')
  })
})
