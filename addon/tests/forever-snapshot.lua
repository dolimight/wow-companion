-- WoW: Forever runs the Mainline client without Retail's Vault, keystone, upgrade, or transmog collection APIs
-- Registering an event the client lacks raises an error there, and the snapshot must still be written
local handler
local known={ADDON_LOADED=true,PLAYER_LOGIN=true,PLAYER_EQUIPMENT_CHANGED=true,PLAYER_LOGOUT=true,ITEM_DATA_LOAD_RESULT=true,UPDATE_INSTANCE_INFO=true,BAG_UPDATE_DELAYED=true,BANKFRAME_OPENED=true,BANKFRAME_CLOSED=true}
local registered={}
WoWCompanionDB=nil
CreateFrame=function()
  return {RegisterEvent=function(_,event) if not known[event] then error('Attempt to register unknown event "'..event..'"') end registered[event]=true end,SetScript=function(_,_,fn) handler=fn end}
end
GetServerTime=function() return 1796860800 end
date=function() return '2026-12-09T12:00:00Z' end
UnitGUID=function() return 'Player-forever' end
UnitClass=function() return 'Warrior' end
UnitRace=function() return 'Human','Human',1 end
UnitName=function() return 'Astra Dawnwhisper' end
UnitLevel=function() return 42 end
GetAverageItemLevel=function() return 38,38 end
GetInventoryItemID=function(_,slot) return slot==16 and 19019 or nil end
GetInventoryItemLink=function(_,slot) return slot==16 and '|Hitem:19019::::::::42:::::|h[Thunderfury]|h' or nil end
GetCurrentRegion=function() return 1 end
GetRealmName=function() return 'Forever' end
GetBuildInfo=function() return '1.60.1','71346','Nov 4 2026',16001 end
C_Item={GetItemNameByID=function() return 'Thunderfury, Blessed Blade of the Windseeker' end,GetDetailedItemLevelInfo=function() return 80 end,GetItemInfoInstant=function() return 19019,'Weapon','Sword','INVTYPE_WEAPON',1,2,7 end}
C_Timer={After=function(_,fn) fn() end}
-- Present in Retail, absent in Forever
C_MythicPlus=nil;C_ChallengeMode=nil;C_WeeklyRewards=nil;C_TransmogCollection=nil;C_ItemUpgrade=nil
-- A saved-instance API that exists but throws must not lose the character
GetNumSavedInstances=function() error('saved instances unavailable') end
GetSavedInstanceInfo=function() end
SlashCmdList={}

assert(loadfile('addon/WoWCompanion.lua'))()
assert(registered.ADDON_LOADED and registered.PLAYER_LOGOUT,'core events not registered when an unknown event threw')
assert(not registered.WEEKLY_REWARDS_UPDATE,'mock should reject Retail-only events')
handler(nil,'ADDON_LOADED','WoWCompanion')
handler(nil,'PLAYER_LOGOUT')

local character=WoWCompanionDB.characters['Player-forever']
assert(character,'Forever snapshot was not written')
assert(character.edition=='forever','Forever edition not recorded')
assert(character.name=='Astra' and character.surname=='Dawnwhisper','name and surname not split')
assert(character.gear[1] and character.gear[1].itemId==19019,'equipped gear missing')
assert(WoWCompanionDB.captureErrors and WoWCompanionDB.captureErrors.weekly and WoWCompanionDB.captureErrors.weekly:find('saved instances unavailable'),'failing weekly capture not recorded')
assert(character.weekly and #character.weekly.lockouts==0,'weekly placeholder missing')
print('PASS Forever snapshot survives missing Retail events and APIs, and records edition and surname')

-- Retail keeps whole names and the retail edition
GetBuildInfo=function() return '12.1.7','71319','Dec 1 2026',120107 end
UnitName=function() return 'Dolimight' end
GetNumSavedInstances=function() return 0 end
handler(nil,'PLAYER_LOGOUT')
character=WoWCompanionDB.characters['Player-forever']
assert(character.edition=='retail' and character.name=='Dolimight' and character.surname==nil,'Retail record changed shape')
print('PASS Retail snapshot keeps its edition and whole name')
