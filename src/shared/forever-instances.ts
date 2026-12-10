/** A WoW: Forever dungeon or raid, read from the Forever client's Map, DungeonEncounter, and LFGDungeons tables */
export type ForeverInstance = {
  mapId: number
  slug: string
  name: string
  kind: 'dungeon' | 'raid'
  /** The level the dungeon finder lists it at; a range when its wings are listed at different levels */
  level: { min: number; max: number } | null
  /** The raid size the game sets; dungeons leave it out, since the client's old value does not match the group size */
  players: number | null
  bosses: Array<{ encounterId: number; name: string }>
  /** Loading-screen art bundled under public/assets */
  art: string | null
}

/** data/forever/instances.json, bundled by scripts/forever-instances.ts */
export type ForeverInstances = { generatedAt: string; gameBuild: string; instances: ForeverInstance[] }

export const foreverLevel = (level: ForeverInstance['level']) => !level ? null : level.min === level.max ? `Level ${level.min}` : `Levels ${level.min}–${level.max}`
