import type { LootItem, StrategyNotes } from './dungeons'

/** Where a Forever guide's strategy was summarized from */
export type GuideSource = { name: string; url: string; updated: string }

/** A boss ability as a guide describes it, with the icon of the game spell of that name when there is one */
export type ForeverAbility = { name: string; text: string; icon: number | null }

/** One boss: the guide's overview, abilities, and per-role strategy, with its game portrait and loot when known */
export type ForeverBoss = StrategyNotes & {
  encounterId: number
  name: string
  /** A rare spawn, which is not there on every run */
  rare?: boolean
  /** The guide this boss's strategy came from, when not the instance's own */
  source?: GuideSource
  overview: string
  abilities: ForeverAbility[]
  portrait: number | null
  loot: LootItem[]
}

/** A WoW: Forever dungeon or raid that is open in the game, with its guide and what the game files add */
export type ForeverInstance = {
  /** The game map, or null for content newer than the installed game files */
  mapId: number | null
  slug: string
  name: string
  kind: 'dungeon' | 'raid'
  level: { min: number; max: number } | null
  players: number | null
  summary: string
  source: GuideSource | null
  /** Every page the guide was summarized from, when it drew on more than one */
  sources: string[]
  bosses: ForeverBoss[]
  /** Trash that needs the group's attention */
  trash: Array<{ name: string; note: string }>
  /** Loading-screen art bundled under public/assets */
  art: string | null
}

/** data/forever/instances.json, bundled by scripts/forever-instances.ts */
export type ForeverInstances = { generatedAt: string; gameBuild: string; instances: ForeverInstance[] }

/**
 * data/forever/guides/<slug>.json, written by hand from a current WoW: Forever guide named in the file: the dungeons and
 * raids open in the game, so content newer than the installed game files is listed too
 */
export type ForeverGuide = {
  instance: string
  /** The game map's name when it differs from the guide's, such as "Deadmines" for "The Deadmines" */
  map?: string
  kind: 'dungeon' | 'raid'
  /**
   * The loading screen's file id, for content the game files ship before its map lists one, named in the community
   * listfile (github.com/wowdev/wow-listfile) as Interface/Glues/LoadingScreens/Expansion0/Main/LoadScreen_<place>
   */
  loadingScreen?: number
  source: GuideSource
  sources?: string[]
  level: { min: number; max: number } | null
  players: number | null
  summary: string
  bosses: Array<StrategyNotes & { name: string; rare?: boolean; source?: GuideSource; overview: string; abilities: Array<{ name: string; text: string }> }>
  trash?: Array<{ name: string; note: string }>
}

export const foreverLevel = (level: ForeverInstance['level']) => !level ? null : level.min === level.max ? `Level ${level.min}` : `Levels ${level.min}–${level.max}`
