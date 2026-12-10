/**
 * Bundles WoW: Forever's dungeons and raids. The hand-written guides in data/forever/guides list what is open in the
 * game, with each boss's abilities and per-role strategy summarized from the guide named in the file. The installed
 * Forever client adds each instance's loading-screen art and encounter ids, and the icon of the game spell each ability
 * is named after. Retail's Encounter Journal, in the same data folder, adds boss portraits and loot for the classic bosses
 * it still lists, kept only for items in Forever's item table. Forever's client has no names for most classic items until
 * the game first downloads its hotfixes, so their names and quality come from Retail's item index
 *
 * npm run forever-instances [-- --cache <folder>]
 */
import { execFile } from 'node:child_process'
import { access, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { dungeonKey, type LootItem } from '../src/shared/dungeons'
import type { ForeverBoss, ForeverGuide, ForeverInstance, ForeverInstances } from '../src/shared/forever-instances'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const run = promisify(execFile)

type Row = Record<string, unknown>
export type ForeverTables = { Map: Row[]; DungeonEncounter: Row[]; LoadingScreens: Row[]; SpellName: Row[]; SpellMisc: Row[] }
/** What Retail's Encounter Journal knows about a classic boss: its portrait, and the Forever items it drops */
export type JournalExtras = (instance: string, boss: string) => { portrait: number | null; loot: LootItem[] }

const num = (value: unknown) => Number(Array.isArray(value) ? value[0] : value) || 0
const text = (value: unknown) => String(value ?? '').trim()
/** "The Hall of Thanes" and "Hall of Thanes" are one place */
export const placeKey = (name: string) => dungeonKey(name.replace(/^the\s+/i, ''))
/** A guide boss and a game encounter are one when either name holds the other, as with "Sneed and Sneed's Shredder" */
const sameName = (a: string, b: string) => { const x = placeKey(a), y = placeKey(b); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)) }
/** Encounter ids for bosses newer than the installed game files, kept clear of the game's own ids */
const unlistedId = (instance: number, boss: number) => 900000 + instance * 100 + boss
/** Retail journal names for places whose Forever map is named otherwise */
const journalAliases: Record<string, string[]> = { 'Sunken Temple': ["The Temple of Atal'hakkar"] }

/** A loading screen's widescreen picture, and the classic 4:3 one framed in a border with the game's logo */
export type ScreenArt = { wide: number; classic: number }
export const screenArt = (screen: Row | undefined): ScreenArt => ({ wide: num(screen?.MainImageFileDataID) || num(screen?.WideScreen169FileDataID) || num(screen?.WideScreenFileDataID), classic: num(screen?.NarrowScreenFileDataID) })

/** The icon of the game spell each name belongs to: the lowest spell id with an icon, since later copies reuse the name */
function spellIcons(tables: ForeverTables) {
  const icons = new Map(tables.SpellMisc.map(row => [num(row.SpellID), num(row.SpellIconFileDataID)]))
  const byName = new Map<string, number>()
  for (const row of [...tables.SpellName].sort((a, b) => num(a.ID) - num(b.ID))) {
    const key = text(row.Name_lang).toLocaleLowerCase()
    const icon = icons.get(num(row.ID)) ?? 0
    if (key && icon && !byName.has(key)) byName.set(key, icon)
  }
  return (name: string) => byName.get(name.trim().toLocaleLowerCase()) ?? null
}

