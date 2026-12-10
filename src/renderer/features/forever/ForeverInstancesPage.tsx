import { useMemo, useState } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { ArrowLeft, BookOpen, Castle, Crown, Play, Skull, Sparkles, Users } from 'lucide-react'
import type { Character } from '../../../shared/domain'
import { whyItMatters, type JournalRole } from '../../../shared/dungeons'
import { foreverLevel, type ForeverBoss, type ForeverInstance } from '../../../shared/forever-instances'
import { Card } from '../../components/ui/card'
import { Badge, Button, EmptyState } from '../../components/ui/primitives'
import { Ability, BossCard, PlayBar, PlayHero, PlaySection, RolePicker, StrategySource, StrategyView, useDungeonRole, usePlayKeys, type LootSource } from '../dungeons/encounters'
import { BossCoach } from '../ai/BossCoach'
import { abilityFlags, bossNotes, foreverBundle, foreverInstance, foreverInstances, journalBoss } from './instances'
import '../dungeons/dungeons.css'
import './forever.css'

const copy = {
  dungeon: { title: 'Dungeons', all: 'All dungeons', icon: Castle, search: 'dungeon', section: 'dungeons' },
  raid: { title: 'Raids', all: 'All raids', icon: Crown, search: 'raid', section: 'raids' },
} as const

const artUrl = (instance: ForeverInstance) => instance.art ? `${import.meta.env.BASE_URL}assets/${instance.art}` : null
/** Whether the character is within a few levels of the instance, the range the dungeon finder suggests it for */
const fits = (character: Character, instance: ForeverInstance) => !!instance.level && character.level != null && character.level >= instance.level.min - 3 && character.level <= instance.level.max + 5
const lootSource: LootSource = { voidcore: false, note: "Loot from the classic drop tables in AtlasLoot Classic and from Retail's Encounter Journal, kept to items in WoW: Forever's game files. Forever's own loot tables aren't published, so a drop can differ", none: "No loot known for this boss · neither AtlasLoot Classic nor Retail's journal lists any, and Forever's loot tables aren't published" }
/** Bosses in the count, leaving out rare spawns */
const counted = (instance: ForeverInstance) => instance.bosses.filter(boss => !boss.rare).length
const sourceNames = (list: ForeverInstance[]) => [...new Set(list.map(instance => instance.source?.name).filter(Boolean))].join(' and ')

/**
 * WoW: Forever's dungeons or raids: every one open in the game, with each boss's abilities and per-role strategy from a
 * current guide, and level, encounter order, art, ability icons, and loot from the game files. Forever has no Encounter
 * Journal, so the guides stand in for it
 */
