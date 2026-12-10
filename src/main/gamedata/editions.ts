import path from 'node:path'
import { GameDataClient, type GameDataArgs, type GameDataMethod, type GameDataResult } from './client'
import type { Edition } from './install'
import type { GameDataStatus } from '../../shared/gamedata'

/** What the rest of the main process needs from game data, whichever edition is active */
export type GameData = {
  readonly currentStatus: GameDataStatus
  call<K extends GameDataMethod>(method: K, ...args: GameDataArgs<K>): Promise<GameDataResult<K>>
  close(): Promise<void>
}

/** Each edition's index lives in its own folder so building one never removes the other's */
export function editionDirectory(base: string, edition: Edition) {
  return edition === 'retail' ? base : path.join(base, edition)
}

type ClientFactory = (directory: string, onStatus: (status: GameDataStatus) => void) => Pick<GameDataClient, 'currentStatus' | 'call' | 'close'>

/**
 * Keeps one game data worker per edition and routes calls to the active one. Workers start on first use, and a newly
 * started edition reads the same World of Warcraft folder the other edition already found
 */
export class EditionGameData implements GameData {
  private clients = new Map<Edition, ReturnType<ClientFactory>>()
  private edition: Edition = 'retail'
  private root: string | null = null
  private configuring = new Map<Edition, Promise<GameDataStatus>>()

  constructor(
    private readonly base: string,
    private readonly onStatus: (status: GameDataStatus) => void,
    private readonly factory: ClientFactory = (directory, onStatus) => new GameDataClient(directory, onStatus),
  ) {}

  get active() { return this.edition }
  get currentStatus() { return this.client(this.edition).currentStatus }

  client(edition: Edition) {
    let client = this.clients.get(edition)
    if (!client) {
      client = this.factory(editionDirectory(this.base, edition), status => { if (edition === this.edition) this.onStatus(status) })
      this.clients.set(edition, client)
    }
    return client
  }

  /** Picks the starting edition before anything opens, so startup reopens the saved folder for that edition */
  select(edition: Edition) { this.edition = edition }

  /** Switches the active edition and opens its data from the known folder when it has not been opened yet */
  async setEdition(edition: Edition) {
    this.edition = edition
    const status = this.client(edition).currentStatus
    if (status.state === 'no-install' && !this.configuring.has(edition)) {
      const opening = this.configureEdition(edition, this.root).finally(() => this.configuring.delete(edition))
      this.configuring.set(edition, opening)
      await opening.catch(() => null)
    } else await this.configuring.get(edition)?.catch(() => null)
    this.onStatus(this.client(edition).currentStatus)
    return this.client(edition).currentStatus
  }

  private async configureEdition(edition: Edition, candidate: string | null) {
    const result = await this.client(edition).call('configure', candidate, edition)
    if (result.install) this.root = result.install.root
    // An edition the folder holds but never indexed builds in the background, like the first Retail run
    if (result.state === 'not-indexed') void this.client(edition).call('ensureIndex', false).catch(() => {})
    return result
  }

  call<K extends GameDataMethod>(method: K, ...args: GameDataArgs<K>): Promise<GameDataResult<K>> {
    if (method === 'configure') {
      const [candidate] = args as GameDataArgs<'configure'>
      return this.client(this.edition).call('configure', candidate, this.edition).then(result => {
        if (result.install) this.root = result.install.root
        return result
      }) as Promise<GameDataResult<K>>
    }
    return this.client(this.edition).call(method, ...args)
  }

  async close() { await Promise.all([...this.clients.values()].map(client => client.close())) }
}