export function buildForeverInstances(guides: Record<string, ForeverGuide>, tables: ForeverTables, build: string, journal: JournalExtras = () => ({ portrait: null, loot: [] }), now = new Date()): { bundle: ForeverInstances; art: Record<string, ScreenArt> } {
  const screens = new Map(tables.LoadingScreens.map(row => [num(row.ID), row]))
  const iconOf = spellIcons(tables)
  const art: Record<string, ScreenArt> = {}
  const instances: ForeverInstance[] = []
  for (const [index, [slug, guide]] of Object.entries(guides).sort(([a], [b]) => a.localeCompare(b)).entries()) {
    const wanted = placeKey(guide.map ?? guide.instance)
    const kind = guide.kind === 'raid' ? 2 : 1
    const map = tables.Map.find(row => num(row.InstanceType) === kind && placeKey(text(row.MapName_lang)) === wanted)
    // Normal difficulty first, since later versions of a dungeon repeat its bosses under other difficulties
    const rows = map ? tables.DungeonEncounter.filter(row => num(row.MapID) === num(map.ID) && text(row.Name_lang)).sort((a, b) => Number(num(a.DifficultyID) !== 0) - Number(num(b.DifficultyID) !== 0) || num(a.OrderIndex) - num(b.OrderIndex)) : []
    const used = new Set<number>()
    const bosses: ForeverBoss[] = guide.bosses.map((entry, at) => {
      const row = rows.find(candidate => !used.has(num(candidate.ID)) && sameName(text(candidate.Name_lang), entry.name))
      if (row) used.add(num(row.ID))
      const extras = journal(guide.map ?? guide.instance, entry.name)
      const notes = Object.fromEntries((['positioning', 'everyone', 'tank', 'healer', 'damage', 'mythic'] as const).filter(key => entry[key]?.length).map(key => [key, entry[key]]))
      return {
        encounterId: row ? num(row.ID) : unlistedId(index + 1, at),
        name: entry.name,
        ...(entry.rare ? { rare: true } : {}),
        ...(entry.source && entry.source.url !== guide.source.url ? { source: entry.source } : {}),
        overview: entry.overview,
        abilities: entry.abilities.map(ability => ({ name: ability.name, text: ability.text, icon: iconOf(ability.name) })),
        portrait: extras.portrait,
        loot: extras.loot,
        ...notes,
      }
    })
    const screen = map ? screenArt(screens.get(num(map.LoadingScreenID))) : { wide: 0, classic: 0 }
    if (!screen.wide && !screen.classic && guide.loadingScreen) screen.wide = guide.loadingScreen
    if (screen.wide || screen.classic) art[slug] = screen
    instances.push({
      mapId: map ? num(map.ID) : null,
      slug,
      name: guide.instance,
      kind: guide.kind,
      level: guide.level,
      players: guide.players ?? (guide.kind === 'raid' && map && num(map.MaxPlayers) > 0 ? num(map.MaxPlayers) : null),
      summary: guide.summary,
      source: guide.source,
      sources: guide.sources ?? [],
      bosses,
      trash: guide.trash ?? [],
      art: null,
    })
  }
  instances.sort((a, b) => (a.level?.min ?? 999) - (b.level?.min ?? 999) || a.name.localeCompare(b.name))
  return { bundle: { generatedAt: now.toISOString(), gameBuild: build, instances }, art }
}

/** Every icon the bundle shows, for the app to ship beside it */
export const bundleIcons = (bundle: ForeverInstances) => [...new Set(bundle.instances.flatMap(instance => instance.bosses.flatMap(boss => [boss.portrait, ...boss.abilities.map(ability => ability.icon), ...boss.loot.map(item => item.icon)])).filter((id): id is number => !!id))].sort((a, b) => a - b)

/**
 * A classic loading screen saved 2048 px wide with its frame and logo cut away: the game stores the 4:3 picture
 * squeezed into a square, with the painting between about 24% and 80% of its height
 */
async function saveClassicArt(asset: string, png: string, log: (line: string) => void): Promise<boolean> {
  const target = resolve(root, 'public/assets', `${asset}.jpg`)
  try { await access(target); return true } catch { /* not saved yet */ }
  try {
    await mkdir(dirname(target), { recursive: true })
    await run('ffmpeg', ['-v', 'error', '-y', '-i', png, '-vf', 'scale=2048:1536:flags=lanczos,crop=2048:848:0:372', '-q:v', '3', target])
    return true
  } catch (error) {
    log(`${asset}: art not saved (${(error as Error).message.split('\n')[0]})`)
    return false
  }
}

async function readGuides(): Promise<Record<string, ForeverGuide>> {
  const folder = resolve(root, 'data/forever/guides')
  const out: Record<string, ForeverGuide> = {}
  for (const file of (await readdir(folder)).filter(name => name.endsWith('.json')).sort()) out[file.replace(/\.json$/, '')] = JSON.parse(await readFile(resolve(folder, file), 'utf8')) as ForeverGuide
  return out
}

/**
 * Known keys for encrypted game files from the community list (github.com/wowdev/TACTKeys), by the key name in an
 * encrypted block's byte order; the list names keys big-endian. Kept in the cache once fetched
 */
async function tactKeys(cache: string, log: (line: string) => void): Promise<Map<string, Buffer>> {
  const file = resolve(cache, 'tactkeys.txt')
  let list = await readFile(file, 'utf8').catch(() => '')
  if (!list) {
    try {
      const response = await fetch('https://raw.githubusercontent.com/wowdev/TACTKeys/master/WoW.txt')
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      list = await response.text()
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, list)
    } catch (error) { log(`No keys for encrypted art (${(error as Error).message})`) }
  }
  const keys = new Map<string, Buffer>()
  for (const line of list.split(/\r?\n/)) {
    const [name, key] = line.trim().split(/\s+/)
    if (name && key && /^[0-9a-f]{16}$/i.test(name) && /^[0-9a-f]{32}$/i.test(key)) keys.set(Buffer.from(name, 'hex').reverse().toString('hex'), Buffer.from(key, 'hex'))
  }
  return keys
}

