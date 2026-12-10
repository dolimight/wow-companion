import { initTRPC, TRPCError } from '@trpc/server'
import { observable } from '@trpc/server/observable'
import { EventEmitter } from 'node:events'
import { Effect } from 'effect'
import { z } from 'zod'
import { addCharacterSchema, appSettingsPatchSchema, characterPatchSchema, activitySchema, gearDraftSchema, outfitSchema, planIdSchema } from '../../shared/domain'
import type { DatabaseClient } from '../database'
import type { GameData } from '../gamedata/editions'
import type { Connections } from '../connections/service'
import type { Insights } from '../insights'
import type { Sync } from '../sync'
import type { ProgressionService } from '../progression/service'
import { contentPreferencesSchema } from '../../shared/season-rules'
import { appearanceSlotSchema } from '../../shared/domain'
import { ascensionItem, itemSearchCharacterSchema, itemSearchSchema } from '../../shared/gamedata'
import { embellishmentRules, itemTracks, socketRules } from '../item-tracks'
import { blizzardRegions } from '../providers/blizzard'
import type { SessionService } from '../session/service'
import { sessionPreferencesSchema, dispositionSchema } from '../../shared/session-plan'
import type { SimulationService } from '../simulation/service'
import type { ComparisonService } from '../comparisons/service'
import {comparisonInputSchema,reportInputSchema} from '../../shared/comparisons'
import { TIMELINE_NAMESPACE, timelineSchema } from '../../shared/timeline'
import { RAID_REMINDERS_NAMESPACE, raidReminderSchema, raidRemindersSchema } from '../../shared/raid-reminders'
import { simulationScenarioSchema } from '../../shared/simulation'
import { aiAskSchema } from '../../shared/ai'
import { optimizerStartSchema } from '../../shared/optimizer'

export type SyncStatus = { lastCheckAt:string|null;path:string|null;error:string|null }
export type ChangeEvent = { revision:number;characterId?:string }
export type ServiceContext = { authorized:boolean }
export type RouterServices = {
  db:DatabaseClient;events:EventEmitter
  changed(characterId?:string):Promise<void>
  importText(text:string):Promise<import('../../shared/domain').ImportReport>
  syncStatus():SyncStatus
  refreshCharacter(id:string):Promise<import('../../shared/domain').Character>
  gameData:GameData
  connections:Connections
  insights:Insights
  sync:Sync
  progression:ProgressionService
  session:SessionService
  simulations:SimulationService
  comparisons:ComparisonService
  models:ReturnType<typeof import('../models/cache').createModelCache>
  ai:import('../ai/service').AiService
  optimizer:import('../optimizer/service').Optimizer
  settingsChanged?(settings:import('../../shared/domain').AppSettings):void|Promise<void>
}
const t=initTRPC.context<ServiceContext>().create()
const p=t.procedure.use(({ctx,next})=>{if(!ctx.authorized)throw new TRPCError({code:'UNAUTHORIZED',message:'The local connection was not authorized'});return next()})
const idSchema=z.object({id:z.string().min(1).max(100)})
const characterIdSchema=z.object({characterId:z.string().min(1).max(100)})
const run=<T>(operation:()=>Promise<T>)=>Effect.runPromise(Effect.tryPromise({try:operation,catch:error=>new TRPCError({code:'BAD_REQUEST',message:error instanceof z.ZodError?(error.issues[0]?.message??'Some details are not valid'):error instanceof Error?error.message:'The local operation failed'})}))

