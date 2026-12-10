import { describe, expect, it, vi } from 'vite-plus/test'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Character } from '../../../shared/domain'
import { foreverInstances } from './instances'

const search = vi.hoisted(() => ({ value: {} as Record<string, string> }))
vi.mock('@tanstack/react-router', () => ({ useSearch: () => search.value, useNavigate: () => () => {} }))
vi.mock('../ai/BossCoach', () => ({ BossCoach: () => null }))
const { ForeverInstancesPage } = await import('./ForeverInstancesPage')

const character = { id: 'f1', name: 'Kaitlyn', level: 58, className: 'Paladin', specId: 1486, edition: 'forever' } as unknown as Character
const page = (kind: 'dungeon' | 'raid', open: Record<string, string> = {}) => { search.value = open; return renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}><ForeverInstancesPage character={character} kind={kind} /></QueryClientProvider>) }
const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/'/g, '&#x27;').replace(/"/g, '&quot;')

describe('Forever dungeons and raids page', () => {
  it('lists each dungeon with its level and bosses, marking the ones at your level', () => {
    const html = page('dungeon')
    for (const dungeon of foreverInstances('dungeon')) expect(html).toContain(`Open ${escape(dungeon.name)}`)
    expect(html).toContain('Your level')
    expect(html).toContain('Method')
    expect(html).not.toContain('Molten Core')
  })

  it('opens a dungeon with the guide, a role picker, play, boss strategy, and its trash', () => {
    const dungeon = foreverInstances('dungeon').find(entry => entry.trash.length && entry.bosses[0]!.abilities.length)!
    const html = page('dungeon', { dungeon: dungeon.slug })
    expect(html).toContain('All dungeons')
    expect(html).toContain('Read as')
    expect(html).toContain('Play')
    expect(html).toContain(escape(dungeon.bosses[0]!.abilities[0]!.name))
    expect(html).toContain(escape(dungeon.trash[0]!.name))
    expect(html).toContain('Full guide')
  })

  it('opens a raid with its bosses in the guide order', () => {
    const raid = foreverInstances('raid').find(entry => entry.bosses.length > 1)!
    const html = page('raid', { raid: raid.slug })
    expect(html).toContain('All raids')
    const at = raid.bosses.map(boss => html.indexOf(`<b>${escape(boss.name)}</b>`))
    expect(at.every(index => index > 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })

  it('marks rare spawns and plays one boss at a time', () => {
    const dungeon = foreverInstances('dungeon').find(entry => entry.bosses.some(boss => boss.rare))!
    expect(page('dungeon', { dungeon: dungeon.slug })).toContain('Rare spawn')
    // The play bar asks the desktop bridge whether it can pop out a window
    vi.stubGlobal('window', {})
    const html = page('dungeon', { dungeon: dungeon.slug, play: '1' })
    expect(html).toContain(`${escape(dungeon.name)} play mode`)
    // Rare spawns sit outside the count, as they do on the boss cards
    expect(html).toContain(dungeon.bosses[0]!.rare ? 'Rare spawn' : `Boss 1 of ${dungeon.bosses.filter(boss => !boss.rare).length}`)
    vi.unstubAllGlobals()
  })
})
