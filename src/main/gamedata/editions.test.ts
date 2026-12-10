import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { EditionGameData, editionDirectory } from './editions'
import { readInstall } from './install'
import type { GameDataStatus } from '../../shared/gamedata'

const folders: string[] = []
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }) })

const empty: GameDataStatus = { state: 'no-install', install: null, indexedVersion: null, itemCount: 0, progress: null, error: null }

/** A stand-in worker that records its calls and answers configure like the engine does */
function fakeFactory() {
  const created: Array<{ directory: string; calls: Array<[string, unknown[]]> }> = []
  const factory = (directory: string, onStatus: (status: GameDataStatus) => void) => {
    const entry = { directory, calls: [] as Array<[string, unknown[]]> }
    created.push(entry)
    let status = empty
    return {
      get currentStatus() { return status },
      async call(method: string, ...args: unknown[]) {
        entry.calls.push([method, args])
        if (method === 'configure') {
          const edition = args[1] as 'retail' | 'forever'
          status = { ...empty, state: 'ready', install: { root: (args[0] as string | null) ?? 'C:/WoW', version: edition === 'forever' ? '1.60.1.71346' : '12.1.7.71319', edition } }
          onStatus(status)
        }
        return method === 'configure' ? status : null
      },
      async close() {},
    }
  }
  return { created, factory: factory as never }
}

describe('edition game data', () => {
  it('keeps each edition index in its own folder', () => {
    expect(editionDirectory('C:/data/gamedata', 'retail')).toBe('C:/data/gamedata')
    expect(editionDirectory('C:/data/gamedata', 'forever')).toBe(path.join('C:/data/gamedata', 'forever'))
  })
  it('routes calls to the active edition and reopens the known folder for the other', async () => {
    const { created, factory } = fakeFactory()
    const statuses: GameDataStatus[] = []
    const data = new EditionGameData('C:/data/gamedata', status => statuses.push(status), factory)
    await data.call('configure', 'D:/Games/World of Warcraft')
    expect(created.map(entry => entry.directory)).toEqual(['C:/data/gamedata'])
    expect(created[0]!.calls[0]).toEqual(['configure', ['D:/Games/World of Warcraft', 'retail']])
    const forever = await data.setEdition('forever')
    expect(forever.install?.edition).toBe('forever')
    expect(created[1]!.directory).toBe(path.join('C:/data/gamedata', 'forever'))
    expect(created[1]!.calls[0]).toEqual(['configure', ['D:/Games/World of Warcraft', 'forever']])
    await data.call('search', { text: 'sword' } as never)
    expect(created[1]!.calls.at(-1)![0]).toBe('search')
    expect(created[0]!.calls.some(([method]) => method === 'search')).toBe(false)
    expect(data.currentStatus.install?.version).toBe('1.60.1.71346')
    expect(statuses.at(-1)?.install?.edition).toBe('forever')
    // Switching back reuses the Retail worker without opening it again
    await data.setEdition('retail')
    expect(created).toHaveLength(2)
    expect(created[0]!.calls.filter(([method]) => method === 'configure')).toHaveLength(1)
  })
  it('only reports status from the edition being shown', async () => {
    const { factory } = fakeFactory()
    const statuses: GameDataStatus[] = []
    const data = new EditionGameData('C:/g', status => statuses.push(status), factory)
    data.select('forever')
    await data.client('retail').call('configure', null, 'retail')
    expect(statuses).toHaveLength(0)
  })
})

describe('install editions', () => {
  function install(rows: Array<[string, string]>) {
    const root = mkdtempSync(path.join(tmpdir(), 'wow-editions-')); folders.push(root)
    mkdirSync(path.join(root, 'Data', 'data'), { recursive: true })
    const header = 'Branch!STRING:0|Active!DEC:1|Build Key!HEX:16|CDN Key!HEX:16|Version!STRING:0|Product!STRING:0'
    writeFileSync(path.join(root, '.build.info'), [header, ...rows.map(([product, version]) => `us|1|${product}key|${product}cdn|${version}|${product}`)].join('\n'))
    return root
  }
  it('reads Retail and Forever from one folder', async () => {
    const root = install([['wow', '12.1.7.71319'], ['wowf', '1.60.1.71346']])
    const retail = await readInstall(root)
    expect(retail?.edition).toBe('retail')
    expect(retail?.retail).toBe(path.join(root, '_retail_'))
    expect(retail?.build.version).toBe('12.1.7.71319')
    expect(retail?.editions).toEqual(['retail', 'forever'])
    const forever = await readInstall(path.join(root, '_forever_'), 'forever')
    expect(forever?.retail).toBe(path.join(root, '_forever_'))
    expect(forever?.build.product).toBe('wowf')
    expect(forever?.build.version).toBe('1.60.1.71346')
  })
  it('reports an edition the folder lacks as not found', async () => {
    const root = install([['wow', '12.1.7.71319']])
    expect(await readInstall(root, 'forever')).toBeNull()
    expect((await readInstall(root))?.editions).toEqual(['retail'])
  })
})
