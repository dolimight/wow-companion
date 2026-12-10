/**
 * Bundles WoW: Forever's dungeons and raids from the installed Forever client: each instance the dungeon finder lists,
 * with its level, raid size, bosses in order, and loading-screen art. Forever has no Encounter Journal, so loot and
 * abilities are not in its game files
 *
 * npm run forever-instances [-- --cache <folder>]
 */
import { execFile } from 'node:child_process'
import { access, mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { dungeonKey } from '../src/shared/dungeons'
import type { ForeverInstance, ForeverInstances } from '../src/shared/forever-instances'
import { raidSlug } from '../src/shared/raids'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const run = promisify(execFile)

type Row = Record<string, unknown>
export type ForeverTables = { Map: Row[]; DungeonEncounter: Row[]; LFGDungeons: Row[]; ContentTuning: Row[]; LoadingScreens: Row[] }

const num = (value: unknown) => Number(Array.isArray(value) ? value[0] : value) || 0
const text = (value: unknown) => String(value ?? '').trim()
/** "The Hall of Thanes" and "Hall of Thanes" are one place */
const placeKey = (name: string) => dungeonKey(name.replace(/^the\s+/i, ''))
/** Finder names that are spelled differently from the map */
const finderAliases: Record<string, string> = { zulfarak: 'zulfarrak' }
/** Instances the finder lists only by wing, such as "Dire Maul - East" or "Lower Blackrock Spire", or by a short name such as "Onyxia" */
const sameplace = (map: string, finder: string) => map === finder || map.includes(finder) || finder.includes(map)

/** Dungeon finder entries: dungeons and raids, not zones (4) or battlegrounds (5) */
const instanceTypes = new Set([0, 1, 2])
const dungeonMap = 1
const raidMap = 2

/** A loading screen's widescreen picture, and the classic 4:3 one framed in a border with the game's logo */
export type ScreenArt = { wide: number; classic: number }
export const screenArt = (screen: Row | undefined): ScreenArt => ({ wide: num(screen?.MainImageFileDataID) || num(screen?.WideScreen169FileDataID) || num(screen?.WideScreenFileDataID), classic: num(screen?.NarrowScreenFileDataID) })

export function buildForeverInstances(tables: ForeverTables, build: string, now = new Date()): { bundle: ForeverInstances; art: Record<string, ScreenArt> } {
  const tuning = new Map(tables.ContentTuning.map(row => [num(row.ID), row]))
  const screens = new Map(tables.LoadingScreens.map(row => [num(row.ID), row]))
  const finder = tables.LFGDungeons.filter(row => instanceTypes.has(num(row.TypeID)) && text(row.Name_lang)).map(row => {
    const levels = tuning.get(num(row.ContentTuningID))
    const min = num(levels?.MinLevelSquish), max = num(levels?.MaxLevelSquish)
    const key = placeKey(text(row.Name_lang))
    return { key: finderAliases[key] ?? key, min, max: Math.max(min, max) }
  })
  const art: Record<string, ScreenArt> = {}
  const seen = new Set<string>()
  const instances: ForeverInstance[] = []
  for (const map of tables.Map) {
    const type = num(map.InstanceType)
    if (type !== dungeonMap && type !== raidMap) continue
    const name = text(map.MapName_lang)
    const key = placeKey(name)
    const listed = finder.filter(entry => sameplace(key, entry.key))
    // Maps the finder does not list are test maps, retired versions, or content Forever has not opened
    if (!listed.length || seen.has(key)) continue
    const rows = tables.DungeonEncounter.filter(row => num(row.MapID) === num(map.ID) && text(row.Name_lang))
    // Normal difficulty first, since a few maps also carry rows for later difficulties of the same bosses
    const normal = rows.filter(row => num(row.DifficultyID) === 0)
    const bosses: ForeverInstance['bosses'] = []
    for (const row of [...(normal.length ? normal : rows)].sort((a, b) => num(a.OrderIndex) - num(b.OrderIndex) || num(a.ID) - num(b.ID))) {
      if (!bosses.some(boss => boss.name === text(row.Name_lang))) bosses.push({ encounterId: num(row.ID), name: text(row.Name_lang) })
    }
    if (!bosses.length) continue
    seen.add(key)
    const levels = listed.filter(entry => entry.min > 0)
    const slug = raidSlug(name)
    const screen = screenArt(screens.get(num(map.LoadingScreenID)))
    if (screen.wide || screen.classic) art[slug] = screen
    instances.push({
      mapId: num(map.ID),
      slug,
      name,
      kind: type === raidMap ? 'raid' : 'dungeon',
      level: levels.length ? { min: Math.min(...levels.map(entry => entry.min)), max: Math.max(...levels.map(entry => entry.max)) } : null,
      players: type === raidMap && num(map.MaxPlayers) > 0 ? num(map.MaxPlayers) : null,
      bosses,
      art: null,
    })
  }
  instances.sort((a, b) => (a.level?.min ?? 999) - (b.level?.min ?? 999) || a.name.localeCompare(b.name))
  return { bundle: { generatedAt: now.toISOString(), gameBuild: build, instances }, art }
}

/**
 * A classic loading screen saved 1440 px wide with its frame and logo cut away: the game stores the 4:3 picture
 * squeezed into a square, with the painting between about 24% and 80% of its height
 */
async function saveClassicArt(asset: string, png: string, log: (line: string) => void): Promise<boolean> {
  const target = resolve(root, 'public/assets', `${asset}.jpg`)
  try { await access(target); return true } catch { /* not saved yet */ }
  try {
    await mkdir(dirname(target), { recursive: true })
    await run('ffmpeg', ['-v', 'error', '-y', '-i', png, '-vf', 'scale=1440:1080,crop=1440:596:0:262', '-q:v', '3', target])
    return true
  } catch (error) {
    log(`${asset}: art not saved (${(error as Error).message.split('\n')[0]})`)
    return false
  }
}

async function main() {
  // Loaded here so the tests can import the assembly without the game data engine's native modules
  const { GameDataEngine } = await import('../src/main/gamedata/engine')
  const { saveArt } = await import('./raid-history')
  const log = (line: string) => console.log(line)
  const at = process.argv.indexOf('--cache')
  const cache = at > 0 && process.argv[at + 1] ? resolve(process.argv[at + 1]!) : resolve(root, '.local/gamedata/forever')
  const engine = new GameDataEngine(cache, { status: () => {} })
  try {
    const install = await engine.configure(null, 'forever')
    if (!install) throw new Error('No WoW: Forever install found')
    const tables = await engine.gameTables(['Map', 'DungeonEncounter', 'LFGDungeons', 'ContentTuning', 'LoadingScreens']) as unknown as ForeverTables
    const { bundle, art } = buildForeverInstances(tables, install.build.version)
    // Forever shares its data folder with Retail, which has these maps' widescreen art and the classic screens the launcher has not streamed for Forever
    const retail = new GameDataEngine(resolve(cache, 'retail'), { status: () => {} })
    const retailInstall = await retail.configure(null, 'retail').catch(() => null)
    const retailTables = retailInstall ? await retail.gameTables(['Map', 'LoadingScreens']).catch(() => null) : null
    const retailArt = (mapId: number) => {
      const map = retailTables?.Map.find(row => num(row.ID) === mapId)
      return screenArt(retailTables?.LoadingScreens.find(row => num(row.ID) === num(map?.LoadingScreenID)))
    }
    const first = async (reads: Array<() => Promise<string>>) => {
      for (const read of reads) { try { return await read() } catch { /* try the next copy */ } }
      return null
    }
    for (const instance of bundle.instances) {
      const own = art[instance.slug] ?? { wide: 0, classic: 0 }
      const fallback = retailArt(instance.mapId)
      const wide = [own.wide, fallback.wide].filter(Boolean)
      const widePng = await first(wide.flatMap(file => [() => engine.icon(file), () => retail.icon(file)]))
      if (widePng && await saveArt(`forever/${instance.slug}`, widePng, log)) { instance.art = `forever/${instance.slug}.jpg`; continue }
      const classic = [own.classic, fallback.classic].filter(Boolean)
      const classicPng = await first(classic.flatMap(file => [() => engine.icon(file), () => retail.icon(file)]))
      if (classicPng && await saveClassicArt(`forever/${instance.slug}`, classicPng, log)) { instance.art = `forever/${instance.slug}.jpg`; continue }
      log(`${instance.slug}: art not in the local game files`)
    }
    await retail.close()
    await mkdir(resolve(root, 'data/forever'), { recursive: true })
    await writeFile(resolve(root, 'data/forever/instances.json'), `${JSON.stringify(bundle, null, 1)}\n`)
    for (const instance of bundle.instances) log(`${instance.name} (${instance.kind}${instance.level ? `, ${instance.level.min}-${instance.level.max}` : ''}): ${instance.bosses.length} bosses${instance.art ? '' : ', no art'}`)
    log(`Saved ${bundle.instances.length} instances from ${bundle.gameBuild}`)
  } finally { await engine.close() }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await main()
