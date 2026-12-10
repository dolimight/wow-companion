import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { EventEmitter } from 'node:events'
import { WebSocketServer } from 'ws'
import { applyWSSHandler } from '@trpc/server/adapters/ws'
import { Effect } from 'effect'
import { createRouter, type SyncStatus } from './rpc/router'
import type { DatabaseClient } from './database'
import { parseSnapshot } from './imports/parse-snapshot'
import { watchRoster, type SnapshotWatch } from './imports/watch-roster'
import { GameDataClient } from './gamedata/client'
import { EditionGameData } from './gamedata/editions'
import { createConnections } from './connections/service'
import { createInsights } from './insights'
import { createSync } from './sync'
import path from 'node:path'
import { createProgressionService } from './progression/service'
import { ProgressionEvaluator } from './progression/evaluator'
import { createSessionService } from './session/service'
import { createSimulationService } from './simulation/service'
import { createComparisonService } from './comparisons/service'
import {createModelCache} from './models/cache'
import { builtinProviders, createAiService } from './ai/service'
import { createOptimizer } from './optimizer/service'
import { mkdir } from 'node:fs/promises'
import type { SecretStore } from './secrets'
import { createSeasonWatch } from './season-watch'
import type { Alert } from '../shared/alerts'
import type { Edition } from '../shared/editions'
import { realmChanges } from '../shared/realm-alerts'
import { blizzardRegions, type BlizzardRegion } from './providers/blizzard'

