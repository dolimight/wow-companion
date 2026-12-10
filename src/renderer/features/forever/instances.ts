import type { JournalBoss, JournalFlag, StrategyNotes } from '../../../shared/dungeons'
import type { ForeverBoss, ForeverInstance, ForeverInstances } from '../../../shared/forever-instances'

/** WoW: Forever's dungeons and raids, bundled from the guides and the Forever client by scripts/forever-instances.ts */
const bundles = import.meta.glob<ForeverInstances>('../../../../data/forever/instances.json', { eager: true, import: 'default' })
export const foreverBundle: ForeverInstances | null = Object.values(bundles)[0] ?? null
export const foreverInstances = (kind: ForeverInstance['kind']) => (foreverBundle?.instances ?? []).filter(instance => instance.kind === kind)
export const foreverInstance = (kind: ForeverInstance['kind'], slug: string | undefined) => foreverInstances(kind).find(instance => instance.slug === slug) ?? null

/**
 * What a guide's ability text says the group must do about it, read as the journal's flags so the shared boss cards
 * mark the ones that need your role: interrupts for tanks and damage, dispels for healers
 */
export function abilityFlags(name: string, text: string): JournalFlag[] {
  // "Can't be dispelled" and "non-interruptible" say the group can't act, so they set no flag
  const said = `${name} ${text}`.replace(/\b(?:non-?|un)(?:dispel|interrupt)\w*|\b(?:cannot|can't|can ?not|not|never)\s+(?:be\s+)?(?:dispel|interrupt)\w*/gi, '')
  const flags: JournalFlag[] = []
  if (/\binterrupt/i.test(said)) flags.push('interruptible')
  if (/\bpoison/i.test(said)) flags.push('poison')
  if (/\bdisease/i.test(said)) flags.push('disease')
  if (/\b(de)?curse/i.test(said)) flags.push('curse')
  if (/\bdispel/i.test(said) && !flags.some(flag => flag === 'poison' || flag === 'disease' || flag === 'curse')) flags.push('magic')
  if (/\benrage/i.test(said)) flags.push('enrage')
  if (/\bbleed/i.test(said)) flags.push('bleed')
  if (/\b(kills?|instant death|wipe)\b/i.test(said)) flags.push('deadly')
  return flags
}

/** What a boss card says for a boss no guide has written up yet, as with most of a raid in its first weeks */
export const unwritten = "No guide has published this boss's strategy yet"

/** A Forever boss in the Encounter Journal's shape, for the boss cards and play mode Retail's pages use */
export function journalBoss(boss: ForeverBoss): JournalBoss {
  const written = !!boss.overview || boss.abilities.length > 0 || Object.values(bossNotes(boss)).some(lines => lines?.length)
  const overview = boss.overview || (written ? '' : unwritten)
  return {
    encounterId: boss.encounterId,
    name: boss.name,
    description: overview,
    portrait: boss.portrait,
    tips: [],
    overview,
    abilities: boss.abilities.map((ability, at) => ({ id: boss.encounterId * 100 + at, name: ability.name, text: ability.text, icon: ability.icon, flags: abilityFlags(ability.name, ability.text), children: [] })),
    loot: boss.loot,
  }
}

/** The guide's strategy for a boss, as the notes the shared strategy view reads */
export const bossNotes = (boss: ForeverBoss): StrategyNotes => ({ positioning: boss.positioning, everyone: boss.everyone, tank: boss.tank, healer: boss.healer, damage: boss.damage, mythic: boss.mythic })
