/**
 * Classic boss drop tables from AtlasLootClassic (github.com/Hoizame/AtlasLootClassic, GPL-2.0), the loot addon for
 * Classic Era. WoW: Forever rebuilds the classic dungeons and its client ships no loot tables, so this stands in for the
 * Encounter Journal Retail has. Only boss names and item ids are read from it
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

/** A pinned commit, so a bundle rebuilds from the same tables */
export const atlasLootCommit = '8e99341e4e779328460bf7684c0d5b22ce50ddf1'
const url = `https://raw.githubusercontent.com/Hoizame/AtlasLootClassic/${atlasLootCommit}/AtlasLootClassic_DungeonsAndRaids/data.lua`

export type AtlasLootBoss = { name: string; npcId: number | null; items: number[] }
export type AtlasLootInstance = { key: string; bosses: AtlasLootBoss[] }

/**
 * Each instance's bosses with the items they drop, in the addon's order. Item rows are `{ slot, itemId }`; slot 0 marks
 * an item the addon hides, and entries without an npcID, such as trash and set lists, aren't bosses
 */
export function parseAtlasLoot(lua: string): AtlasLootInstance[] {
  const out: AtlasLootInstance[] = []
  const blocks = lua.split(/^data\["/m).slice(1)
  for (const block of blocks) {
    const key = block.slice(0, block.indexOf('"'))
    const bosses: AtlasLootBoss[] = []
    // A boss entry opens two tabs in with a comment naming it and runs to the next entry at that depth
    for (const entry of block.split(/^\t\t\{\s*--/m).slice(1)) {
      const name = entry.match(/^\t\t\tname\s*=\s*(?:AL|ALIL)\["([^"]+)"\]/m)?.[1]
      const npc = entry.match(/^\t\t\tnpcID\s*=\s*\{?\s*(\d+)/m)?.[1]
      if (!name || !npc) continue
      const items = [...entry.matchAll(/^\s*\{\s*(\d+)\s*,\s*(\d+)\s*[,}]/gm)].filter(match => Number(match[1]) > 0).map(match => Number(match[2]))
      bosses.push({ name: name.trim(), npcId: Number(npc), items: [...new Set(items)] })
    }
    if (bosses.length) out.push({ key, bosses })
  }
  return out
}

/** The addon's dungeon and raid tables, fetched once into the cache */
export async function atlasLoot(cache: string, log: (line: string) => void): Promise<AtlasLootInstance[]> {
  const file = resolve(cache, `atlasloot-${atlasLootCommit.slice(0, 12)}.lua`)
  let lua = await readFile(file, 'utf8').catch(() => '')
  if (!lua) {
    try {
      const response = await fetch(url)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      lua = await response.text()
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, lua)
    } catch (error) { log(`No AtlasLootClassic loot (${(error as Error).message})`); return [] }
  }
  return parseAtlasLoot(lua)
}
