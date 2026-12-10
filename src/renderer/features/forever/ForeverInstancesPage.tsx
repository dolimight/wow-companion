import { useNavigate, useSearch } from '@tanstack/react-router'
import { ArrowLeft, Castle, Crown, Skull, Users } from 'lucide-react'
import type { Character } from '../../../shared/domain'
import { foreverLevel, type ForeverInstance } from '../../../shared/forever-instances'
import { Card } from '../../components/ui/card'
import { Badge, Button, EmptyState } from '../../components/ui/primitives'
import { foreverBundle, foreverInstance, foreverInstances } from './instances'
import '../dungeons/dungeons.css'
import './forever.css'

const copy = {
  dungeon: { title: 'Dungeons', all: 'All dungeons', icon: Castle, search: 'dungeon' },
  raid: { title: 'Raids', all: 'All raids', icon: Crown, search: 'raid' },
} as const

const artUrl = (instance: ForeverInstance) => instance.art ? `${import.meta.env.BASE_URL}assets/${instance.art}` : null
/** Whether the character is within a few levels of the instance, the range the dungeon finder suggests it for */
const fits = (character: Character, instance: ForeverInstance) => !!instance.level && character.level != null && character.level >= instance.level.min - 3 && character.level <= instance.level.max + 5

/**
 * WoW: Forever's dungeons or raids from its game files: level, bosses in order, and loading-screen art. Forever has no
 * Encounter Journal, so there are no abilities, loot, or play mode
 */
export function ForeverInstancesPage({ character, kind }: { character: Character; kind: ForeverInstance['kind'] }) {
  const search = useSearch({ strict: false }) as Record<string, string | undefined>
  const navigate = useNavigate()
  const key = copy[kind].search
  const open = (slug: string | null) => void navigate({ to: '.', search: ((previous: Record<string, unknown>) => ({ ...previous, [key]: slug ?? undefined })) as never })
  const list = foreverInstances(kind)
  const selected = foreverInstance(kind, search[key])
  const Icon = copy[kind].icon

  if (!list.length) return <EmptyState icon={Icon} title={`No ${copy[kind].title.toLowerCase()} bundled`} description="Run npm run forever-instances with WoW: Forever installed" />
  if (selected) return <InstanceDetail character={character} instance={selected} back={copy[kind].all} onBack={() => open(null)} />
  return (
    <div className="dungeons">
      <p className="dungeons-intro">{list.length} {copy[kind].title.toLowerCase()} in WoW: Forever · bosses and levels from the game files{foreverBundle ? ` (${foreverBundle.gameBuild})` : ''}</p>
      <div className="dungeon-grid">
        {list.map(instance => (
          <Card as="article" size="sm" className="dungeon-card" key={instance.slug}>
            <button type="button" className="dungeon-card-hit" onClick={() => open(instance.slug)} aria-label={`Open ${instance.name}`}>
              <div className="dungeon-card-art">{artUrl(instance) && <img className="dungeon-art dungeon-art-cover" src={artUrl(instance)!} alt="" draggable={false} />}<span>{instance.name}</span></div>
              <span className="dungeon-card-body">
                <span className="dungeon-best"><b>{foreverLevel(instance.level) ?? 'Level not listed'}</b><small>{fits(character, instance) ? 'your level' : 'dungeon finder level'}</small></span>
                <span className="dungeon-chips">
                  <Badge><Skull size={12} aria-hidden="true" />{instance.bosses.length} {instance.bosses.length === 1 ? 'boss' : 'bosses'}</Badge>
                  {instance.players && <Badge><Users size={12} aria-hidden="true" />{instance.players} players</Badge>}
                  {fits(character, instance) && <Badge tone="green">Your level</Badge>}
                </span>
              </span>
            </button>
          </Card>
        ))}
      </div>
    </div>
  )
}

function InstanceDetail({ character, instance, back, onBack }: { character: Character; instance: ForeverInstance; back: string; onBack: () => void }) {
  const art = artUrl(instance)
  const level = foreverLevel(instance.level)
  return (
    <div className="dungeons">
      <Button variant="quiet" className="back-link" onClick={onBack}><ArrowLeft size={14} />{back}</Button>
      <div className="dungeon-hero" data-art={art ? 'wide' : 'thumb'}>
        {art && <img className="dungeon-hero-cover" src={art} alt="" draggable={false} />}
        <div className="dungeon-hero-inner">
          <div className="dungeon-hero-text">
            <h2>{instance.name}</h2>
            <p>{[instance.kind === 'raid' ? 'Raid' : 'Dungeon', level, instance.players ? `${instance.players} players` : null].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
      </div>

      <div className="dungeon-stats">
        <Card className="dungeon-stat"><small>Bosses</small><b>{instance.bosses.length}</b></Card>
        <Card className="dungeon-stat"><small>Level</small><b>{instance.level ? (instance.level.min === instance.level.max ? instance.level.min : `${instance.level.min}–${instance.level.max}`) : '—'}</b></Card>
        <Card className="dungeon-stat"><small>Your level</small><b>{character.level ?? '—'}</b></Card>
      </div>

      <Card as="section" aria-labelledby="forever-bosses-title">
        <div className="surface-heading"><h2 id="forever-bosses-title"><Skull size={16} aria-hidden="true" />Bosses</h2><p>In the order the game lists them</p></div>
        <ol className="forever-bosses">
          {instance.bosses.map((boss, index) => (
            <li key={boss.encounterId}>
              <Card size="sm" className="forever-boss">
                <span className="forever-boss-icon" aria-hidden="true"><Skull size={16} /></span>
                <b>{boss.name}</b>
                <Badge>Boss {index + 1}</Badge>
              </Card>
            </li>
          ))}
        </ol>
        <p className="muted small dungeon-note">Abilities and loot aren't in WoW: Forever's game files, since Forever has no Encounter Journal</p>
      </Card>
    </div>
  )
}