async function main() {
  // Loaded here so the tests can import the assembly without the game data engine's native modules
  const { GameDataEngine } = await import('../src/main/gamedata/engine')
  const { saveArt } = await import('./raid-history')
  const { saveIcons } = await import('./encounter-data')
  const { LocalCasc } = await import('../src/main/gamedata/casc')
  const { decodeBlp, encodePng } = await import('../src/main/gamedata/blp')
  const { cdnFile, cdnOf, locateOnCdn } = await import('./cdn')
  const { atlasLoot } = await import('./atlasloot')
  const log = (line: string) => console.log(line)
  const at = process.argv.indexOf('--cache')
  const cache = at > 0 && process.argv[at + 1] ? resolve(process.argv[at + 1]!) : resolve(root, '.local/gamedata/forever')
  const engine = new GameDataEngine(cache, { status: () => {} })
  // Forever shares its data folder with Retail, whose journal still lists the classic bosses and whose files hold the classic loading screens the launcher has not streamed for Forever
  const retail = new GameDataEngine(resolve(cache, 'retail'), { status: () => {} })
  try {
    const install = await engine.configure(null, 'forever')
    if (!install) throw new Error('No WoW: Forever install found')
    await engine.ensureIndex()
    const guides = await readGuides()
    const tables = await engine.gameTables(['Map', 'DungeonEncounter', 'LoadingScreens', 'SpellName', 'SpellMisc']) as unknown as ForeverTables
    const retailInstall = await retail.configure(null, 'retail').catch(() => null)
    if (retailInstall) await retail.ensureIndex()
    const retailTables = retailInstall ? await retail.gameTables(['Map', 'LoadingScreens', 'JournalInstance', 'JournalEncounter', 'JournalEncounterItem']).catch(() => null) : null
    const foreverItems = new Set((await engine.gameTables(['Item'])).Item!.map(row => num(row.ID)))
    // Every Retail journal instance for each guide's place, such as the three wings of Dire Maul, read once
    type Journal = NonNullable<Awaited<ReturnType<typeof retail.dungeonJournal>>>
    const journals = new Map<string, Journal['bosses']>()
    for (const guide of Object.values(guides)) {
      const place = guide.map ?? guide.instance
      if (journals.has(place) || !retailInstall) continue
      const wanted = [place, guide.instance, ...(journalAliases[place] ?? [])].map(placeKey)
      // By id, since two journal instances can share a name, as the classic and the later Blackrock Depths do
      const found = (retailTables?.JournalInstance ?? []).filter(row => { const key = placeKey(text(row.Name_lang)); return !!key && wanted.some(want => key.includes(want)) })
      const bosses: Journal['bosses'] = []
      for (const row of found) {
        const ids = (retailTables?.JournalEncounter ?? []).filter(boss => num(boss.JournalInstanceID) === num(row.ID)).map(boss => num(boss.ID))
        if (ids.length) bosses.push(...(await retail.dungeonJournal(text(row.Name_lang), ids, 'normal').catch(() => null))?.bosses ?? [])
      }
      journals.set(place, bosses)
    }
    // Classic drop tables for the bosses Retail's journal no longer lists, matched by place and then by boss name
    const classic = await atlasLoot(cache, log)
    const classicDrops = (place: string, boss: string) => {
      const wanted = [place, ...(journalAliases[place] ?? [])].map(placeKey)
      const instances = classic.filter(entry => { const key = placeKey(entry.key.replace(/^The(?=[A-Z])/, '')); return wanted.some(want => key.includes(want) || want.includes(key)) })
      // Every match, since one guide entry can cover a pair, such as "Weaver & Dreamscythe"
      return instances.flatMap(entry => entry.bosses).filter(entry => sameName(entry.name, boss)).flatMap(entry => entry.items)
    }
    const dropped = new Map<number, number[]>()
    for (const row of retailTables?.JournalEncounterItem ?? []) dropped.set(num(row.JournalEncounterID), [...(dropped.get(num(row.JournalEncounterID)) ?? []), num(row.ItemID)])
    const journal: JournalExtras = (instance, boss) => {
      const found = journals.get(instance)?.find(entry => sameName(entry.name, boss))
      // Items in Forever's item table, classic drops first; the rest belong to later versions of the dungeon
      const ids = [...new Set([...classicDrops(instance, boss), ...(found ? dropped.get(found.encounterId) ?? [] : [])])].filter(id => foreverItems.has(id))
      const items = new Map([...retail.items(ids), ...engine.items(ids)].map(item => [item.id, item]))
      const loot = ids.map(id => items.get(id)).filter(item => !!item).map(item => ({
        id: item.id, name: item.name, quality: item.quality, slot: item.slot, inventoryType: item.inventoryType, armor: item.armor, icon: item.icon,
        requiredLevel: item.requiredLevel, classId: item.classId, subclassId: item.subclassId, allowableClassMask: item.allowableClassMask, specIds: item.specIds, primaryStats: item.primaryStats,
      }))
      return { portrait: found?.portrait ?? null, loot }
    }
    const { bundle, art } = buildForeverInstances(guides, tables, install.build.version, journal)

    const retailArt = (mapId: number | null) => {
      const map = retailTables?.Map.find(row => num(row.ID) === mapId)
      return screenArt(retailTables?.LoadingScreens.find(row => num(row.ID) === num(map?.LoadingScreenID)))
    }
    const first = async (reads: Array<() => Promise<string>>) => {
      for (const read of reads) { try { return await read() } catch { /* try the next copy */ } }
      return null
    }
    // Forever's own copies of its loading screens are 2048 px, four times Retail's, and the launcher streams them only
    // when the game first needs them, so read the ones not on disk from Blizzard's CDN
    const own = await LocalCasc.open(install)
    own.keys = await tactKeys(cache, log)
    const cdn = await cdnOf(install.root, install.build.product)
    const wantedArt = Object.values(art).flatMap(screen => [screen.wide, screen.classic]).filter(file => file && !own.stored(file))
    const keys = wantedArt.map(file => own.encodingKeyOf(file)).filter((key): key is string => !!key)
    const located = cdn && keys.length ? await locateOnCdn(join(install.root, 'Data'), keys) : new Map()
    // Content Blizzard ships ahead of its release is encrypted, and reads only with its key
    const decrypted = async (file: number) => {
      const png = resolve(cache, 'decrypted', `${file}.png`)
      await mkdir(dirname(png), { recursive: true })
      await writeFile(png, encodePng(decodeBlp(await own.file(file, true, true))))
      return png
    }
    const fromCdn = async (file: number) => {
      const png = resolve(cache, 'cdn', `${file}.png`)
      try { await access(png); return png } catch { /* not fetched yet */ }
      const key = wantedArt.includes(file) ? keys[wantedArt.indexOf(file)] : undefined
      if (!cdn || !key) throw new Error(`Game file ${file} is not on the CDN`)
      await mkdir(dirname(png), { recursive: true })
      await writeFile(png, encodePng(decodeBlp(await cdnFile(cdn.hosts, cdn.path, key, located.get(key)))))
      return png
    }
    const picture = (file: number) => wantedArt.includes(file) ? [() => fromCdn(file), () => engine.icon(file), () => retail.icon(file)] : [() => engine.icon(file), () => decrypted(file), () => retail.icon(file)]
    // Instances on one map, such as Scarlet Monastery's wings, share its picture
    const saved = new Map<number | string, string>()
    for (const instance of bundle.instances) {
      const place = instance.mapId ?? instance.slug
      const shared = saved.get(place)
      if (shared) { instance.art = shared; continue }
      const screen = art[instance.slug] ?? { wide: 0, classic: 0 }
      const fallback = instance.mapId === null ? { wide: 0, classic: 0 } : retailArt(instance.mapId)
      const wide = [screen.wide, fallback.wide].filter(Boolean)
      const widePng = await first(wide.flatMap(picture))
      const asset = `forever/${instance.slug}`
      if (widePng && await saveArt(asset, widePng, log, 2048)) instance.art = `${asset}.jpg`
      else {
        const classic = [screen.classic, fallback.classic].filter(Boolean)
        const classicPng = await first(classic.flatMap(picture))
        if (classicPng && await saveClassicArt(asset, classicPng, log)) instance.art = `${asset}.jpg`
        else log(`${instance.slug}: art not in the local game files`)
      }
      if (instance.art) saved.set(place, instance.art)
    }
    await own.close()
    const icons = await saveIcons(async id => { try { return await engine.icon(id) } catch { return retail.icon(id) } }, bundleIcons(bundle))
    await mkdir(resolve(root, 'data/forever'), { recursive: true })
    await writeFile(resolve(root, 'data/forever/instances.json'), `${JSON.stringify(bundle, null, 1)}\n`)
    for (const instance of bundle.instances) {
      const matched = instance.bosses.filter(boss => boss.encounterId < 900000).length
      log(`${instance.name} (${instance.kind}): ${instance.bosses.length} bosses, ${matched} in the game files, ${instance.bosses.filter(boss => boss.portrait).length} portraits, ${instance.bosses.reduce((sum, boss) => sum + boss.loot.length, 0)} loot${instance.art ? '' : ', no art'}`)
    }
    log(`Saved ${bundle.instances.length} instances from ${bundle.gameBuild}, ${icons} new icons`)
  } finally { await retail.close(); await engine.close() }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await main()
