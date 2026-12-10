/*
 * Reader for the client's hotfix cache, Cache/ADB/<locale>/DBCache.bin. The game downloads database rows Blizzard
 * changed or added after a build shipped, such as a new raid's map and loading screen, and keeps them there until the
 * next patch. Layout follows wowdev.wiki's DBCache.bin page (version 9)
 */
import { Reader } from './binary'
import type { DbdField } from './dbd'
import type { Row } from './wdc'

/** A changed row is replaced, a removed row dropped; the client ignores the other states */
export type HotfixEntry = { pushId: number; recordId: number; status: 'valid' | 'removed' | 'other'; data: Buffer }

const MAGIC = 0x48544658 // "XFTH"
const HEADER = 4 + 4 + 4 + 32
const ENTRY = 32

/** Every hotfix in a cache file, grouped by the table hash in each database file's header; empty for another build */
export function readHotfixes(buffer: Buffer, build?: number): Map<number, HotfixEntry[]> {
  const tables = new Map<number, HotfixEntry[]>()
  if (buffer.length < HEADER || buffer.readUInt32LE(0) !== MAGIC || buffer.readUInt32LE(4) !== 9) return tables
  // Hotfixes are cut for one build; after a patch the cache still holds the old build's rows until the game runs
  if (build !== undefined && buffer.readUInt32LE(8) !== build) return tables
  for (let at = HEADER; at + ENTRY <= buffer.length;) {
    if (buffer.readUInt32LE(at) !== MAGIC) break
    const pushId = buffer.readInt32LE(at + 4)
    const table = buffer.readUInt32LE(at + 16)
    const recordId = buffer.readUInt32LE(at + 20)
    const size = buffer.readUInt32LE(at + 24)
    const state = buffer.readUInt8(at + 28)
    if (at + ENTRY + size > buffer.length) break
    const entry: HotfixEntry = { pushId, recordId, status: state === 1 ? 'valid' : state === 2 ? 'removed' : 'other', data: buffer.subarray(at + ENTRY, at + ENTRY + size) }
    const list = tables.get(table)
    if (list) list.push(entry); else tables.set(table, [entry])
    at += ENTRY + size
  }
  return tables
}

function value(reader: Reader, field: DbdField): number | string {
  if (field.type === 'string' || field.type === 'locstring') return reader.cstring()
  if (field.type === 'float') return reader.f32()
  switch (field.size > 0 ? field.size : 32) {
    case 8: return field.signed ? reader.i8() : reader.u8()
    case 16: return field.signed ? reader.i16() : reader.u16()
    case 32: return field.signed ? reader.i32() : reader.u32()
    default: return Number(field.signed ? reader.i64() : reader.u64())
  }
}

/**
 * One hotfix row in the table's shape, or null when the bytes don't fit the definition. Rows hold every inline field in
 * order with strings null-terminated, then any relation the database file keeps outside its records
 */
export function readHotfixRow(entry: HotfixEntry, fields: DbdField[]): Row | null {
  try {
    const reader = new Reader(entry.data)
    const row: Row = {}
    const field = (definition: DbdField) => {
      if (definition.arrayLength > 0) row[definition.name] = Array.from({ length: definition.arrayLength }, () => value(reader, definition)) as number[] | string[]
      else row[definition.name] = value(reader, definition)
    }
    for (const definition of fields) {
      if (definition.id && !definition.inline) row[definition.name] = entry.recordId
      else if (definition.inline) field(definition)
    }
    for (const definition of fields) if (!definition.inline && definition.relation) field(definition)
    return reader.offset === entry.data.length ? row : null
  } catch {
    return null
  }
}

/** A table with its hotfixes applied in push order: changed rows replace the shipped ones, removed rows are dropped */
export function applyHotfixes(rows: Map<number, Row>, entries: HotfixEntry[] | undefined, fields: DbdField[]): Map<number, Row> {
  if (!entries?.length) return rows
  const out = new Map(rows)
  for (const entry of [...entries].sort((a, b) => a.pushId - b.pushId)) {
    if (entry.status === 'removed') { out.delete(entry.recordId); continue }
    if (entry.status !== 'valid' || !entry.data.length) continue
    const row = readHotfixRow(entry, fields)
    if (row) out.set(entry.recordId, row)
  }
  return out
}
