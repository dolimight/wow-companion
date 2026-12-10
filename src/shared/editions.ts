import type { Edition } from './domain'

export type { Edition } from './domain'
export const editions: readonly Edition[] = ['retail', 'forever']

/** Short names for the switcher, and the full game names for titles and copy */
export const editionLabels: Record<Edition, string> = { retail: 'Retail', forever: 'Forever' }
export const editionNames: Record<Edition, string> = { retail: 'World of Warcraft', forever: 'WoW: Forever' }

export type WorkspaceLink = 'characters' | 'tonight' | 'week' | 'models'
/**
 * Tonight and This week plan around Mythic+, the Great Vault, and raid lockouts, which Forever does not have.
 * Characters and the Model viewer read game files, which both editions ship
 */
const workspace: Record<Edition, readonly WorkspaceLink[]> = {
  retail: ['characters', 'tonight', 'week', 'models'],
  forever: ['characters', 'models'],
}
export function workspaceLinks(edition: Edition) { return workspace[edition] }
export function allowsWorkspace(edition: Edition, link: WorkspaceLink) { return workspace[edition].includes(link) }

/** Characters saved before editions existed are Retail */
export function editionOf(character: { edition?: Edition | null } | null | undefined): Edition {
  return character?.edition === 'forever' ? 'forever' : 'retail'
}

/** Only characters from the edition being shown appear in the roster, pickers, and counts */
export function inEdition<T extends { edition?: Edition | null }>(characters: readonly T[], edition: Edition): T[] {
  return characters.filter(character => editionOf(character) === edition)
}
