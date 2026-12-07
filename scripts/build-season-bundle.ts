/** Explicit maintenance command: node --import tsx scripts/build-season-bundle.ts <matching-item-index.sqlite>
 * Reads the installed client's numeric tables and a matching read-only item index
 * It never promotes unresolved server conditions into complete reward coverage
 */
import Database from 'better-sqlite3'
import { deepStrictEqual } from 'node:assert'
import {createHash} from 'node:crypto'
import {readFile,writeFile} from 'node:fs/promises'
import {detectInstall} from '../src/main/gamedata/install'
import {LocalCasc} from '../src/main/gamedata/casc'
import {Definitions} from '../src/main/gamedata/definitions'
import {readHeader,readTable,type Row} from '../src/main/gamedata/wdc'
import {seasonRulesetSchema,type SeasonRulesCatalog} from '../src/shared/season-rules'
import {gearItemSchema} from '../src/shared/domain'
import {toItemVariant,type ItemVariant} from '../src/shared/gear-variants'
import {gearSlotsForInventoryType} from '../src/shared/gamedata'
// A later patch is reviewed individually. Keep the prior verified range without implying the gap was tested
// Keys and first availability stay tied to the first review, so saved references survive a re-review of a later build
const reviewedSince='12.1.5.70688',reviewedThrough='12.1.5.70783',firstReviewedAt='2026-11-02T20:27:28.597Z',version='12.1.7.71319',install=await detectInstall()
if(!install||install.build.version!==version)throw Error(`This reviewed mapping supports exactly ${version}; review another build before generating its rules`)
if(!process.argv[2])throw Error('Pass the path of the matching item index')
const index=new Database(process.argv[2],{readonly:true,fileMustExist:true})
if((index.prepare("SELECT value FROM meta WHERE key='game_version'").get() as {value:string})?.value!==version)throw Error('The item index belongs to another game build')
const casc=await LocalCasc.open(install),definitions=new Definitions('.local/scratch/gamedata/definitions'),tables=new Map<string,Map<number,Row>>(),hashes:Record<string,string>={}
try{
  for(const name of ['ItemNameDescription','ItemLimitCategory','CurrencyTypes','ItemBonusListGroupEntry','ItemExtendedCost','ItemBonus','ItemScalingConfig','ItemXBonusTree','ItemBonusTreeNode','JournalTierXInstance','JournalInstance','JournalEncounter','JournalEncounterItem']){
    const bytes=await casc.file(await definitions.fileDataId(name));hashes[name]=createHash('sha256').update(bytes).digest('hex')
    tables.set(name,readTable(bytes,await definitions.fields(name,casc.version,readHeader(bytes).layoutHash)))
  }
  const table=(name:string)=>tables.get(name)!,rows=(name:string)=>[...table(name).values()]
  const checkedAt=new Date().toISOString(),id=`midnight-s2-${reviewedSince}`,bonusRanks:Record<string,{trackId:string;rank:number;itemLevel:number}>={}
  const tracks=[614,615,616,617,618].map((group,trackIndex)=>{
    const currencyId=3442+trackIndex,currency=table('CurrencyTypes').get(currencyId)
    if(!currency||!String(currency.Name_lang).endsWith('Mistcrest'))throw Error('The reviewed currency identities changed')
    const entries=rows('ItemBonusListGroupEntry').filter(r=>r.ItemBonusListGroupID===group&&Number(r.SequenceValue)<=6).sort((a,b)=>Number(a.SequenceValue)-Number(b.SequenceValue))
    if(entries.length!==6)throw Error('The reviewed track rank count changed')
    const trackId=`client-group-${group}`
    const levelOf=(entry:Row)=>{
      const scaling=rows('ItemBonus').find(b=>b.ParentItemBonusListID===entry.ItemBonusListID&&b.Type===49),config=scaling&&table('ItemScalingConfig').get((scaling.Value as number[])[0]!)
      if(!config||config.RequiredLevel!==90||config.ItemSquishEraID!==2)throw Error('The reviewed level mapping changed')
      return Number(config.ItemLevel)
    }
    // Ranks past six have no crest cost in the client; top players wear them, so they are listed apart from the crest ladder
    const beyond=rows('ItemBonusListGroupEntry').filter(r=>r.ItemBonusListGroupID===group&&Number(r.SequenceValue)>6).sort((a,b)=>Number(a.SequenceValue)-Number(b.SequenceValue))
    if(beyond.some(entry=>Number(entry.ItemExtendedCostID)))throw Error('A rank past six gained a crest cost; review it before listing it')
    const nameOf=(entry:Row)=>rows('ItemBonus').filter(b=>b.ParentItemBonusListID===entry.ItemBonusListID&&b.Type===4).map(b=>String(table('ItemNameDescription').get((b.Value as number[])[0]!)?.Description_lang??'')).join(' ')
    const beyondRanks=beyond.map(entry=>{
      const rank=Number(entry.SequenceValue),name=nameOf(entry)
      // Rank 8 is named Ascendant Venomforged in the client; Myth rank 9 is the Elevated Myth level of the tier's last two Mythic bosses
      const via=name.startsWith('Ascendant Venomforged')?'venomstone' as const:group===618&&rank===9?'elevated' as const:null
      if(rank===8&&(group===617||group===618)&&via!=='venomstone')throw Error('The reviewed Venomstone rank changed')
      return {rank,itemLevel:levelOf(entry),via}
    })
    return {id:trackId,name:String(currency.Name_lang).replace(' Mistcrest',''),beyondRanks,ranks:entries.map(entry=>{
      const rank=Number(entry.SequenceValue),bonuses=rows('ItemBonus').filter(b=>b.ParentItemBonusListID===entry.ItemBonusListID)
      const scaling=bonuses.find(b=>b.Type===49),config=scaling&&table('ItemScalingConfig').get((scaling.Value as number[])[0]!)
      if(!config||config.RequiredLevel!==90||config.ItemSquishEraID!==2)throw Error('The reviewed level mapping changed')
      const itemLevel=Number(config.ItemLevel),cost=table('ItemExtendedCost').get(Number(entry.ItemExtendedCostID))
      if(rank>1&&(!cost||(cost.CurrencyID as number[])[0]!==currencyId||(cost.CurrencyCount as number[])[0]!==20))throw Error('The reviewed base upgrade cost changed')
      bonusRanks[String(entry.ItemBonusListID)]={trackId,rank,itemLevel}
      return {rank,itemLevel,cost:rank===1?[]:[{currencyId:String(currencyId),amount:20},{currencyId:'money',amount:Number(cost!.Money)}],discountRequired:rank>1}
    })}
  })
  // The Venomous Abyss's last two bosses drop Elevated Myth gear; tier pieces reach the same level. Venomstones raise weapons, off-hands, trinkets and necklaces
  const elevatedEncounters=[2883,2895].map(id=>{const encounter=table('JournalEncounter').get(id);if(!encounter||Number(encounter.JournalInstanceID)!==1320)throw Error('The reviewed final raid bosses changed');return String(encounter.Name_lang)})
  const ascension={venomstoneInventoryTypes:[2,12,13,14,15,17,21,22,23,26],elevatedEncounters,elevatedSets:true}
  // Bonus type 6 adds sockets. Necks and rings drop with list 13668's socket; head, wrists and waist can have list 13695's added
  const bonusLists:Record<string,number>={}
  for(const bonus of rows('ItemBonus'))if(bonus.Type===6)bonusLists[String(bonus.ParentItemBonusListID)]=(bonusLists[String(bonus.ParentItemBonusListID)]??0)+Number((bonus.Value as number[])[0])
  if(bonusLists['13668']!==1||bonusLists['13695']!==1)throw Error('The reviewed socket bonuses changed')
  const sockets={bonusLists,drop:{bonusList:13668,inventoryTypes:[2,11]},addable:{bonusList:13695,inventoryTypes:[1,6,9]}}
  // Embellished limit categories cap how many a character wears; bonus type 35 puts an item in one
  const embellishments=rows('ItemLimitCategory').filter(row=>/Embellished$/.test(String(row.Name_lang))).map(row=>({name:String(row.Name_lang),limit:Number(row.Quantity),bonusLists:rows('ItemBonus').filter(bonus=>bonus.Type===35&&Number((bonus.Value as number[])[0])===Number(row.ID)).map(bonus=>Number(bonus.ParentItemBonusListID)).sort((a,b)=>a-b)})).filter(category=>category.bonusLists.length)
  if(embellishments.find(category=>category.name==='Embellished')?.limit!==2)throw Error('The reviewed embellishment limit changed')
  // Crafted bands aren't in the client tables; reviewed by hand against these sources
  const craftedAt='2026-11-11T17:00:00.000Z'
  const crafting={minQuality:4,tracks:[{name:'Crafted',reagent:'Spark of Tides',levels:[292,296,299,302,305]},{name:'Crafted Hero',reagent:'Spark of Tides and 80 Hero Mistcrests',levels:[305,309,312,315,318]},{name:'Crafted Myth',reagent:'Spark of Tides and 80 Myth Mistcrests',levels:[318,322,325,328,331]}],sources:[{title:'Warcraft Wiki · Midnight Season 2 crafted item levels',url:'https://warcraft.wiki.gg/wiki/Midnight_Season_2',checkedAt:craftedAt},{title:'Midnight crafted gear guide · reagent item-level bands',url:'https://expcarry.com/midnight-crafted-gear-guide',checkedAt:craftedAt}]}
  // Current-season Journal entries carry server availability conditions; retain that boundary
  const instances=new Set(rows('JournalTierXInstance').filter(r=>r.JournalTierID===505&&r.AvailabilityCondition===156363).map(r=>Number(r.JournalInstanceID)))
  const loot=rows('JournalEncounterItem').filter(row=>instances.has(Number(table('JournalEncounter').get(Number(row.JournalEncounterID))?.JournalInstanceID)))
  const nodes=new Map<number,Row[]>(),itemTrees=new Map<number,number[]>(),bonuses=new Map<number,Row[]>()
  for(const row of rows('ItemBonusTreeNode'))nodes.set(Number(row.ParentItemBonusTreeID),[...(nodes.get(Number(row.ParentItemBonusTreeID))??[]),row])
  for(const row of rows('ItemXBonusTree'))itemTrees.set(Number(row.ItemID),[...(itemTrees.get(Number(row.ItemID))??[]),Number(row.ItemBonusTreeID)])
  for(const row of rows('ItemBonus'))bonuses.set(Number(row.ParentItemBonusListID),[...(bonuses.get(Number(row.ParentItemBonusListID))??[]),row])
  const statement=index.prepare('SELECT * FROM items WHERE id=?'),candidates:ItemVariant[]=[]
  for(const reward of loot){
    const itemId=Number(reward.ItemID),item=statement.get(itemId) as Record<string,unknown>|undefined;if(!item)continue
    const slots=gearSlotsForInventoryType(Number(item.inventory_type));if(!slots.length)continue
    const encounter=table('JournalEncounter').get(Number(reward.JournalEncounterID))!,instance=table('JournalInstance').get(Number(encounter.JournalInstanceID))!
    const source={activity:instance.ID===1320||instance.ID===1317||instance.ID===1324?'raiding' as const:'mythicPlus' as const,difficulty:null,method:'dungeon',name:`${instance.Name_lang} · ${encounter.Name_lang}`,url:`https://www.wowhead.com/item=${itemId}`}
    if(source.activity==='raiding')source.method='raid'
    const seen=new Set<number>(),possibilities=new Map<string,{itemLevel:number;trackId:string|null;rank:number|null;bonusIds:number[]}>()
    const visit=(tree:number,depth=0)=>{if(depth>16||seen.has(tree))return;seen.add(tree);for(const node of nodes.get(tree)??[]){
      if(Number(node.ChildItemBonusTreeID))visit(Number(node.ChildItemBonusTreeID),depth+1)
      const list=Number(node.ChildItemBonusListID),matched=bonusRanks[String(list)]
      if(matched)possibilities.set(String(list),{itemLevel:matched.itemLevel,trackId:matched.trackId,rank:matched.rank,bonusIds:[list]})
      const group=Number(node.ChildItemBonusListGroupID)
      if(group>=614&&group<=618)for(const [bonus,rank]of Object.entries(bonusRanks))if(rank.trackId===`client-group-${group}`)possibilities.set(bonus,{itemLevel:rank.itemLevel,trackId:rank.trackId,rank:rank.rank,bonusIds:[Number(bonus)]})
      // This is a catalog reference, not proof the branch's server conditions are met
      for(const bonus of bonuses.get(list)??[])if(bonus.Type===49){const config=table('ItemScalingConfig').get((bonus.Value as number[])[0]!);if(config&&config.RequiredLevel===90&&config.ItemSquishEraID===2)possibilities.set(`scaling:${list}`,{itemLevel:Number(config.ItemLevel),trackId:null,rank:null,bonusIds:[list]})}
    }}
    for(const tree of itemTrees.get(itemId)??[])visit(tree)
    for(const [key,variant]of possibilities)for(const slot of slots)candidates.push(toItemVariant(gearItemSchema.parse({slot,itemId,name:item.name,itemLevel:variant.itemLevel,inventoryType:item.inventory_type,classId:item.class_id,subclassId:item.subclass_id,requiredLevel:item.required_level,allowableClassMask:item.allowable_class_mask,specIds:item.spec_ids?JSON.parse(String(item.spec_ids)):null,primaryStats:item.primary_stats?JSON.parse(String(item.primary_stats)):null,bonusIds:variant.bonusIds,upgradeTrackId:variant.trackId,upgradeRank:variant.rank}),{variantKey:`client:${reviewedSince}:${itemId}:${key}:${slot}`,owned:false,coverage:'partial',source,availableFrom:firstReviewedAt,currencyCost:null,evidenceRefs:[{id:`client:${reviewedSince}:journal:${reward.ID}`,contentHash:hashes.JournalEncounterItem!}]}))
  }
  const unique=[...new Map(candidates.map(item=>[item.variantKey,item])).values()]
  const readJson = async <T,>(name: string): Promise<T> => JSON.parse(await readFile(`data/season-rules/${name}.json`, 'utf8'))
  const previous = seasonRulesetSchema.parse((await readJson<SeasonRulesCatalog>('catalog')).rulesets.find(rule => rule.id === id))
  const previousEvidence = await readJson<{ bonusRanks: typeof bonusRanks; tableHashes: Record<string, string>; candidateJournalHash?: string }>('client-evidence')
  const previousCandidates = (await readJson<Record<string, ItemVariant[]>>('candidates'))[id]!
  // Keep stable variant keys and evidence references only after verifying identical records from the new build
  const records = (items: ItemVariant[]) => new Map(items.map(({ evidenceRefs: _evidence, ...item }) => [item.variantKey, item]))
  deepStrictEqual(records(unique), records(previousCandidates), 'Seasonal reward variants changed; review them before sharing rules across builds')
  deepStrictEqual(bonusRanks, previousEvidence.bonusRanks, 'The reviewed bonus-to-rank mapping changed')
  deepStrictEqual({ tracks, ascension, sockets, embellishments, crafting }, {
    tracks: previous.upgradeTracks, ascension: previous.ascension, sockets: previous.sockets, embellishments: previous.embellishments, crafting: previous.crafting,
  }, 'Seasonal costs, item levels or restrictions changed; review them before sharing rules across builds')
  const published = [
    { title: `Installed Retail ${version} numeric tables · mapping definitions`, url: 'https://github.com/wowdev/WoWDBDefs', checkedAt },
    { title: 'Blizzard 12.1.7 content notes', url: 'https://worldofwarcraft.blizzard.com/en-us/news/24317868/midnight-echoes-of-the-worldcore-content-update-notes', checkedAt },
    { title: 'Blizzard · Midnight Season 2 reward hotfix', url: 'https://worldofwarcraft.blizzard.com/en-us/news/24316984/reflecting-on-midnight-season-2-rewards-and-upcoming-reward-changes', checkedAt },
  ]
  const rules = seasonRulesetSchema.parse({ ...previous, builds: { min: reviewedSince, max: reviewedThrough, additional: [version] },
    sources: [...previous.sources.filter(source => !published.some(review => review.title === source.title)), ...published],
  })
  await writeFile('data/season-rules/catalog.json',JSON.stringify({schemaVersion:1,rulesets:[rules]},null,2)+'\n')
  await writeFile('data/season-rules/client-evidence.json',JSON.stringify({schemaVersion:1,build:version,checkedAt,tableHashes:hashes,candidateJournalHash:previousEvidence.candidateJournalHash??previousEvidence.tableHashes.JournalEncounterItem,bonusRankBuilds:[reviewedThrough,version],bonusRanks,currencyNames:Object.fromEntries([3442,3443,3444,3445,3446].map(id=>[id,table('CurrencyTypes').get(id)?.Name_lang])),currencyIcons:Object.fromEntries([3442,3443,3444,3445,3446].map(id=>[id,Number(table('CurrencyTypes').get(id)?.InventoryIconFileID)||null])),limitations:['Server availability conditions and boss/difficulty branches are not fully resolved','Crafted item caps, embellishment limits, PvP scaling and Ascendant Venomstone eligibility are not validated','These are candidate references, not a proven legal seasonal maximum','Base costs exclude character-specific discounts; fresh addon vendor quotes take precedence']},null,2)+'\n')
  console.log(JSON.stringify({build:version,tracks:tracks.length,rewards:unique.length,coverage:rules.candidateCoverage,absoluteMaximumVerified:false}))
}finally{await casc.close();index.close()}