export function matchesToken(actual:unknown,expected:string){if(typeof actual!=='string')return false;const a=Buffer.from(actual),b=Buffer.from(expected);return a.length===b.length&&timingSafeEqual(a,b)}
export async function startLocalService(options:{db:DatabaseClient;origins:string[];refreshCharacter:(id:string)=>Promise<import('../shared/domain').Character>;gameDataDir:string;gameDataWorker?:URL;progressionWorker?:URL;secrets:SecretStore;addonDir:string;assetsDir:string;autoSync?:boolean;onAlert?:(alert:Alert)=>void;onSettings?:(settings:import('../shared/domain').AppSettings)=>void}){
  const {db}=options;const events=new EventEmitter();const token=randomBytes(32).toString('hex')
  // Each edition reads its own SavedVariables file; Sync status shows the edition being shown
  const watches=new Map<Edition,{watcher?:SnapshotWatch;status:SyncStatus}>()
  const watchFor=(edition:Edition)=>{let entry=watches.get(edition);if(!entry){entry={status:{lastCheckAt:null,path:null,error:null}};watches.set(edition,entry)}return entry}
  const watch=createSeasonWatch({db,seenFile:path.join(options.assetsDir,'alerts-seen.json'),deliver:alert=>options.onAlert?.(alert),timelineChanged:characterId=>events.emit('changed',{revision:0,characterId})})
  async function changed(characterId?:string){const revision=await db.call('getRevision');events.emit('changed',{revision,characterId});void watch.observe()}
  // The weekly reset needs no new data, so the vault check also runs on a timer
  const watchTimer=setInterval(()=>void watch.observe(),15*60_000);watchTimer.unref?.()
  async function commit(snapshot:unknown){const report=await db.call('importSnapshot',snapshot);if(report.imported.length)await changed();return report}
  async function importText(text:string){return Effect.runPromise(Effect.tryPromise({try:()=>commit(parseSnapshot(text)),catch:e=>e instanceof Error?e:new Error('Import failed')}))}
  async function setWatchPath(path:string|null,edition:Edition=gameData.active){
    const entry=watchFor(edition);entry.watcher?.close();entry.watcher=undefined;entry.status={...entry.status,path,error:null}
    const saved=await db.call('getSettings');await db.call('setSettings',edition==='retail'?{addonPath:path}:{addonPaths:{...saved.addonPaths,[edition]:path}})
    if(path){entry.watcher=watchRoster(path,commit,info=>{entry.status={...entry.status,lastCheckAt:info.checkedAt,error:info.error};events.emit('changed',{revision:0})})}
  }
  const syncStatus=()=>watchFor(gameData.active).status
  // One game data worker per edition; calls go to the edition the app is showing
  const gameData=new EditionGameData(options.gameDataDir,()=>events.emit('changed',{revision:0}),(directory,onStatus)=>new GameDataClient(directory,onStatus,options.gameDataWorker))
  gameData.select((await db.call('getSettings')).edition)
  const connections=createConnections({db,gameData,secrets:options.secrets,addonDir:options.addonDir,assetsDir:options.assetsDir,changed,setWatchPath,watchedPath:edition=>watchFor(edition??gameData.active).status.path})
  /** Blizzard and Raider.IO refresh independently; either one succeeding is enough */
  async function refreshCharacter(id:string){
    const errors:unknown[]=[];let result:import('../shared/domain').Character|undefined
    if(await connections.blizzardConfigured()){try{result=await connections.refreshCharacter(id)}catch(error){errors.push(error)}}
    const character=await db.call('getCharacter',id).catch(()=>null)
    if(character?.edition!=='forever'){try{result=await options.refreshCharacter(id)}catch(error){errors.push(error)}}
    if(!result)throw errors[0] instanceof Error?errors[0]:new Error('Character refresh failed')
    return result
  }
  const insights=createInsights({cacheDir:path.join(options.assetsDir,'cache'),blizzardApi:()=>connections.blizzardApi(),gameData})
  // Realms the player has characters on are checked every minute; a change raises a desktop alert
  const realmState=new Map<string,Map<number,boolean>>()
  async function checkRealms(){
    if(!await connections.blizzardConfigured())return
    const characters=(await db.call('listCharacters',false)).filter(character=>character.edition!=='forever')
    for(const region of new Set(characters.map(character=>character.region.toLowerCase()))){
      if(!(blizzardRegions as readonly string[]).includes(region))continue
      try{
        const report=await insights.realmStatus(region as BlizzardRegion)
        if(!report.configured)continue
        const {alerts,next}=realmChanges(realmState.get(region)??null,region,report.realms,characters.map(character=>({...character,region:character.region.toLowerCase()})),report.checkedAt)
        realmState.set(region,next)
        for(const alert of alerts)options.onAlert?.(alert)
      }catch{/* A failed check keeps the last known state, so the next one compares against it */}
    }
  }
  const realmTimer=options.autoSync?setInterval(()=>void checkRealms(),60_000):undefined;realmTimer?.unref?.()
  if(options.autoSync)void checkRealms()
  const evaluator=new ProgressionEvaluator(options.progressionWorker)
  const progression=createProgressionService({db,items:ids=>gameData.call('items',ids),installedBuild:()=>gameData.currentStatus.install?.version??null,metadataBuild:()=>gameData.currentStatus.indexedVersion,evaluator:input=>evaluator.evaluate(input)})
  const session=createSessionService({db,progression})
  const simulations=createSimulationService({db,artifactDir:path.join(options.assetsDir,'simulations'),onChanged:()=>changed(),enhancementIds:requests=>gameData.call('enhancementIds',requests),bonusInfo:ids=>gameData.call('bonusInfo',ids),catalystSources:itemId=>gameData.call('catalystSources',itemId),itemPower:(itemId,itemLevel)=>gameData.call('itemPower',itemId,itemLevel),embellishmentBonusLists:async()=>(await gameData.call('embellishments',null,null)).flatMap(option=>option.bonusLists??[])})
  const models=createModelCache({db,rootDir:path.join(options.assetsDir,'models')})
  const comparisons=createComparisonService({db,insights,blizzardApi:()=>connections.blizzardApi(),secrets:options.secrets})
  // AI help runs through the player's own assistant CLI, in a scratch folder of its own
  const aiDir=path.join(options.assetsDir,'ai');await mkdir(aiDir,{recursive:true})
  const ai=createAiService({providers:builtinProviders(),selected:async()=>(await db.call('getSettings')).aiProvider,character:id=>db.call('getCharacter',id),scratchDir:aiDir,talentTree:specId=>gameData.call('talentTree',specId) as Promise<import('../shared/talents').TalentTree|null>})
  // The gear optimizer runs the engine in stages and asks the AI assistant, when one is connected, which sets to test
  const optimizer=createOptimizer({db,simulations,ai,changed,items:ids=>gameData.call('items',ids),topPlayers:async character=>{if(character.edition==='forever'||!character.specId||!character.specName)return null;const region=character.region==='us'||character.region==='eu'?character.region:'world';return insights.topPlayers({specId:character.specId,specName:character.specName,className:character.className,region,uncapped:true})}})
  const sync=createSync({db,refreshCharacter,discover:()=>connections.discover(!!options.autoSync),checkAddonFile:async()=>{await Promise.all([...watches.values()].map(entry=>entry.watcher?.check()))},addonFile:syncStatus,changed:()=>changed()})
  const router=createRouter({db,events,changed,importText,syncStatus,refreshCharacter,gameData,connections,insights,sync,progression,session,simulations,comparisons,models,ai,optimizer,settingsChanged:async settings=>{options.onSettings?.(settings);if(settings.edition!==gameData.active){await gameData.setEdition(settings.edition);await changed()}}})
  const server=createServer((_req,res)=>{res.writeHead(404,{'X-Content-Type-Options':'nosniff'});res.end()})
  const wss=new WebSocketServer({server,maxPayload:17*1024*1024,verifyClient:({origin},done)=>done(options.origins.includes(origin),403,'Untrusted origin')})
  const handler=applyWSSHandler({wss,router,createContext:async({info})=>({authorized:matchesToken(info.connectionParams?.token,token)}),keepAlive:{enabled:true,pingMs:30000,pongWaitMs:5000}})
  await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>resolve())})
  const address=server.address();if(!address||typeof address==='string')throw new Error('Could not start the local service')
  const settings=await db.call('getSettings');if(settings.addonPath)await setWatchPath(settings.addonPath,'retail');if(settings.addonPaths.forever)await setWatchPath(settings.addonPaths.forever,'forever')
  // Every launch brings the roster up to date without anyone choosing a file
  void watch.observe()
  void connections.initialize().then(()=>{if(options.autoSync)void sync.run('startup')})
  let closed=false
  return {connection:{url:'ws://127.0.0.1:'+address.port,token},router,changed,importText,setWatchPath,getSyncStatus:syncStatus,gameData,connections,sync,simulations,session,models,ai,async close(){if(closed)return;closed=true;clearInterval(watchTimer);if(realmTimer)clearInterval(realmTimer);for(const entry of watches.values())entry.watcher?.close();connections.cancelSignIn();await simulations.close();await evaluator.close();await gameData.close();handler.broadcastReconnectNotification();for(const ws of wss.clients)ws.terminate();await new Promise<void>(r=>wss.close(()=>r()));await new Promise<void>(r=>server.close(()=>r()));events.removeAllListeners()}}
}
