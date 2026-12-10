import { describe, expect, it, vi } from 'vite-plus/test'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Character } from '../../../shared/domain'
import { foreverInstances } from './instances'

const search = vi.hoisted(() => ({ value: {} as Record<string, string> }))
vi.mock('@tanstack/react-router', () => ({ useSearch: () => search.value, useNavigate: () => () => {} }))
const { ForeverInstancesPage } = await import('./ForeverInstancesPage')

const character = { id: 'f1', name: 'Kaitlyn', level: 58, edition: 'forever' } as unknown as Character
const page = (kind: 'dungeon' | 'raid', open: Record<string, string> = {}) => { search.value = open; return renderToStaticMarkup(<ForeverInstancesPage character={character} kind={kind} />) }

describe('Forever dungeons and raids page', () => {
  it('lists each dungeon with its level and bosses, marking the ones at your level', () => {
    const html = page('dungeon')
    for (const dungeon of foreverInstances('dungeon')) expect(html).toContain(`Open ${dungeon.name.replace(/'/g, '&#x27;')}`)
    expect(html).toContain('Your level')
    expect(html).not.toContain('Molten Core')
  })

  it('opens a raid with its bosses in order and says why loot is missing', () => {
    const raid = foreverInstances('raid').find(entry => entry.bosses.length > 1)!
    const html = page('raid', { raid: raid.slug })
    expect(html).toContain('All raids')
    const at = raid.bosses.map(boss => html.indexOf(`<b>${boss.name.replace(/'/g, '&#x27;')}</b>`))
    expect(at.every(index => index > 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    expect(html).toContain('Encounter Journal')
  })
})
