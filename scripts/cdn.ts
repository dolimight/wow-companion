/**
 * Reads game files a build lists but the launcher has not streamed to disk, from Blizzard's CDN. The data folder keeps
 * the CDN's archive indexes under Data/indices, which say which archive holds each encoded file and where, so one ranged
 * request fetches just that file. Scripts only: the app reads the files on disk
 */
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { decodeBlte } from '../src/main/gamedata/casc'

/** The CDN hosts and path the launcher downloads a product from, read from the install's .build.info */
export async function cdnOf(root: string, product: string): Promise<{ hosts: string[]; path: string } | null> {
  const lines = (await readFile(join(root, '.build.info'), 'utf8')).split(/\r?\n/).filter(Boolean)
  const header = lines.shift()?.split('|').map(column => column.split('!')[0]!) ?? []
  for (const line of lines) {
    const row = Object.fromEntries(header.map((name, index) => [name, line.split('|')[index] ?? '']))
    if (row.Product === product && row.Active === '1' && row['CDN Hosts'] && row['CDN Path']) return { hosts: row['CDN Hosts'].split(' ').filter(Boolean), path: row['CDN Path'] }
  }
  return null
}

export type CdnLocation = { archive: string; offset: number; size: number }

const FOOTER = 28
const BLOCK = 4096

/** Finds each wanted encoding key in the archive indexes; keys in none are loose files on the CDN */
export async function locateOnCdn(dataDir: string, wanted: string[]): Promise<Map<string, CdnLocation>> {
  const keys = new Set(wanted.map(key => key.toLowerCase()))
  const found = new Map<string, CdnLocation>()
  const folder = join(dataDir, 'indices')
  for (const file of (await readdir(folder)).filter(name => /^[0-9a-f]{32}\.index$/.test(name))) {
    if (found.size === keys.size) break
    const data = await readFile(join(folder, file))
    if (data.length < FOOTER) continue
    const footer = data.subarray(data.length - FOOTER)
    const [blockKb, offsetBytes, sizeBytes, keyBytes] = [footer[11]!, footer[12]!, footer[13]!, footer[14]!]
    // Archive groups point into other archives with wider offsets; the plain archive indexes cover the same files
    if (blockKb !== 4 || offsetBytes !== 4 || sizeBytes !== 4 || keyBytes !== 16) continue
    const entry = keyBytes + sizeBytes + offsetBytes
    const blocks = Math.floor((data.length - FOOTER) / (BLOCK + keyBytes + 8))
    for (let block = 0; block < blocks; block++) {
      for (let at = block * BLOCK; at + entry <= (block + 1) * BLOCK; at += entry) {
        const key = data.toString('hex', at, at + keyBytes)
        if (/^0+$/.test(key)) break
        if (keys.has(key) && !found.has(key)) found.set(key, { archive: file.slice(0, 32), size: data.readUInt32BE(at + keyBytes), offset: data.readUInt32BE(at + keyBytes + sizeBytes) })
      }
    }
  }
  return found
}

/** One encoded file from the CDN, decoded; `hosts` and `path` are the build's CDN Hosts and CDN Path from .build.info */
export async function cdnFile(hosts: string[], path: string, encodingKey: string, location: CdnLocation | undefined): Promise<Buffer> {
  const name = location?.archive ?? encodingKey
  let last: unknown = null
  for (const host of hosts) {
    try {
      const response = await fetch(`http://${host}/${path}/data/${name.slice(0, 2)}/${name.slice(2, 4)}/${name}`, location ? { headers: { Range: `bytes=${location.offset}-${location.offset + location.size - 1}` } } : {})
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return decodeBlte(Buffer.from(await response.arrayBuffer()), true)
    } catch (error) { last = error }
  }
  throw new Error(`Game file ${encodingKey} could not be fetched from the CDN (${(last as Error)?.message ?? 'no hosts'})`)
}