export function createRouter(s:RouterServices){return t.router({
  listCharacters:p.query(()=>run(()=>s.db.call('listCharacters',true))),
  addCharacter:p.input(addCharacterSchema).mutation(async({input})=>{const c=await run(()=>s.db.call('addCharacter',input));await s.changed(c.id);return c}),
  updateCharacter:p.input(idSchema.extend({patch:characterPatchSchema})).mutation(async({input})=>{const c=await run(()=>s.db.call('updateCharacter',input.id,input.patch));await s.changed(c.id);return c}),
  deleteCharacter:p.input(idSchema).mutation(async({input})=>{const result=await run(()=>s.db.call('deleteCharacter',input.id));await s.connections.forgetRenders(input.id);await s.changed();return result}),
  archiveCharacter:p.input(idSchema.extend({archived:z.boolean()})).mutation(async({input})=>{await run(()=>s.db.call(input.archived?'archiveCharacter':'restoreCharacter',input.id));await s.changed(input.id)}),
  getGearDraft:p.input(characterIdSchema.extend({activity:activitySchema,specId:z.number().int().nullable(),rulesetId:z.string().optional(),plan:planIdSchema.optional()})).query(({input})=>run(()=>s.db.call('getGearDraft',input))),
  listGearDrafts:p.input(characterIdSchema).query(({input})=>run(()=>s.db.call('listGearDrafts',input.characterId))),
  deleteGearDraft:p.input(characterIdSchema.extend({activity:activitySchema,specId:z.number().int().nullable(),rulesetId:z.string().optional(),plan:planIdSchema})).mutation(async({input})=>{const result=await run(()=>s.db.call('deleteGearDraft',input));await s.changed(input.characterId);return result}),
  saveGearDraft:p.input(gearDraftSchema).mutation(async({input})=>{const draft=await run(()=>s.db.call('saveGearDraft',input));await s.changed(input.characterId);return draft}),
  listOutfits:p.input(characterIdSchema).query(({input})=>run(()=>s.db.call('listOutfits',input.characterId))),
  saveOutfit:p.input(outfitSchema).mutation(async({input})=>{const outfit=await run(()=>s.db.call('saveOutfit',input));await s.changed(input.characterId);return outfit}),
  deleteOutfit:p.input(idSchema).mutation(async({input})=>{await run(()=>s.db.call('deleteOutfit',input.id));await s.changed()}),
  getSettings:p.query(()=>run(()=>s.db.call('getSettings'))),
  saveSettings:p.input(appSettingsPatchSchema).mutation(async({input})=>{const settings=await run(()=>s.db.call('setSettings',input));await s.settingsChanged?.(settings);return settings}),
  getProgression:p.input(characterIdSchema.extend({activity:activitySchema})).query(({input})=>run(()=>s.progression.evaluate(input.characterId,input.activity))),
  sessionWorkspace:p.input(characterIdSchema).query(({input})=>run(()=>s.session.workspace(input.characterId))),
  saveSessionPreferences:p.input(characterIdSchema.extend({preferences:sessionPreferencesSchema})).mutation(async({input})=>{const result=await run(()=>s.session.preferences(input.characterId,input.preferences));await s.changed(input.characterId);return result}),
  setSessionDisposition:p.input(characterIdSchema.extend(dispositionSchema.shape)).mutation(async({input})=>{const result=await run(()=>s.session.disposition(input.characterId,input));await s.changed(input.characterId);return result}),
  undoSessionDisposition:p.input(characterIdSchema.extend({key:z.string().min(1).max(500)})).mutation(async({input})=>{const result=await run(()=>s.session.undo(input.characterId,input.key));await s.changed(input.characterId);return result}),
  setSessionDuration:p.input(characterIdSchema.extend({key:z.string().min(1).max(500),minutes:z.number().int().min(1).max(1440),completed:z.boolean().default(false)})).mutation(async({input})=>{const result=await run(()=>s.session.duration(input.characterId,input.key,input.minutes,input.completed));await s.changed(input.characterId);return result}),
  simulationWorkspace:p.input(characterIdSchema).query(({input})=>run(()=>s.simulations.list(input.characterId))),
  aiStatus:p.input(z.object({force:z.boolean().default(false)})).query(({input})=>run(()=>s.ai.status(input.force))),
  aiAsk:p.input(aiAskSchema).mutation(({input,signal})=>run(()=>s.ai.ask(input.feature,input.input,signal))),
  optimizerRun:p.input(characterIdSchema.extend({mode:z.enum(['gear','loot','vault','upgrades','talents','enchants']).optional()})).query(({input})=>run(()=>s.optimizer.get(input.characterId,input.mode))),
  startOptimizer:p.input(optimizerStartSchema).mutation(({input})=>run(()=>s.optimizer.start(input))),
  cancelOptimizer:p.input(characterIdSchema).mutation(({input})=>run(()=>s.optimizer.cancel(input.characterId))),
  getModel:p.input(characterIdSchema).query(({input})=>run(()=>s.models.get(input.characterId))),
  forgetModel:p.input(characterIdSchema).mutation(async({input})=>{await run(()=>s.models.forget(input.characterId));await s.changed(input.characterId)}),
  comparePlayers:p.input(comparisonInputSchema).query(({input})=>run(()=>s.comparisons.evaluate(input))),
  comparisonReports:p.input(characterIdSchema).query(({input})=>run(()=>s.comparisons.reports(input.characterId))),
  pvpBrackets:p.input(characterIdSchema.extend({region:z.enum(['us','eu'])})).query(({input})=>run(()=>s.comparisons.pvpBrackets(input))),
  logsStatus:p.query(()=>run(()=>s.comparisons.logsStatus())),
  configureLogs:p.input(z.object({clientId:z.string().min(1).max(200),clientSecret:z.string().min(1).max(500)})).mutation(({input})=>run(()=>s.comparisons.configureLogs(input))),
  clearLogs:p.mutation(()=>run(()=>s.comparisons.clearLogs())),
  reportSummary:p.input(characterIdSchema.extend({url:z.string().url().max(2000)})).mutation(({input})=>run(()=>s.comparisons.reportSummary(input))),
  fightSummary:p.input(characterIdSchema.extend({url:z.string().url().max(2000),fightId:z.number().int().positive()})).mutation(({input})=>run(()=>s.comparisons.fightSummary(input))),
  saveComparisonReport:p.input(reportInputSchema).mutation(async({input})=>{const value=await run(()=>s.comparisons.saveReport(input));await s.changed(input.characterId);return value}),
  simulationProfile:p.input(characterIdSchema).query(({input})=>run(()=>s.simulations.exportProfile(input.characterId))),
  importSimulationProfile:p.input(characterIdSchema.extend({text:z.string().min(1).max(1024*1024)})).mutation(async({input})=>{const value=await run(()=>s.simulations.importProfile(input.characterId,input.text));await s.changed(input.characterId);return value}),
  clearSimulationProfile:p.input(characterIdSchema).mutation(async({input})=>{const value=await run(()=>s.simulations.clearProfile(input.characterId));await s.changed(input.characterId);return value}),
  saveSimulationReport:p.input(characterIdSchema.extend({url:z.string().url().max(2000),notes:z.string().max(4000)})).mutation(async({input})=>{const value=await run(()=>s.simulations.saveReport(input.characterId,input.url,input.notes));await s.changed(input.characterId);return value}),
  startSimulationPlan:p.input(characterIdSchema.extend({activity:activitySchema,planActivity:activitySchema.optional(),plan:planIdSchema.optional(),scenarioId:simulationScenarioSchema,targets:z.number().int().min(1).max(10).optional(),fightSeconds:z.number().int().min(30).max(900).optional(),threads:z.number().int().min(1).max(32).optional(),timeoutMinutes:z.number().int().min(1).max(120).optional()})).mutation(({input})=>run(async()=>{const character=await s.db.call('getCharacter',input.characterId);const region=character?.region==='us'||character?.region==='eu'?character.region:'world';const top=character?.specId&&character.specName?await s.insights.topPlayers({specId:character.specId,specName:character.specName,className:character.className,region,uncapped:true}).catch(()=>null):null;return s.simulations.startPlan(input,top)})),
  startSimulationBenchmark:p.input(characterIdSchema.extend({activity:activitySchema,scenarioId:simulationScenarioSchema,targets:z.number().int().min(1).max(10).optional(),fightSeconds:z.number().int().min(30).max(900).optional(),threads:z.number().int().min(1).max(32).optional(),timeoutMinutes:z.number().int().min(1).max(120).optional()})).mutation(({input})=>run(async()=>{const character=await s.db.call('getCharacter',input.characterId);if(!character?.specId||!character.specName)throw new Error('The specialization is unknown');const region=character.region==='us'||character.region==='eu'?character.region:'world';const top=await s.insights.topPlayers({specId:character.specId,specName:character.specName,className:character.className,region});return s.simulations.startBenchmark(input,top)})),
  startSimulation:p.input(characterIdSchema.extend({activity:activitySchema,scenarioId:simulationScenarioSchema,targets:z.number().int().min(1).max(10).optional(),fightSeconds:z.number().int().min(30).max(900).optional(),iterations:z.number().int().min(100).max(1000000).optional(),threads:z.number().int().min(1).max(32).optional(),timeoutMinutes:z.number().int().min(1).max(120).optional(),comparePlan:z.boolean().optional()})).mutation(({input})=>run(()=>s.simulations.startJob(input))),
  deleteSimulation:p.input(characterIdSchema.extend({jobId:z.string().min(1).max(100)})).mutation(async({input})=>{await run(()=>s.simulations.deleteJob(input.characterId,input.jobId));await s.changed(input.characterId)}),
  cancelSimulation:p.input(characterIdSchema.extend({jobId:z.string().min(1).max(100)})).mutation(({input})=>run(()=>s.simulations.cancelJob(input.characterId,input.jobId))),
  getContentPreferences:p.input(characterIdSchema.extend({activity:activitySchema})).query(({input})=>run(()=>s.progression.getContentPreferences(input.characterId,input.activity))),
  saveContentPreferences:p.input(characterIdSchema.extend({activity:activitySchema,preferences:contentPreferencesSchema})).mutation(async({input})=>{const result=await run(()=>s.progression.saveContentPreferences(input.characterId,input.activity,input.preferences));await s.changed(input.characterId);return result}),
  importText:p.input(z.object({text:z.string().min(1).max(16*1024*1024)})).mutation(({input})=>run(()=>s.importText(input.text))),
  getSyncStatus:p.query(()=>s.syncStatus()),
  syncState:p.query(()=>s.sync.state),
  syncNow:p.input(z.object({trigger:z.enum(['manual','focus']).default('manual')})).mutation(({input})=>run(()=>s.sync.run(input.trigger))),
  refreshCharacter:p.input(idSchema).mutation(async({input})=>{const c=await run(()=>s.refreshCharacter(input.id));await s.changed(input.id);return c}),
  // Item data from the local game install
  gameDataStatus:p.query(()=>s.gameData.currentStatus),
  searchItems:p.input(itemSearchSchema).query(({input})=>run(()=>s.gameData.call('search',input))),
  // Each row carries the item's highest level, worked out the same way as the item details
  searchItemsPage:p.input(itemSearchSchema).query(({input})=>run(async()=>{
    const page=await s.gameData.call('searchPage',input)
    const tracks=await s.gameData.call('trackInfoFor',page.items.map(item=>item.id))
    const rows=page.items.map(item=>({...item,maxLevel:itemTracks(item.id,tracks[item.id]?.groups??null,tracks[item.id]?.info??null,ascensionItem(item))?.max??null}))
    // Effects read at the level each row shows, so the numbers match the detail pane
    const effects=await s.gameData.call('effectsFor',rows.map(item=>({id:item.id,itemLevel:item.maxLevel?.ladderLevel??item.maxLevel?.itemLevel??item.itemLevel})))
    return {...page,items:rows.map(item=>({...item,effects:effects[item.id]??[]}))}
  })),
  socketRules:p.query(()=>socketRules),
  embellishmentRules:p.query(()=>embellishmentRules),
  enchantSlots:p.query(()=>run(()=>s.gameData.call('enchantSlots'))),
  getItem:p.input(z.object({id:z.number().int().positive()})).query(({input})=>run(()=>s.gameData.call('item',input.id))),
  itemInstances:p.input(z.object({currentOnly:z.boolean()})).query(({input})=>run(()=>s.gameData.call('instances',input.currentOnly))),
  // Stats, effects, and track of one item, shown at its highest level unless a level is picked
  itemPower:p.input(z.object({id:z.number().int().positive(),itemLevel:z.number().int().min(1).max(2000).nullable().default(null),character:itemSearchCharacterSchema.nullable().default(null)})).query(({input})=>run(async()=>{
    const base=await s.gameData.call('item',input.id)
    const tracks=itemTracks(input.id,base?.trackGroups??null,base?.trackInfo??null,base?ascensionItem(base):null)
    // Shown at the top crest rank by default; Venomstone and Elevated levels are there to pick
    const level=input.itemLevel??tracks?.max.ladderLevel??tracks?.max.itemLevel??(base?.itemLevel||null)
    const [power,loot]=await Promise.all([level?s.gameData.call('itemPower',input.id,level):Promise.resolve(null),s.gameData.call('lootShare',input.id,input.character)])
    return {tracks,power,loot,level,basis:input.itemLevel?'picked' as const:tracks?(tracks.max.assumed?'season' as const:'track' as const):'base' as const}
  })),
  getItems:p.input(z.object({ids:z.array(z.number().int().positive()).max(200)})).query(({input})=>run(()=>s.gameData.call('items',input.ids))),
  catalystSources:p.input(z.object({itemId:z.number().int().positive()})).query(({input})=>run(()=>s.gameData.call('catalystSources',input.itemId))),
  bonusInfo:p.input(z.object({ids:z.array(z.number().int().positive()).max(400)})).query(({input})=>run(()=>s.gameData.call('bonusInfo',input.ids))),
  // A Death Knight's weapons also take runeforges, which aren't enchant items
  enhancements:p.input(z.object({kind:z.enum(['enchant','gem']),slot:appearanceSlotSchema.nullable(),runeforging:z.boolean().optional()})).query(({input})=>run(async()=>{
    const options=await s.gameData.call('enhancements',input.kind,input.slot)
    if(input.kind!=='enchant'||!input.runeforging||(input.slot!=='mainHand'&&input.slot!=='offHand'))return options
    return [...options,...await s.gameData.call('runeforges')].sort((a,b)=>a.name.localeCompare(b.name))
  })),
  talentTree:p.input(z.object({specId:z.number().int().positive()})).query(({input})=>run(()=>s.gameData.call('talentTree',input.specId))),
  specializations:p.query(()=>run(()=>s.gameData.call('specializations'))),
  embellishments:p.input(z.object({itemId:z.number().int().positive().nullable(),itemLevel:z.number().int().min(1).max(2000).nullable()})).query(({input})=>run(()=>s.gameData.call('embellishments',input.itemId,input.itemLevel))),
  appearanceOptions:p.input(itemSearchSchema.pick({text:true,armor:true,quality:true,source:true,expansion:true,offset:true,character:true,weaponSubclasses:true,inventoryTypes:true}).extend({slot:appearanceSlotSchema}))
    .query(({input})=>run(()=>s.gameData.call('appearanceOptions',input))),
  enchantNames:p.input(z.object({ids:z.array(z.number().int().positive()).max(200)})).query(({input})=>run(()=>s.gameData.call('enchantNames',input.ids))),
  // Public insights: top players for a spec and the WoW Token price
  topPlayers:p.input(z.object({specId:z.number().int().positive(),specName:z.string().min(1).max(60),className:z.string().min(1).max(60),region:z.enum(['us','eu','world']).default('us'),force:z.boolean().optional()})).query(({input})=>run(()=>s.insights.topPlayers(input))),
  itemTooltip:p.input(z.object({id:z.number().int().positive()})).query(({input})=>run(()=>s.insights.itemTooltip(input.id))),
  dungeons:p.input(z.object({force:z.boolean().default(false)}).optional()).query(({input})=>run(()=>s.insights.dungeons(input?.force??false))),
  dungeonRoutes:p.input(z.object({dungeon:z.string().regex(/^[a-z0-9-]{1,80}$/),force:z.boolean().default(false)})).query(({input})=>run(()=>s.insights.dungeonRoutes(input.dungeon,input.force))),
  raids:p.query(()=>run(()=>s.insights.raids())),
  routeMdt:p.input(z.object({dungeon:z.string().regex(/^[a-z0-9-]{1,80}$/),routeKey:z.string().regex(/^[A-Za-z0-9]{1,20}$/)})).query(({input})=>run(()=>s.insights.routeMdt(input.dungeon,input.routeKey))),
  routePulls:p.input(z.object({dungeon:z.string().regex(/^[a-z0-9-]{1,80}$/),routeKey:z.string().regex(/^[A-Za-z0-9]{1,20}$/)})).query(({input})=>run(()=>s.insights.routePulls(input.dungeon,input.routeKey))),
  dungeonEnemies:p.input(z.object({dungeon:z.string().regex(/^[a-z0-9-]{1,80}$/)})).query(({input})=>run(()=>s.insights.dungeonEnemies(input.dungeon))),
  dungeonJournal:p.input(z.object({name:z.string().min(1).max(120),encounterIds:z.array(z.number().int().positive()).max(20).default([]),difficulty:z.enum(['mythicPlus','lfr','normal','heroic','mythic']).default('mythicPlus')})).query(({input})=>run(()=>s.gameData.call('dungeonJournal',input.name,input.encounterIds,input.difficulty))),
  // An item's 3D model from the game files, for the item viewer
  itemModel:p.input(z.object({itemId:z.number().int().positive(),modifiedAppearanceId:z.number().int().positive().optional()}))
    .query(({input})=>run(()=>s.gameData.call('itemModel',input.itemId,input.modifiedAppearanceId))),
  // The same item worn by a stand-in character, and creature models with the mount and pet lists that lead to them
  wornModel:p.input(z.object({itemId:z.number().int().positive(),characterId:z.string().min(1).max(100).optional()})).query(({input})=>run(async()=>{
    const character = input.characterId ? await s.db.call('getCharacter',input.characterId) : null
    const look = character ? { raceId:character.raceId, sex:character.sex, customization:character.customization } : undefined
    return s.gameData.call('wornModel',input.itemId,look)
  })),
  outfitModel:p.input(z.object({characterId:z.string().min(1).max(100).optional(),pieces:z.array(z.object({
    slot:appearanceSlotSchema,
    itemId:z.number().int().positive().nullable(),
    modifiedAppearanceId:z.number().int().positive().nullable(),
    appearanceId:z.number().int().positive().nullable(),
  })).max(appearanceSlotSchema.options.length).refine(pieces=>new Set(pieces.map(piece=>piece.slot)).size===pieces.length,'Duplicate outfit slot')}))
    .query(({input})=>run(async()=>{
      const character = input.characterId ? await s.db.call('getCharacter',input.characterId) : null
      const look = character ? { raceId:character.raceId, sex:character.sex, customization:character.customization } : undefined
      return s.gameData.call('outfitModel',input.pieces,look)
    })),
  creatureModel:p.input(z.object({displayId:z.number().int().positive()})).query(({input})=>run(()=>s.gameData.call('creatureModel',input.displayId))),
  mounts:p.input(z.object({text:z.string().max(100).default(''),source:z.number().int().min(0).max(30).nullable().default(null),effect:z.enum(['any','with','without']).default('any'),tags:z.array(z.string().regex(/^[a-z]{2,16}$/)).max(8).default([])})).query(({input})=>run(()=>s.gameData.call('mounts',input.text,input.source,300,{effect:input.effect,tags:input.tags}))),
  pets:p.input(z.object({text:z.string().max(100).default(''),family:z.number().int().min(0).max(20).nullable().default(null),effect:z.enum(['any','with','without']).default('any'),tags:z.array(z.string().regex(/^[a-z]{2,16}$/)).max(8).default([])})).query(({input})=>run(()=>s.gameData.call('pets',input.text,input.family,300,{effect:input.effect,tags:input.tags}))),
  // The looks index behind colour, theme, and effect filters; asking starts it
  looksStatus:p.query(()=>run(()=>s.gameData.call('looksStatus'))),
  dungeonSpells:p.input(z.object({ids:z.array(z.number().int().positive()).max(600)})).query(({input})=>run(()=>s.gameData.call('dungeonSpells',input.ids))),
  weeklyAffixes:p.input(z.object({region:z.enum(['us','eu','kr','tw'])})).query(({input})=>run(()=>s.insights.affixes(input.region))),
  characterTimeline:p.input(characterIdSchema).query(({input})=>run(async()=>timelineSchema.parse((await s.db.call('getFeatureState',input.characterId,TIMELINE_NAMESPACE))??{}))),
  // Planned raids: lockouts a player marks to run again, kept per character
  raidReminders:p.input(characterIdSchema).query(({input})=>run(async()=>raidRemindersSchema.parse((await s.db.call('getFeatureState',input.characterId,RAID_REMINDERS_NAMESPACE))??{}))),
  setRaidReminders:p.input(characterIdSchema.extend({reminders:z.array(raidReminderSchema).max(60)})).mutation(async({input})=>{const value=raidRemindersSchema.parse({reminders:input.reminders});await run(()=>s.db.call('saveFeatureState',input.characterId,RAID_REMINDERS_NAMESPACE,value));await s.changed(input.characterId);return value}),
  wowToken:p.input(z.object({region:z.enum(blizzardRegions)})).query(({input})=>run(()=>s.insights.wowToken(input.region))),
  realmStatus:p.input(z.object({region:z.enum(blizzardRegions),force:z.boolean().default(false)})).query(({input})=>run(()=>s.insights.realmStatus(input.region,input.force))),
  // Connections: install, addon, Blizzard key, Battle.net
  connectionsStatus:p.query(()=>run(()=>s.connections.status())),
  detectInstall:p.mutation(()=>run(()=>s.connections.detectInstall())),
  rebuildItemData:p.mutation(()=>run(()=>s.connections.rebuildIndex())),
  installAddon:p.mutation(()=>run(()=>s.connections.installAddon())),
  removeAddon:p.mutation(()=>run(()=>s.connections.removeAddon())),
  useSavedVariables:p.input(z.object({account:z.string().min(1).max(100)})).mutation(({input})=>run(()=>s.connections.useSavedVariables(input.account))),
  setBlizzardKey:p.input(z.object({clientId:z.string().max(200),clientSecret:z.string().max(200),region:z.enum(blizzardRegions)})).mutation(({input})=>run(()=>s.connections.setBlizzardKey(input))),
  clearBlizzardKey:p.mutation(()=>run(()=>s.connections.clearBlizzardKey())),
  realms:p.input(z.object({region:z.enum(blizzardRegions)})).query(({input})=>run(()=>s.connections.realms(input.region))),
  addBlizzardCharacter:p.input(z.object({region:z.enum(blizzardRegions),realm:z.string().max(100).default(''),name:z.string().min(1).max(100),surname:z.string().min(1).max(100).nullable().default(null),edition:z.enum(['retail','forever']).default('retail')})).mutation(({input})=>run(()=>s.connections.addCharacter(input))),
  beginBattlenetSignIn:p.mutation(()=>run(()=>s.connections.beginSignIn())),
  completeBattlenetSignIn:p.mutation(()=>run(()=>s.connections.completeSignIn())),
  cancelBattlenetSignIn:p.mutation(()=>s.connections.cancelSignIn()),
  accountCharacters:p.query(()=>run(()=>s.connections.accountCharacters())),
  importAccountCharacters:p.input(z.object({characters:z.array(z.object({name:z.string().min(1).max(100),realm:z.string().min(1).max(100),characterId:z.number().int().positive().nullable().default(null),profilePath:z.string().max(200).nullable().default(null),className:z.string().max(100).nullable().default(null),raceName:z.string().max(100).nullable().default(null),level:z.number().int().nonnegative().nullable().default(null)})).max(60)})).mutation(({input})=>run(()=>s.connections.importAccountCharacters(input.characters))),
  signOutBattlenet:p.mutation(()=>run(()=>s.connections.signOut())),
  changes:p.subscription(()=>observable<ChangeEvent>(emit=>{const listener=(event:ChangeEvent)=>emit.next(event);s.events.on('changed',listener);return()=>s.events.off('changed',listener)})),
})}
export type AppRouter=ReturnType<typeof createRouter>
