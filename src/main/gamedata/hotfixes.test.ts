import { describe, expect, it } from 'vite-plus/test'
import type { DbdField } from './dbd'
import { applyHotfixes, readHotfixes } from './hotfixes'

const field = (name: string, extra: Partial<DbdField> = {}): DbdField => ({ name, type: 'int', signed: false, id: false, inline: true, relation: false, arrayLength: -1, size: 32, ...extra })
const fields = [field('ID', { id: true, inline: false }), field('Name_lang', { type: 'locstring' }), field('LoadingScreenID', { size: 16 }), field('ParentMapID', { signed: true, inline: false, relation: true })]

function cache(build: number, entries: Array<{ push: number; table: number; id: number; state: number; data: Buffer }>) {
  const header = Buffer.alloc(44)
  header.write('XFTH'); header.writeUInt32LE(9, 4); header.writeUInt32LE(build, 8)
  return Buffer.concat([header, ...entries.flatMap(entry => {
    const head = Buffer.alloc(32)
    head.write('XFTH'); head.writeInt32LE(entry.push, 4); head.writeUInt32LE(entry.table, 16); head.writeUInt32LE(entry.id, 20); head.writeUInt32LE(entry.data.length, 24); head.writeUInt8(entry.state, 28)
    return [head, entry.data]
  })])
}
const row = (name: string, screen: number, parent: number) => { const tail = Buffer.alloc(6); tail.writeUInt16LE(screen, 0); tail.writeInt32LE(parent, 2); return Buffer.concat([Buffer.from(`${name}\0`), tail]) }

describe('hotfix cache', () => {
  it('adds and replaces rows in push order and drops removed ones', () => {
    const buffer = cache(71346, [
      { push: 2, table: 0xbd84cd62, id: 3052, state: 1, data: row('The Barrow Deeps', 646, -1) },
      { push: 1, table: 0xbd84cd62, id: 3052, state: 1, data: row('Old name', 1, -1) },
      { push: 3, table: 0xbd84cd62, id: 34, state: 2, data: Buffer.alloc(0) },
      { push: 4, table: 0xbd84cd62, id: 35, state: 3, data: Buffer.alloc(0) },
      { push: 5, table: 0xbd84cd62, id: 36, state: 1, data: Buffer.from('cut short') },
    ])
    const hotfixes = readHotfixes(buffer, 71346)
    const shipped = new Map([[34, { ID: 34, Name_lang: 'Stormwind Stockade' }], [35, { ID: 35, Name_lang: 'Kept' }]])
    const rows = applyHotfixes(shipped, hotfixes.get(0xbd84cd62), fields)

    expect(rows.get(3052)).toEqual({ ID: 3052, Name_lang: 'The Barrow Deeps', LoadingScreenID: 646, ParentMapID: -1 })
    expect(rows.has(34)).toBe(false)
    expect(rows.get(35)?.Name_lang).toBe('Kept')
    expect(rows.has(36)).toBe(false)
  })

  it('ignores a cache written for another build', () => {
    expect(readHotfixes(cache(70000, [{ push: 1, table: 1, id: 1, state: 1, data: Buffer.alloc(4) }]), 71346).size).toBe(0)
  })
})
