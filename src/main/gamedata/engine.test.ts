import {afterEach,describe,expect,it} from 'vite-plus/test'
import Database from 'better-sqlite3'
import {mkdtempSync,readdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {GameDataEngine,INDEX_VERSION,JUNK} from './engine'
import type {WowInstall} from './install'
import type {Row} from './wdc'

const open:GameDataEngine[]=[]
const folders:string[]=[]
afterEach(async()=>{for(const engine of open.splice(0))await engine.close();for(const folder of folders.splice(0))rmSync(folder,{recursive:true,force:true})})
const install:WowInstall={root:'C:/fixture-wow',edition:'retail',editions:['retail'],retail:'C:/fixture-wow/_retail_',build:{branch:'wow',buildKey:'fixture',cdnKey:'fixture',version:'12.1.5.70448',product:'wow',build:70448}}

function fixture(version=INDEX_VERSION) {
  const folder=mkdtempSync(path.join(tmpdir(),'wow-search-'));folders.push(folder)
  const db=new Database(path.join(folder,`items-${install.build.version}.sqlite`))
  db.exec(`CREATE TABLE meta(key TEXT PRIMARY KEY,value TEXT);
    CREATE TABLE items(id INTEGER PRIMARY KEY,name TEXT,quality INTEGER,item_level INTEGER,required_level INTEGER,inventory_type INTEGER,class_id INTEGER,subclass_id INTEGER,icon INTEGER,expansion INTEGER,bonding INTEGER,sockets INTEGER,description TEXT${version>=2?',allowable_class_mask INTEGER,spec_ids TEXT,primary_stats TEXT':''}${version>=3?',stats TEXT,item_set INTEGER,track_groups TEXT,latest_track INTEGER':''});
    CREATE TABLE sources(item_id INTEGER,encounter TEXT,instance TEXT,kind TEXT,season INTEGER);
    CREATE TABLE appearances(modified_id INTEGER,item_id INTEGER,appearance_id INTEGER,modifier INTEGER,icon INTEGER);
    CREATE TABLE enchants(id INTEGER,name TEXT,icon INTEGER);
    CREATE TABLE item_effects(item_id INTEGER,spell_id INTEGER,trigger_type INTEGER,cooldown_ms INTEGER,charges INTEGER,position INTEGER);
    CREATE VIRTUAL TABLE items_fts USING fts5(name,content='items',content_rowid='id');`)
  db.prepare('INSERT INTO meta VALUES (?,?)').run('index_version',String(version))
  const add=(id:number,name:string,patch:{level?:number;inventory?:number;classId?:number;subclass?:number;stats?:string[];mask?:number;specIds?:number[]}={})=>{
    const values=[id,name,4,patch.level??300,90,patch.inventory??1,patch.classId??4,patch.subclass??4,null,12,1,0,'']
    if(version>=2)values.push(patch.mask??-1,JSON.stringify(patch.specIds??[]),JSON.stringify(patch.stats??['strength']))
    if(version>=3)values.push(null,null,null,null)
    db.prepare(`INSERT INTO items VALUES (${values.map(()=>'?').join(',')})`).run(...values)
    db.prepare('INSERT INTO items_fts(rowid,name) VALUES (?,?)').run(id,name)
  }
  const engine=new GameDataEngine(folder,{status:()=>{}});open.push(engine)
  return {db,add,engine,folder}
}

describe('local character-compatible item search',()=>{
  it('shows only class-compatible appearances matching both weapon type and handedness', async () => {
    const { db, add, engine } = fixture()
    add(1, 'Two-Hand Mace', { inventory: 17, classId: 2, subclass: 5 })
    add(2, 'One-Hand Mace', { inventory: 13, classId: 2, subclass: 4 })
    add(3, 'Two-Hand Axe', { inventory: 17, classId: 2, subclass: 1 })
    add(4, 'Mage-only Mace', { inventory: 17, classId: 2, subclass: 5, mask: 1 << 7 })
    for (let id = 1; id <= 4; id++) db.prepare('INSERT INTO appearances VALUES (?, ?, ?, 0, NULL)').run(id + 10, id, id + 20)
    db.close()
    await engine.useInstall(install)
    const filters = { slot: 'mainHand' as const, inventoryTypes: [17], weaponSubclasses: [4, 5] }
    const deathKnight = { className: 'Death Knight', specId: 251, level: 80 }
    expect(engine.appearanceOptions({ ...filters, character: deathKnight }).items.map(item => item.modifiedAppearanceId)).toEqual([11])
    expect(engine.appearanceOptions({ ...filters, character: { className: 'Mage', specId: 64, level: 90 } }).items).toEqual([])
    expect(engine.appearanceOptions({ ...filters, slot: 'offHand', character: deathKnight }).items).toEqual([])
    expect(engine.appearanceOptions({ ...filters, slot: 'offHand', character: { className: 'Warrior', specId: 72, level: 90 } }).items.map(item => item.modifiedAppearanceId)).toEqual([11])
  })
  it('paginates compatible unique results across rejected candidates and duplicate variants',async()=>{
    const {db,add,engine}=fixture()
    for(let id=1;id<=180;id++)add(id,`Rejected plate ${id}`,{level:1000-id})
    for(let index=0;index<190;index++)add(200+index,`Mage helm ${Math.floor(index/2)}`,{level:400-Math.floor(index/2),subclass:1,stats:['intellect']})
    db.close();await engine.useInstall(install)
    const query={slot:'head' as const,character:{className:'Mage',specId:62,level:90},limit:40}
    const first=engine.searchPage(query)
    const second=engine.searchPage({...query,offset:first.nextOffset!})
    const third=engine.searchPage({...query,offset:second.nextOffset!})
    expect([first.items.length,second.items.length,third.items.length]).toEqual([40,40,15])
    expect([first.nextOffset,second.nextOffset,third.nextOffset]).toEqual([40,80,null])
    expect([...first.items,...second.items,...third.items].map(item=>item.id)).toEqual(Array.from({length:95},(_,index)=>200+index*2))
    expect(engine.searchPage({...query,offset:95})).toEqual({items:[],nextOffset:null})
  })
  it('ends an exact-sized page and applies offsets within a fresh text and source filter',async()=>{
    const {db,add,engine}=fixture()
    for(let id=1;id<=8;id++){
      add(id,`${id<=4?'Arcane':'Frost'} helm ${id}`)
      db.prepare('INSERT INTO sources VALUES (?, ?, ?, ?, ?)').run(id,'Boss','Raid',id%2?'raid':'dungeon',1)
    }
    db.close();await engine.useInstall(install)
    expect(engine.searchPage({text:'Arcane',source:'dungeon',limit:2})).toMatchObject({items:[{id:2},{id:4}],nextOffset:null})
    expect(engine.searchPage({text:'Frost',source:'raid',limit:1,offset:1})).toMatchObject({items:[{id:7}],nextOffset:null})
    expect(()=>engine.searchPage({offset:-1})).toThrow()
  })
  it('finds compatible items after a full rejected candidate page and filters before deduplication',async()=>{
    const {db,add,engine}=fixture()
    for(let id=1;id<=180;id++)add(id,id===1?'Shared name':`Rejected helm ${id}`,{level:1000-id,subclass:4,stats:['strength']})
    add(999,'Shared name',{level:300,subclass:1,stats:['intellect']})
    add(1000,'Mage helm',{level:299,subclass:1,stats:['intellect']})
    db.close();await engine.useInstall(install)
    expect(engine.search({slot:'head',character:{className:'Mage',specId:62,level:90},limit:2}).map(item=>item.id)).toEqual([999,1000])
  })
  it('supports Fury two-hand offhand searches and ordinary armor filtering with any slot',async()=>{
    const {db,add,engine}=fixture()
    add(1,'Greatsword',{inventory:17,classId:2,subclass:8})
    add(2,'Cloth helm',{subclass:1,stats:['intellect']})
    add(3,'Plate helm')
    db.close();await engine.useInstall(install)
    expect(engine.search({slot:'offHand',character:{className:'Warrior',specId:72,level:90}}).map(item=>item.id)).toEqual([1])
    expect(engine.search({slot:'offHand',character:{className:'Death Knight',specId:250,level:90}})).toHaveLength(0)
    expect(engine.search({armor:'cloth'}).map(item=>item.id)).toContain(2)
    expect(engine.search({armor:'cloth'}).map(item=>item.id)).not.toContain(3)
  })
  it('filters by secondary stat, quality, instance, effect, and socket',async()=>{
    const {db,add,engine}=fixture()
    add(1,'Hasty helm');add(2,'Critical helm');add(3,'Socketed helm');add(4,'Proc helm');add(5,'Rare helm')
    const stats=(types:number[],alloc:number[])=>JSON.stringify({t:types,a:alloc,s:[]})
    db.prepare('UPDATE items SET stats=? WHERE id=1').run(stats([4,36,32],[5000,3000,0]))
    db.prepare('UPDATE items SET stats=? WHERE id=2').run(stats([4,32],[5000,3000]))
    db.prepare('UPDATE items SET sockets=1 WHERE id=3').run()
    db.prepare('UPDATE items SET quality=3 WHERE id=5').run()
    db.prepare('INSERT INTO item_effects VALUES (4,100,1,0,0,0)').run()
    db.prepare('INSERT INTO sources VALUES (?,?,?,?,?)').run(1,'Boss','Spire','raid',2)
    db.prepare('INSERT INTO sources VALUES (?,?,?,?,?)').run(2,'Boss','Vault','dungeon',1)
    db.close();await engine.useInstall(install)
    const ids=(query:Parameters<GameDataEngine['search']>[0])=>engine.search(query).map(item=>item.id).sort()
    expect(ids({stat:'haste'})).toEqual([1])
    expect(ids({stat:'crit'})).toEqual([2])
    expect(ids({quality:3})).toEqual([5])
    expect(ids({instance:'Vault'})).toEqual([2])
    expect(ids({withEffect:true})).toEqual([4])
    expect(ids({withSocket:true})).toEqual([3])
    expect(engine.instances(false)).toEqual([{name:'Spire',kind:'raid'},{name:'Vault',kind:'dungeon'}])
    expect(engine.instances(true)).toEqual([{name:'Spire',kind:'raid'}])
  })
  it('preserves explicit restrictions in returned summaries and broad browsing without a character',async()=>{
    const {db,add,engine}=fixture();add(1,'Restricted plate',{mask:32,specIds:[250]});db.close();await engine.useInstall(install)
    expect(engine.search({})[0]).toMatchObject({classId:4,subclassId:4,allowableClassMask:32,specIds:[250],primaryStats:['strength']})
    expect(engine.search({character:{className:'Paladin',specId:66,level:90}})).toHaveLength(0)
  })
  it('retains a legacy usable index and its partial metadata if an automatic rebuild fails',async()=>{
    const {db,add,engine}=fixture(1);add(1,'Legacy headpiece');db.close();await engine.useInstall(install)
    expect(engine.getStatus().state).toBe('not-indexed')
    const internals=engine as unknown as {openCasc:()=>Promise<never>};internals.openCasc=async()=>{throw new Error('Fixture archives unavailable')}
    await expect(engine.ensureIndex()).rejects.toThrow('Fixture archives unavailable')
    expect(engine.getStatus()).toMatchObject({state:'ready',itemCount:1,error:'Fixture archives unavailable'})
    expect(engine.search({})[0]).toMatchObject({id:1,allowableClassMask:null,specIds:null,primaryStats:null})
    const persisted=new Database(path.join((engine as unknown as {directory:string}).directory,`items-${install.build.version}.sqlite`),{readonly:true})
    expect(persisted.prepare('SELECT value FROM meta WHERE key = ?').get('index_version')).toEqual({value:'1'});persisted.close()
  })
  it('keeps a current index usable when a forced refresh fails',async()=>{
    const {db,add,engine}=fixture();add(1,'Existing headpiece');db.close();await engine.useInstall(install)
    const internals=engine as unknown as {openCasc:()=>Promise<never>};internals.openCasc=async()=>{throw new Error('Fixture refresh failed')}
    await expect(engine.ensureIndex(true)).rejects.toThrow('Fixture refresh failed')
    expect(engine.getStatus().state).toBe('ready');expect(engine.search({})[0]?.id).toBe(1)
  })
  it('closes and removes a partially built replacement without discarding the previous index',async()=>{
    const {db,add,engine,folder}=fixture();add(1,'Preserved headpiece');db.close();await engine.useInstall(install)
    const internals=engine as unknown as {openCasc:()=>Promise<unknown>;table:(casc:unknown,name:string)=>Promise<Map<number,Record<string,number|number[]>>>}
    internals.openCasc=async()=>({})
    internals.table=async(_casc,name)=>name==='ItemSparse'?new Map([[99,{ItemLevel:Number.NaN}]]):new Map()
    await expect(engine.ensureIndex(true)).rejects.toThrow('NOT NULL')
    expect(engine.search({})[0]?.name).toBe('Preserved headpiece')
    expect(readdirSync(folder).filter(name=>name.endsWith('.tmp'))).toEqual([])
  })
  it('rebuilds actual restriction columns while ignoring zeroed override tombstones',async()=>{
    const {db,engine}=fixture();db.close();await engine.useInstall(install)
    const internals=engine as unknown as {openCasc:()=>Promise<unknown>;table:(casc:unknown,name:string)=>Promise<Map<number,Row>>}
    internals.openCasc=async()=>({})
    internals.table=async(_casc,name)=>{
      if(name==='Item')return new Map([[5,{ClassID:4,SubclassID:1,InventoryType:1}]])
      if(name==='ItemSparse')return new Map([[5,{Display_lang:'Recorded mage helm',OverallQualityID:4,ItemLevel:300,RequiredLevel:90,ExpansionID:12,AllowableClass:-1,StatModifier_bonusStat:[5]}]])
      if(name==='ItemSpecOverride')return new Map([[1,{ItemID:0,SpecID:0}],[2,{ItemID:5,SpecID:62}]])
      return new Map()
    }
    await engine.ensureIndex(true)
    expect(engine.getStatus().state).toBe('ready')
    expect(engine.search({character:{className:'Mage',specId:62,level:90}})[0]).toMatchObject({id:5,allowableClassMask:-1,specIds:[62],primaryStats:['intellect']})
    expect(engine.search({character:{className:'Mage',specId:64,level:90}})).toHaveLength(0)
  })
})

describe('replacing the item index on disk',()=>{
  it.runIf(process.platform==='win32')('waits for another handle to let go, then names the cause when it never does',async()=>{
    const {replaceFile}=await import('./engine')
    const {writeFileSync,readFileSync}=await import('node:fs')
    const folder=mkdtempSync(path.join(tmpdir(),'wow-replace-'));folders.push(folder)
    const target=path.join(folder,'items.sqlite'),next=path.join(folder,'items.sqlite.tmp')
    const held=new Database(target);held.exec('CREATE TABLE t(x)')
    writeFileSync(next,'new')
    setTimeout(()=>held.close(),300)
    await replaceFile(next,target)
    expect(readFileSync(target,'utf8')).toBe('new')
    const again=new Database(path.join(folder,'locked.sqlite'));again.exec('CREATE TABLE t(x)')
    writeFileSync(next,'new')
    await expect(replaceFile(next,path.join(folder,'locked.sqlite'),3,20)).rejects.toThrow('another program')
    again.close()
  })
})

describe('effects on search rows',()=>{
  it('reads each item’s effects at the level its row shows and leaves plain items out',async()=>{
    const {db,add,engine}=fixture()
    add(1,'Acceptance trinket',{inventory:12,classId:4,subclass:0})
    add(2,'Plain helm')
    db.exec(`CREATE TABLE scaling(item_level INTEGER PRIMARY KEY,data TEXT);CREATE TABLE armor_locations(inventory_type INTEGER PRIMARY KEY,data TEXT);CREATE TABLE spells(id INTEGER PRIMARY KEY,data TEXT)`)
    const level=(itemLevel:number)=>JSON.stringify({itemLevel,epic:[100,80,60,40,20],superior:[],good:[],damageReplace:0,damageSecondary:0,rating:null,stamina:null,armorTotal:null,armorQuality:null,shield:null,socketCost:null})
    db.prepare('INSERT INTO scaling VALUES (?,?)').run(300,level(300))
    db.prepare('INSERT INTO spells VALUES (?,?)').run(77,JSON.stringify({id:77,name:'Spark',description:'Calls down a fictional spark',durationMs:null,maxStacks:null,effects:[]}))
    db.prepare('INSERT INTO item_effects VALUES (?,?,?,?,?,?)').run(1,77,0,90000,0,0)
    db.close();await engine.useInstall(install)
    const effects=engine.effectsFor([{id:1,itemLevel:300},{id:2,itemLevel:300}])
    expect(Object.keys(effects)).toEqual(['1'])
    expect(effects[1]![0]).toMatchObject({label:'Use',text:'Calls down a fictional spark',cooldown:'90 sec'})
    expect(engine.effectsFor([{id:1,itemLevel:999}])).toEqual({})
  })
  it('names a runeforge by the current enchant, not an older copy that shares its name',async()=>{
    const {db,engine}=fixture()
    db.prepare('INSERT INTO enchants VALUES (?,?,?)').run(3370,'Rune of Razorice',null)
    db.prepare('INSERT INTO enchants VALUES (?,?,?)').run(5869,'Rune of Razorice',135842)
    db.close();await engine.useInstall(install)
    expect((await engine.enhancementIds([{slot:'mainHand',enchant:'Rune of Razorice',gems:[],embellishment:null}]))[0]?.enchantId).toBe(3370)
  })
  it('marks item data from an older version as outdated instead of up to date',async()=>{
    const {add,db,engine}=fixture(2);add(1,'Old helm');db.close();await engine.useInstall(install)
    expect(engine.getStatus()).toMatchObject({state:'not-indexed',outdated:true})
    expect(engine.effectsFor([{id:1,itemLevel:300}])).toEqual({})
  })
})

describe('item level sort and range',()=>{
  function levels(){
    const f=fixture()
    // Base 280 but upgrades to 320 on a Hero track; base 300 with no track stays 300; base 250 stays 250
    f.add(1,'Upgradable helm',{level:280});f.add(2,'Fixed helm',{level:300});f.add(3,'Low helm',{level:250})
    f.db.exec(`CREATE TABLE track_groups(group_id INTEGER PRIMARY KEY,scaling_set INTEGER,track_key INTEGER,levels TEXT)`)
    f.db.prepare('INSERT INTO track_groups VALUES (?,?,?,?)').run(999001,9,974,JSON.stringify([300,305,310,315,320]))
    f.db.prepare('UPDATE items SET track_groups=? WHERE id=1').run(JSON.stringify([999001]))
    return f
  }
  const query={slot:'head' as const,character:{className:'Warrior',specId:71,level:90},limit:40}
  it('sorts by the highest reachable level or by the base level',async()=>{
    const {db,engine}=levels();db.close();await engine.useInstall(install)
    expect(engine.searchPage({...query,sort:'maxLevel'}).items.map(item=>item.id)).toEqual([1,2,3])
    expect(engine.searchPage({...query,sort:'baseLevel'}).items.map(item=>item.id)).toEqual([2,1,3])
  })
  it('ranks best match by the highest reachable level, then by the secondary stats the character values',async()=>{
    const f=levels()
    // Two more 300 helms: one heavy on haste, one on crit (32 crit, 36 haste)
    f.add(4,'Haste helm',{level:300});f.add(5,'Crit helm',{level:300})
    f.db.prepare('UPDATE items SET stats=? WHERE id=4').run(JSON.stringify({t:[36,32],a:[7000,3000],s:[]}))
    f.db.prepare('UPDATE items SET stats=? WHERE id=5').run(JSON.stringify({t:[36,32],a:[3000,7000],s:[]}))
    f.db.close();await f.engine.useInstall(install)
    const ids=(weights:{crit:number;haste:number;mastery:number;versatility:number}|null)=>f.engine.searchPage({...query,weights}).items.map(item=>item.id)
    expect(ids({crit:1,haste:2,mastery:1,versatility:1})).toEqual([1,4,5,2,3])
    expect(ids({crit:2,haste:1,mastery:1,versatility:1})).toEqual([1,5,4,2,3])
  })
  it('filters a range against the highest reachable level or the base level',async()=>{
    const {db,engine}=levels();db.close();await engine.useInstall(install)
    expect(engine.searchPage({...query,levelBasis:'max',minLevel:310}).items.map(item=>item.id)).toEqual([1])
    expect(engine.searchPage({...query,levelBasis:'base',minLevel:260,maxLevel:290}).items.map(item=>item.id)).toEqual([1])
    expect(engine.searchPage({...query,levelBasis:'max',maxLevel:300,sort:'maxLevel'}).items.map(item=>item.id)).toEqual([2,3])
  })
  it('pages through a max-level sort without repeating items',async()=>{
    const {db,engine}=levels();db.close();await engine.useInstall(install)
    const first=engine.searchPage({...query,sort:'maxLevel',limit:2})
    const second=engine.searchPage({...query,sort:'maxLevel',limit:2,offset:first.nextOffset!})
    expect([...first.items,...second.items].map(item=>item.id)).toEqual([1,2,3])
    expect(second.nextOffset).toBeNull()
  })
})

describe('item junk filter',()=>{
  it('drops WoW: Forever tuning items and keeps real gear',()=>{
    const db=new Database(':memory:')
    db.exec('CREATE TABLE items(name TEXT)')
    const names=["Tigole's Boomstick (TEST)",'2900 Test sword 80 purple','90 Epic Warrior Gun','60 Green Mage Robe','70 Blue Rogue Dagger','80 Rare Hunter Bow','Warglaive of Azzinoth','Thunderfury, Blessed Blade of the Windseeker','Test Sword','Monster - Axe']
    const insert=db.prepare('INSERT INTO items(name) VALUES (?)')
    for(const name of names)insert.run(name)
    const kept=(db.prepare(`SELECT name FROM items i WHERE ${JUNK}`).all() as Array<{name:string}>).map(row=>row.name)
    db.close()
    expect(kept).toEqual(['Warglaive of Azzinoth','Thunderfury, Blessed Blade of the Windseeker'])
  })
})
