import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { parseAtlasLoot } from './atlasloot'

const lua = [
  'local data = AtlasLoot.ItemDB:Add(addonname, 1)',
  'data["Ragefire"] = {',
  '\tMapID = 2437,',
  '\titems = {',
  '\t\t{ -- RFCTaragaman',
  '\t\t\tname = AL["Taragaman the Hungerer "],',
  '\t\t\tnpcID = 11520,',
  '\t\t\tDisplayIDs = {{7970}},',
  '\t\t\t[NORMAL_DIFF] = {',
  '\t\t\t\t{ 1,  14149 }, -- Subterranean Cape',
  '\t\t\t\t{ 2,  14148, [QUEST_EXTRA_ITTYPE] = 1 }, -- Crystalline Cuffs',
  '\t\t\t\t{ 0,  17962 }, -- Hidden sack',
  '\t\t\t},',
  '\t\t},',
  '\t\t{ -- Trash',
  '\t\t\tname = AL["Trash Mobs"],',
  '\t\t\t[NORMAL_DIFF] = {',
  '\t\t\t\t{ 1,  1234 },',
  '\t\t\t},',
  '\t\t},',
  '\t},',
  '}',
].join('\n')

describe('AtlasLootClassic drop tables', () => {
  it('reads each boss with its shown items and skips trash and hidden rows', () => {
    assert.deepEqual(parseAtlasLoot(lua), [{ key: 'Ragefire', bosses: [{ name: 'Taragaman the Hungerer', npcId: 11520, items: [14149, 14148] }] }])
  })
})
