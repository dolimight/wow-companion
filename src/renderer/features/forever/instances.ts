import type { ForeverInstance, ForeverInstances } from '../../../shared/forever-instances'

/** WoW: Forever's dungeons and raids, bundled from the Forever client by scripts/forever-instances.ts */
const bundles = import.meta.glob<ForeverInstances>('../../../../data/forever/instances.json', { eager: true, import: 'default' })
export const foreverBundle: ForeverInstances | null = Object.values(bundles)[0] ?? null
export const foreverInstances = (kind: ForeverInstance['kind']) => (foreverBundle?.instances ?? []).filter(instance => instance.kind === kind)
export const foreverInstance = (kind: ForeverInstance['kind'], slug: string | undefined) => foreverInstances(kind).find(instance => instance.slug === slug) ?? null
