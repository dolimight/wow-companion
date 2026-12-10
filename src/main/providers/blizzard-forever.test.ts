import { describe, expect, it } from 'vite-plus/test'
import { blizzardNamespace, characterPath, parseBlizzardProfile } from './blizzard'

describe('WoW: Forever on the Blizzard API', () => {
  it('uses the Forever namespaces beside Retail ones', () => {
    expect(blizzardNamespace('profile', 'us')).toBe('profile-us')
    expect(blizzardNamespace('profile', 'eu', 'forever')).toBe('profile-forever-eu')
    expect(blizzardNamespace('static', 'us', 'forever')).toBe('static-forever-us')
  })
  it('addresses Forever characters by name and surname instead of realm', () => {
    expect(characterPath({ realm: "Zul'jin", name: 'Dolimight' })).toBe('/profile/wow/character/zuljin/dolimight')
    expect(characterPath({ realm: 'Forever', name: 'Astra', surname: 'Dawnwhisper', edition: 'forever' })).toBe('/profile/wow/character/astra-dawnwhisper')
  })
  it('reads a profile that has no realm', () => {
    const profile = parseBlizzardProfile({ summary: { id: 7, name: 'Astra', level: 42, character_class: { id: 1, name: 'Warrior' } }, equipment: null, appearance: null, media: null, keystone: null, keystoneSeason: null, keystoneTimers: {}, pvp: [], statistics: null, specializations: null, raids: null, currentExpansionId: null }, 'us')
    expect(profile).toMatchObject({ name: 'Astra', realm: 'Forever', realmSlug: 'forever', level: 42, className: 'Warrior' })
  })
})

describe('Forever account characters', () => {
  it('keeps Blizzard profile links and reads the surname from them', async () => {
    const { profilePathOf, surnameFromPath } = await import('./blizzard')
    expect(profilePathOf('https://us.api.blizzard.com/profile/wow/character/kaitlyn-ironbrew?namespace=profile-forever-us')).toBe('/profile/wow/character/kaitlyn-ironbrew')
    expect(profilePathOf('https://us.api.blizzard.com/profile/wow/character/zuljin/dolimight')).toBe('/profile/wow/character/zuljin/dolimight')
    expect(profilePathOf('https://us.api.blizzard.com/data/wow/item/1')).toBeNull()
    expect(profilePathOf('not a url')).toBeNull()
    expect(surnameFromPath('/profile/wow/character/kaitlyn-ironbrew')).toBe('Ironbrew')
    expect(surnameFromPath('/profile/wow/character/kaitlyn')).toBeNull()
    expect(surnameFromPath('/profile/wow/character/zuljin/dolimight')).toBeNull()
  })
})
