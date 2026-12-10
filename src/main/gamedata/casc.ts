/*
 * Read-only reader for a local Retail CASC installation
 * Byte layouts follow wow.export (https://github.com/Kruithne/wow.export, MIT, Kruithne and Marlamin)
 * Files are read on demand and never copied or redistributed
 */
import { open, readdir, readFile, type FileHandle } from 'node:fs/promises'
import path from 'node:path'
import { inflateSync } from 'node:zlib'
import { Reader } from './binary'
import type { WowInstall } from './install'

const LOCALE_ENUS = 0x2
const CONTENT_LOW_VIOLENCE = 0x80
const CONTENT_NO_NAME_HASH = 0x10000000
const LOCAL_HEADER = 0x1e

type IndexFile = { entries: Buffer; count: number }
type DataLocation = { archive: number; offset: number; size: number }

function parseConfig(text: string) {
  const config: Record<string, string> = {}
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^([^#=\s][^=]*?)\s*=\s*(.*)$/)
    if (match) config[match[1]!] = match[2]!
  }
  return config
}

export class EncryptedGameAssetError extends Error {
  constructor() { super('This 3D preview is unavailable because the game asset is encrypted') }
}

/** Decryption keys by the 8-byte key name an encrypted BLTE block carries, as hex in the block's byte order */
export type TactKeys = Map<string, Buffer>

const rotl = (value: number, shift: number) => (value << shift) | (value >>> (32 - shift))
/** Salsa20 with a 16-byte key, the cipher encrypted BLTE blocks use; encrypting and decrypting are the same XOR */
export function salsa20(key: Buffer, nonce: Buffer, data: Buffer): Buffer {
  const k = (at: number) => key.readUInt32LE(at % 16)
  const state = new Uint32Array([0x61707865, k(0), k(4), k(8), k(12), 0x3120646e, nonce.readUInt32LE(0), nonce.readUInt32LE(4), 0, 0, 0x79622d36, k(16), k(20), k(24), k(28), 0x6b206574])
  const out = Buffer.alloc(data.length)
  const x = new Uint32Array(16)
  const stream = Buffer.alloc(64)
  for (let at = 0; at < data.length; at += 64) {
    x.set(state)
    for (let round = 0; round < 10; round++) {
      const quarter = (a: number, b: number, c: number, d: number) => { x[b]! ^= rotl(x[a]! + x[d]!, 7); x[c]! ^= rotl(x[b]! + x[a]!, 9); x[d]! ^= rotl(x[c]! + x[b]!, 13); x[a]! ^= rotl(x[d]! + x[c]!, 18) }
      quarter(0, 4, 8, 12); quarter(5, 9, 13, 1); quarter(10, 14, 2, 6); quarter(15, 3, 7, 11)
      quarter(0, 1, 2, 3); quarter(5, 6, 7, 4); quarter(10, 11, 8, 9); quarter(15, 12, 13, 14)
    }
    for (let i = 0; i < 16; i++) stream.writeUInt32LE((x[i]! + state[i]!) >>> 0, i * 4)
    for (let i = 0; i < 64 && at + i < data.length; i++) out[at + i] = data[at + i]! ^ stream[i]!
    if (++state[8]! === 0) state[9]!++
  }
  return out
}

/** An encrypted block's contents, still in its inner mode, or null without its key */
function decryptBlock(body: Buffer, index: number, keys: TactKeys | undefined): Buffer | null {
  if (!keys?.size) return null
  try { return decrypt(body, index, keys) } catch { return null }
}

function decrypt(body: Buffer, index: number, keys: TactKeys): Buffer | null {
  const reader = new Reader(body)
  const name = reader.hex(reader.u8())
  const iv = Buffer.alloc(8)
  reader.bytes(reader.u8()).copy(iv)
  const type = String.fromCharCode(reader.u8())
  const key = keys.get(name)
  if (!key || type !== 'S') return null
  // Each block's nonce is the file's IV with the block's index mixed into its first four bytes
  for (let shift = 0; shift < 4; shift++) iv[shift]! ^= (index >>> (shift * 8)) & 0xff
  return salsa20(key, iv, body.subarray(reader.offset))
}

/** Preserve offsets in partially readable tables, but report encryption for assets that require intact bytes */
export function decodeBlte(input: Buffer, requireReadable = false, keys?: TactKeys): Buffer {
  const reader = new Reader(input)
  if (reader.u32be() !== 0x424c5445) throw new Error('Game file is not BLTE encoded')
  const headerSize = reader.i32be()
  const blocks: Array<{ compressed: number; decompressed: number }> = []
  if (headerSize > 0) {
    const flags = reader.u8()
    const count = (reader.u8() << 16) | (reader.u8() << 8) | reader.u8()
    if (flags !== 0x0f || count === 0) throw new Error('Unsupported BLTE block table')
    for (let i = 0; i < count; i++) { const compressed = reader.i32be(); const decompressed = reader.i32be(); reader.skip(16); blocks.push({ compressed, decompressed }) }
    reader.seek(headerSize)
  } else blocks.push({ compressed: input.length - 8, decompressed: input.length - 9 })
  const parts: Buffer[] = []
  for (const [index, block] of blocks.entries()) {
    let data = reader.bytes(block.compressed)
    if (data[0] === 0x45) data = decryptBlock(data.subarray(1), index, keys) ?? data
    const mode = data[0]
    const body = data.subarray(1)
    if (mode === 0x4e) parts.push(body)
    else if (mode === 0x5a) parts.push(inflateSync(body))
    else if (mode === 0x45) {
      if (requireReadable) throw new EncryptedGameAssetError()
      parts.push(Buffer.alloc(Math.max(0, block.decompressed)))
    }
    else throw new Error(`Unsupported BLTE block mode ${mode}`)
  }
  return parts.length === 1 ? parts[0]! : Buffer.concat(parts)
}

export class LocalCasc {
  private indexes: IndexFile[] = []
  private handles = new Map<number, Promise<FileHandle>>()
  private encoding!: { data: Buffer; pageSize: number; pagesStart: number; pageKeys: Buffer[]; ckeySize: number; ekeySize: number }
  private rootIds!: Int32Array
  private rootKeys!: Int32Array
  private root!: Buffer

  private constructor(readonly install: WowInstall) {}
  get version() { return this.install.build.version }
  get build() { return this.install.build.build }

  static async open(install: WowInstall) {
    const casc = new LocalCasc(install)
    await casc.loadIndexes()
    const config = parseConfig(await readFile(casc.configPath(install.build.buildKey), 'utf8'))
    const encodingKeys = config.encoding?.split(' ') ?? []
    if (encodingKeys.length < 2 || !config.root) throw new Error('This game build is missing its encoding or root configuration')
    casc.loadEncoding(decodeBlte(await casc.readEncoded(encodingKeys[1]!)))
    const rootEncoding = casc.encodingKeyFor(config.root)
    if (!rootEncoding) throw new Error('The game root file could not be located')
    casc.loadRoot(decodeBlte(await casc.readEncoded(rootEncoding)))
    return casc
  }

  private dataDir() { return path.join(this.install.root, 'Data') }
  private configPath(key: string) { return path.join(this.dataDir(), 'config', key.slice(0, 2), key.slice(2, 4), key) }

  /** Only the newest journal version of each of the 16 buckets is current */
  private async loadIndexes() {
    const dir = path.join(this.dataDir(), 'data')
    const latest = new Map<string, string>()
    for (const name of await readdir(dir)) {
      const match = name.match(/^([0-9a-f]{2})([0-9a-f]{8})\.idx$/i)
      if (!match) continue
      const current = latest.get(match[1]!.toLowerCase())
      if (!current || current < name.toLowerCase()) latest.set(match[1]!.toLowerCase(), name.toLowerCase())
    }
    for (const name of latest.values()) {
      const reader = new Reader(await readFile(path.join(dir, name)))
      const headerHashSize = reader.i32()
      reader.seek((8 + headerHashSize + 0x0f) & 0xfffffff0)
      const dataLength = reader.i32()
      reader.skip(4)
      const count = Math.floor(dataLength / 18)
      const entries = Buffer.from(reader.bytes(count * 18))
      let sorted = true
      for (let i = 1; i < count && sorted; i++) if (Buffer.compare(entries.subarray((i - 1) * 18, (i - 1) * 18 + 9), entries.subarray(i * 18, i * 18 + 9)) > 0) sorted = false
      if (!sorted) {
        const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => Buffer.compare(entries.subarray(a * 18, a * 18 + 9), entries.subarray(b * 18, b * 18 + 9)))
        this.indexes.push({ entries: Buffer.concat(order.map(i => entries.subarray(i * 18, i * 18 + 18))), count })
      } else this.indexes.push({ entries, count })
    }
    if (!this.indexes.length) throw new Error('No local game data indexes were found')
  }

  private locate(encodingKey: string): DataLocation | null {
    const key = Buffer.from(encodingKey.slice(0, 18), 'hex')
    for (const index of this.indexes) {
      let low = 0, high = index.count - 1
      while (low <= high) {
        const mid = (low + high) >> 1
        const at = mid * 18
        const compare = Buffer.compare(index.entries.subarray(at, at + 9), key)
        if (compare === 0) {
          const high8 = index.entries.readUInt8(at + 9)
          const low32 = index.entries.readUInt32BE(at + 10)
          return { archive: (high8 << 2) | (low32 >>> 30), offset: low32 & 0x3fffffff, size: index.entries.readUInt32LE(at + 14) }
        }
        if (compare < 0) low = mid + 1; else high = mid - 1
      }
    }
    return null
  }

  private handle(archive: number) {
    let handle = this.handles.get(archive)
    if (!handle) { handle = open(path.join(this.dataDir(), 'data', `data.${String(archive).padStart(3, '0')}`), 'r'); this.handles.set(archive, handle) }
    return handle
  }

  private async readEncoded(encodingKey: string) {
    const location = this.locate(encodingKey)
    if (!location) throw new Error('This file is not stored in the local game data')
    const handle = await this.handle(location.archive)
    const buffer = Buffer.alloc(location.size - LOCAL_HEADER)
    await handle.read(buffer, 0, buffer.length, location.offset + LOCAL_HEADER)
    return buffer
  }

  /** Keeps encoding pages in memory and binary-searches them instead of expanding millions of keys */
  private loadEncoding(data: Buffer) {
    const reader = new Reader(data)
    if (reader.u16be() !== 0x454e) throw new Error('Invalid encoding table')
    reader.skip(1)
    const ckeySize = reader.u8(), ekeySize = reader.u8()
    const pageSize = reader.u16be() * 1024
    reader.skip(2)
    const pageCount = reader.u32be()
    reader.skip(5)
    const specSize = reader.u32be()
    reader.skip(specSize)
    const pageKeys: Buffer[] = []
    for (let i = 0; i < pageCount; i++) { pageKeys.push(reader.bytes(ckeySize)); reader.skip(16) }
    this.encoding = { data, pageSize, pagesStart: reader.offset, pageKeys, ckeySize, ekeySize }
  }

  encodingKeyFor(contentKey: string): string | null {
    const { data, pageSize, pagesStart, pageKeys, ckeySize, ekeySize } = this.encoding
    const key = Buffer.from(contentKey, 'hex')
    let low = 0, high = pageKeys.length - 1, page = -1
    while (low <= high) { const mid = (low + high) >> 1; if (Buffer.compare(pageKeys[mid]!, key) <= 0) { page = mid; low = mid + 1 } else high = mid - 1 }
    if (page < 0) return null
    const reader = new Reader(data).seek(pagesStart + page * pageSize)
    const end = reader.offset + pageSize
    while (reader.offset < end) {
      const count = reader.u8()
      if (count === 0) break
      reader.skip(5)
      const ckey = reader.bytes(ckeySize)
      const ekey = reader.hex(ekeySize)
      reader.skip(ekeySize * (count - 1))
      if (ckey.equals(key)) return ekey
    }
    return null
  }

  /** Builds a sorted FileDataID table for enUS, non-low-violence entries pointing into the root buffer */
  private loadRoot(data: Buffer) {
    const reader = new Reader(data)
    if (reader.u32() !== 0x4d465354) throw new Error('Unsupported root format')
    let headerSize = reader.u32()
    let version = reader.u32()
    let total: number, named: number
    if (headerSize !== 0x18) { total = headerSize; named = version; version = 0; headerSize = 12 } else { total = reader.u32(); named = reader.u32() }
    reader.seek(headerSize)
    const allowNameless = total !== named
    const ids: number[] = []
    const keys: number[] = []
    while (reader.remaining > 0) {
      const count = reader.u32()
      let locale: number, content: number
      if (version === 2) { locale = reader.u32(); const a = reader.u32(), b = reader.u32(), c = reader.u8(); content = a | b | (c << 17) } else { content = reader.u32(); locale = reader.u32() }
      const include = (locale & LOCALE_ENUS) !== 0 && (content & CONTENT_LOW_VIOLENCE) === 0
      const blockIds = new Int32Array(count)
      let id = 0
      for (let i = 0; i < count; i++) { const next = id + reader.i32(); blockIds[i] = next; id = next + 1 }
      const keyStart = reader.offset
      reader.skip(16 * count)
      if (!(allowNameless && (content & CONTENT_NO_NAME_HASH))) reader.skip(8 * count)
      if (include) for (let i = 0; i < count; i++) { ids.push(blockIds[i]!); keys.push(keyStart + i * 16) }
    }
    const order = Array.from({ length: ids.length }, (_, i) => i).sort((a, b) => ids[a]! - ids[b]! || a - b)
    const sortedIds: number[] = [], sortedKeys: number[] = []
    for (const i of order) if (sortedIds.at(-1) !== ids[i]) { sortedIds.push(ids[i]!); sortedKeys.push(keys[i]!) }
    this.rootIds = Int32Array.from(sortedIds)
    this.rootKeys = Int32Array.from(sortedKeys)
    this.root = data
  }

  private contentKeyFor(fileDataId: number) {
    let low = 0, high = this.rootIds.length - 1
    while (low <= high) {
      const mid = (low + high) >> 1
      const value = this.rootIds[mid]!
      if (value === fileDataId) return this.root.toString('hex', this.rootKeys[mid]!, this.rootKeys[mid]! + 16)
      if (value < fileDataId) low = mid + 1; else high = mid - 1
    }
    return null
  }

  /**
   * Another build in the same data folder that a file is read from when this build's copy is not on disk. WoW: Forever
   * shares Retail's data folder, and the launcher streams Forever's copies of old models and textures on demand, while
   * Retail's copies are already there
   */
  fallback: LocalCasc | null = null

  /** Keys for encrypted files, such as content Blizzard ships ahead of its release; without one those files read as zeros */
  keys: TactKeys = new Map()

  /** The encoding key Blizzard's CDN serves this build's copy of a file by, or null when the build has no such file */
  encodingKeyOf(fileDataId: number): string | null { const ckey = this.contentKeyFor(fileDataId); return ckey ? this.encodingKeyFor(ckey) : null }

  /** Whether this build's own copy of a file is on disk, rather than only listed for the launcher to stream */
  stored(fileDataId: number): boolean { const ekey = this.encodingKeyOf(fileDataId); return !!ekey && !!this.locate(ekey) }

  has(fileDataId: number): boolean { const ckey = this.contentKeyFor(fileDataId); return (!!ckey && !!this.encodingKeyFor(ckey)) || !!this.fallback?.has(fileDataId) }

  /** A file by id; `ownOnly` skips the fallback build, for game tables whose layout belongs to this build */
  async file(fileDataId: number, requireReadable = false, ownOnly = false): Promise<Buffer> {
    try { return await this.ownFile(fileDataId, requireReadable) } catch (error) {
      if (ownOnly || !this.fallback || error instanceof EncryptedGameAssetError) throw error
      return this.fallback.file(fileDataId, requireReadable).catch(() => { throw error })
    }
  }

  private async ownFile(fileDataId: number, requireReadable: boolean): Promise<Buffer> {
    const ckey = this.contentKeyFor(fileDataId)
    if (!ckey) throw new Error(`Game file ${fileDataId} is not part of this build`)
    const ekey = this.encodingKeyFor(ckey)
    if (!ekey) throw new Error(`Game file ${fileDataId} has no encoding entry`)
    return decodeBlte(await this.readEncoded(ekey), requireReadable, this.keys)
  }

  async close() {
    await this.fallback?.close()
    this.fallback = null
    const handles = [...this.handles.values()]
    this.handles.clear()
    await Promise.all(handles.map(async handle => (await handle).close().catch(() => {})))
  }
}