export function ForeverInstancesPage({ character, kind }: { character: Character; kind: ForeverInstance['kind'] }) {
  const search = useSearch({ strict: false }) as Record<string, string | boolean | undefined>
  const navigate = useNavigate()
  const key = copy[kind].search
  const open = (slug: string | null, play = false) => void navigate({ to: '.', search: ((previous: Record<string, unknown>) => ({ ...previous, [key]: slug ?? undefined, play: play ? 1 : undefined })) as never })
  const list = foreverInstances(kind)
  const selected = foreverInstance(kind, typeof search[key] === 'string' ? search[key] as string : undefined)
  const Icon = copy[kind].icon

  if (!list.length) return <EmptyState icon={Icon} title={`No ${copy[kind].title.toLowerCase()} bundled`} description="Run npm run forever-instances with WoW: Forever installed" />
  if (selected) return <InstanceDetail key={selected.slug} character={character} instance={selected} playing={!!search.play} onPlay={play => open(selected.slug, play)} onBack={() => open(null)} />
  return (
    <div className="dungeons">
      <p className="dungeons-intro">{list.length} {copy[kind].title.toLowerCase()} open in WoW: Forever · strategy from {sourceNames(list)}'s guides · art, ability icons, and encounter order from the game files · loot from AtlasLoot Classic and Retail's journal{foreverBundle ? ` (${foreverBundle.gameBuild})` : ''}</p>
      <div className="dungeon-grid">
        {list.map(instance => (
          <Card as="article" size="sm" className="dungeon-card" key={instance.slug}>
            <button type="button" className="dungeon-card-hit" onClick={() => open(instance.slug)} aria-label={`Open ${instance.name}`}>
              <InstanceArt instance={instance} className="dungeon-card-art"><span>{instance.name}</span></InstanceArt>
              <span className="dungeon-card-body">
                <span className="dungeon-best"><b>{foreverLevel(instance.level) ?? 'Level not listed'}</b><small>{fits(character, instance) ? 'at your level' : 'suggested level'}</small></span>
                <span className="dungeon-chips">
                  <Badge><Skull size={12} aria-hidden="true" />{counted(instance)} {counted(instance) === 1 ? 'boss' : 'bosses'}</Badge>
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

/** The loading-screen art, or the kind's icon for content newer than the installed game files */
function InstanceArt({ instance, className, children }: { instance: ForeverInstance; className: string; children?: React.ReactNode }) {
  const src = artUrl(instance)
  const Icon = copy[instance.kind].icon
  return <div className={className}>{src ? <img className="dungeon-art dungeon-art-cover" src={src} alt="" draggable={false} /> : <span className="forever-art-empty" aria-hidden="true"><Icon size={28} /></span>}{children}</div>
}

const rareBadge = (boss: ForeverBoss) => boss.rare ? <Badge tone="amber"><Sparkles size={11} aria-hidden="true" />Rare spawn</Badge> : null

function InstanceDetail({ character, instance, playing, onPlay, onBack }: { character: Character; instance: ForeverInstance; playing: boolean; onPlay: (play: boolean) => void; onBack: () => void }) {
  const [role, setRole] = useDungeonRole(character)
  const bosses = useMemo(() => instance.bosses.map(journalBoss), [instance])
  const art = artUrl(instance)
  const level = foreverLevel(instance.level)
  const difficulty = instance.kind === 'raid' ? `${instance.players ?? ''} player raid`.trim() : 'Normal'
  if (playing) return <ForeverPlay character={character} instance={instance} role={role} onRole={setRole} onExit={() => onPlay(false)} />
  return (
    <div className="dungeons">
      <Button variant="quiet" className="back-link" onClick={onBack}><ArrowLeft size={14} />{copy[instance.kind].all}</Button>
      <div className="dungeon-hero" data-art={art ? 'wide' : 'thumb'}>
        {art && <img className="dungeon-hero-cover" src={art} alt="" draggable={false} />}
        <div className="dungeon-hero-inner">
          {!art && <InstanceArt instance={instance} className="dungeon-hero-thumb" />}
          <div className="dungeon-hero-text">
            <h2>{instance.name}</h2>
            <p>{[instance.kind === 'raid' ? 'Raid' : 'Dungeon', level, instance.players ? `${instance.players} players` : null].filter(Boolean).join(' · ')}</p>
          </div>
          <div className="dungeon-hero-actions">
            <Button variant="primary" onClick={() => onPlay(true)} disabled={!bosses.length}><Play size={14} />Play</Button>
          </div>
        </div>
      </div>
      {instance.summary && <p className="dungeons-intro">{instance.summary}</p>}

      <div className="raid-pickers"><RolePicker role={role} onChange={setRole} /></div>

      <div className="dungeon-stats">
        <Card className="dungeon-stat"><small>Bosses</small><b>{counted(instance)}{instance.bosses.some(boss => boss.rare) ? ` + ${instance.bosses.filter(boss => boss.rare).length} rare` : ''}</b></Card>
        <Card className="dungeon-stat"><small>Level</small><b>{instance.level ? (instance.level.min === instance.level.max ? instance.level.min : `${instance.level.min}–${instance.level.max}`) : '—'}</b></Card>
        <Card className="dungeon-stat"><small>Your level</small><b>{character.level ?? '—'}</b></Card>
      </div>

      <Card as="section" aria-labelledby="forever-bosses-title">
        <div className="surface-heading"><h2 id="forever-bosses-title"><Skull size={16} aria-hidden="true" />Bosses</h2><p>In the guide's order · abilities and strategy for your role, with each boss's loot</p></div>
        {bosses.map((boss, index) => (
          <BossCard key={boss.encounterId} boss={boss} index={instance.bosses.slice(0, index).filter(entry => !entry.rare).length} numbered={!instance.bosses[index]!.rare} role={role} plan={bossNotes(instance.bosses[index]!)} defaultOpen={index === 0} character={character} coach={{ character, instance: `${instance.name} (WoW: Forever)`, difficulty }} badges={rareBadge(instance.bosses[index]!)} footer={instance.bosses[index]!.source && <StrategySource strategy={{ source: instance.bosses[index]!.source! }} />} loot={lootSource} />
        ))}
        <p className="muted small dungeon-note">{["Mechanics that need your role's attention are marked; the rest are dimmed", 'Ability icons come from the game spell of the same name', instance.mapId === null ? "This dungeon's map isn't in the game files yet, so it has no loot listed" : null].filter(Boolean).join('. ')}</p>
        {instance.source && <StrategySource strategy={{ source: instance.source }} />}
      </Card>

      {instance.trash.length > 0 && <Card as="section" aria-labelledby="forever-trash-title">
        <div className="surface-heading"><h2 id="forever-trash-title"><Users size={16} aria-hidden="true" />Enemies</h2><p>Trash the guide says needs the group's attention</p></div>
        <div className="dungeon-enemies">
          {instance.trash.map(enemy => {
            const why = whyItMatters(abilityFlags(enemy.name, enemy.note), role)
            return (
              <div key={enemy.name} className="dungeon-enemy forever-enemy" data-emphasis={why ? 'key' : undefined} data-dangerous={why ? true : undefined}>
                <span className="dungeon-enemy-icon"><Skull size={16} aria-hidden="true" /></span>
                <span className="dungeon-enemy-main">
                  <b>{enemy.name}</b>
                  <span className="dungeon-enemy-threat">{enemy.note}</span>
                  {why && <span className="dungeon-enemy-tags"><Badge tone={why === 'Deadly' ? 'amber' : 'blue'}>{why}</Badge></span>}
                </span>
              </div>
            )
          })}
        </div>
      </Card>}
    </div>
  )
}

/** One boss at a time with the guide's strategy for your role and every ability it uses, marking the ones for you */
function ForeverPlay({ character, instance, role, onRole, onExit }: { character: Character; instance: ForeverInstance; role: JournalRole; onRole: (role: JournalRole) => void; onExit: () => void }) {
  const [step, setStep] = useState(0)
  const bosses = useMemo(() => instance.bosses.map(journalBoss), [instance])
  usePlayKeys(bosses.length, setStep, onExit)
  const boss = bosses[step], source = instance.bosses[step]
  if (!boss || !source) return null
  const plan = bossNotes(source)
  // Guides list few abilities, so play mode shows them all with your role's first
  const abilities = [...boss.abilities].sort((a, b) => Number(!!whyItMatters(b.flags, role)) - Number(!!whyItMatters(a.flags, role)))
  const difficulty = instance.kind === 'raid' ? `${instance.players ?? ''} player raid`.trim() : 'Normal'
  return (
    <div className="dungeon-play" role="region" aria-label={`${instance.name} play mode`}>
      <PlayBar title={instance.name} detail={foreverLevel(instance.level) ?? undefined} popout={`#/mini/${character.id}/${copy[instance.kind].section}?${copy[instance.kind].search}=${instance.slug}&play=1`} bosses={bosses} step={step} onStep={setStep} role={role} onRole={onRole} onExit={onExit} />
      <PlayHero boss={boss} step={step} total={bosses.length} label={source.rare ? 'Rare spawn' : `Boss ${instance.bosses.slice(0, step).filter(entry => !entry.rare).length + 1} of ${counted(instance)}`}>{source.rare && <Badge tone="amber"><Sparkles size={11} aria-hidden="true" />Not every run</Badge>}</PlayHero>
      <div className="play-raid" data-split={abilities.length ? true : undefined}>
        <PlaySection icon={BookOpen} title="How to play it">
          {boss.overview && <p className="boss-overview">{boss.overview}</p>}
          <StrategyView notes={plan} role={role} />
          <BossCoach character={character} instance={`${instance.name} (WoW: Forever)`} difficulty={difficulty} boss={boss} role={role} plan={plan} />
          {(source.source ?? instance.source) && <StrategySource strategy={{ source: (source.source ?? instance.source)! }} />}
        </PlaySection>
        {abilities.length > 0 && <PlaySection icon={Skull} title="Watch for"><div className="boss-abilities">{abilities.map(ability => <Ability key={ability.id} ability={ability} role={role} />)}</div></PlaySection>}
      </div>
    </div>
  )
}
