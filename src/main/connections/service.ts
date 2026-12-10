import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import type { DatabaseClient } from '../database'
import type { GameData } from '../gamedata/editions'
import { readInstall, type Edition, type WowInstall } from '../gamedata/install'
import type { SecretStore } from '../secrets'
import { addonStatus, installAddon, removeAddon, savedVariableFiles, type AddonStatus } from './addon'
import { REDIRECT_URI, waitForAuthorizationCode } from './oauth-loopback'
import { authorizeUrl, BlizzardApi, BlizzardError, blizzardRegions, fetchAccountCharacters, fetchBlizzardProfile, surnameFromPath, fetchCollectedAppearances, fetchRealms, realmSlug, requestToken, userInfo, type AccountCharacter, type BlizzardCredentials, type BlizzardProfile, type BlizzardRegion } from '../providers/blizzard'
import type { Character } from '../../shared/domain'
import type { GameDataStatus } from '../../shared/gamedata'

export type ConnectionsStatus = {
  gameData: GameDataStatus
  addon: AddonStatus | null
  blizzard: { configured: boolean; region: BlizzardRegion | null; clientIdHint: string | null; persistent: boolean }
  battlenet: { signedIn: boolean; battletag: string | null; expiresAt: string | null }
  redirectUri: string
  addonWatching: string | null
}

const credentialsSchema = z.object({ clientId: z.string().trim().min(16).max(100).regex(/^[A-Za-z0-9]+$/, 'A Client ID uses only letters and numbers'), clientSecret: z.string().trim().min(16).max(100).regex(/^[A-Za-z0-9]+$/, 'A Client Secret uses only letters and numbers'), region: z.enum(blizzardRegions) })
const sessionSchema = z.object({ accessToken: z.string(), expiresAt: z.number(), battletag: z.string().nullable(), region: z.enum(blizzardRegions) })
const RENDER_HOSTS = new Set(['render.worldofwarcraft.com', 'render-us.worldofwarcraft.com', 'render-eu.worldofwarcraft.com', 'render-kr.worldofwarcraft.com', 'render-tw.worldofwarcraft.com'])

export type ConnectionsOptions = {
  db: DatabaseClient
  gameData: GameData
  secrets: SecretStore
  addonDir: string
  assetsDir: string
  changed(characterId?: string): Promise<void>
  /** Each edition reads its own SavedVariables file; the edition defaults to the one the app is showing */
  setWatchPath(path: string | null, edition?: Edition): Promise<void>
  watchedPath(edition?: Edition): string | null
}

export function createConnections(options: ConnectionsOptions) {
  const { db, gameData, secrets } = options
  let api: BlizzardApi | null = null
  let pendingSignIn: { state: string; cancel(): void; code: Promise<string>; credentials: BlizzardCredentials } | null = null
  const realmCache = new Map<BlizzardRegion, string[]>()

  async function credentials(): Promise<BlizzardCredentials | null> {
    const raw = await secrets.get('blizzard-client')
    if (!raw) return null
    try { return credentialsSchema.parse(JSON.parse(raw)) } catch { return null }
  }
  async function blizzard() {
    const value = await credentials()
    if (!value) throw new Error('Connect Blizzard data in Settings first')
    if (!api || api.credentials.clientId !== value.clientId || api.credentials.clientSecret !== value.clientSecret || api.credentials.region !== value.region) api = new BlizzardApi(value)
    return api
  }
  async function session() {
    const raw = await secrets.get('battlenet-session')
    if (!raw) return null
    try { const value = sessionSchema.parse(JSON.parse(raw)); return value.expiresAt > Date.now() + 60_000 ? value : null } catch { return null }
  }
  async function install() {
    const status = gameData.currentStatus
    return status.install ? readInstall(status.install.root, status.install.edition ?? 'retail') : null
  }
  /** Every edition the World of Warcraft folder holds whose client folder exists, so the addon reaches both games */
  async function editionInstalls(): Promise<WowInstall[]> {
    const found = await install()
    if (!found) return []
    const result: WowInstall[] = []
    for (const edition of found.editions) {
      const entry = edition === found.edition ? found : await readInstall(found.root, edition)
      if (entry && await stat(entry.retail).then(info => info.isDirectory(), () => false)) result.push(entry)
    }
    return result
  }

  async function status(): Promise<ConnectionsStatus> {
    const found = await install()
    const value = await credentials()
    const signed = await session()
    return {
      gameData: gameData.currentStatus,
      addon: found ? await addonStatus(options.addonDir, found.retail).catch(() => null) : null,
      blizzard: { configured: !!value, region: value?.region ?? null, clientIdHint: value ? `…${value.clientId.slice(-4)}` : null, persistent: secrets.persistent },
      battlenet: { signedIn: !!signed, battletag: signed?.battletag ?? null, expiresAt: signed ? new Date(signed.expiresAt).toISOString() : null },
      redirectUri: REDIRECT_URI,
      addonWatching: options.watchedPath(found?.edition) ? path.basename(path.dirname(path.dirname(options.watchedPath(found?.edition)!))) : null,
    }
  }

  /** Detects (or re-reads) the install, remembers it, and prepares item data in the background */
  async function useInstallPath(candidate: string | null) {
    const result = await gameData.call('configure', candidate)
    if (result.install) await db.call('setSettings', { wowInstallPath: result.install.root })
    else if (candidate) throw new Error('That folder does not contain World of Warcraft')
    if (result.state === 'not-indexed') void gameData.call('ensureIndex', false).catch(() => {})
    await options.changed()
    return result
  }

  /** Renders are copied locally so the roster works offline and the page never loads remote images */
  async function cacheRenders(characterId: string, renders: BlizzardProfile['renders']): Promise<Character['renders']> {
    const dir = path.join(options.assetsDir, 'renders')
    await mkdir(dir, { recursive: true })
    for (const name of await readdir(dir)) if (name.startsWith(`${characterId}-`)) await rm(path.join(dir, name), { force: true }).catch(() => {})
    const result: NonNullable<Character['renders']> = { main: null, inset: null, avatar: null, observedAt: new Date().toISOString() }
    for (const key of ['main', 'inset', 'avatar'] as const) {
      const url = renders[key]
      if (!url) continue
      try {
        const parsed = new URL(url)
        if (parsed.protocol !== 'https:' || !RENDER_HOSTS.has(parsed.hostname)) continue
        const response = await fetch(parsed, { redirect: 'error', signal: AbortSignal.timeout(15_000) })
        const type = response.headers.get('content-type') ?? ''
        if (!response.ok || !/^image\/(png|jpeg|webp)$/.test(type)) continue
        const data = Buffer.from(await response.arrayBuffer())
        if (data.length > 6 * 1024 * 1024) continue
        const file = `${characterId}-${key}-${randomUUID().slice(0, 8)}.${type.endsWith('png') ? 'png' : type.endsWith('webp') ? 'webp' : 'jpg'}`
        await writeFile(path.join(dir, file), data)
        result[key] = `wow-asset://renders/${file}`
      } catch { /* a missing render keeps the initial avatar */ }
    }
    return result
  }

  async function applyProfile(characterId: string, profile: BlizzardProfile, collected: number[] | null) {
    const renders = await cacheRenders(characterId, profile.renders)
    const character = await db.call('applyBlizzardProfile', characterId, { ...profile, renders, collectedAppearanceIds: collected })
    await options.changed(characterId)
    return character
  }

  async function collectedForAccount(region: BlizzardRegion) {
    const signed = await session()
    if (!signed || signed.region !== region) return null
    return fetchCollectedAppearances(await blizzard(), signed.accessToken, region)
  }

  async function refreshCharacter(characterId: string) {
    const character = await db.call('getCharacter', characterId)
    if (!character) throw new Error('Character was not found')
    if (character.demo) throw new Error('Demo characters use fictional data and cannot refresh from live providers')
    const region = character.region.toLowerCase() as BlizzardRegion
    if (!blizzardRegions.includes(region)) throw new Error('Blizzard data is not available for this region')
    if (character.edition === 'forever' && !character.surname) throw new Error('Blizzard finds WoW: Forever characters by name and surname. Log in once with the addon, or add the character with its surname')
    const profile = await fetchBlizzardProfile(await blizzard(), { region, realm: character.realm, name: character.name, surname: character.surname, edition: character.edition }).catch(error => {
      if (character.edition === 'forever' && error instanceof BlizzardError && error.status === 404) throw new Error('Blizzard shares WoW: Forever characters from level 10, after you log out. The addon keeps this character current until then')
      throw error
    })
    return applyProfile(characterId, profile, await collectedForAccount(region))
  }

  type AccountDetails = { characterId?: number | null; profilePath?: string | null; className?: string | null; raceName?: string | null; level?: number | null }
  async function addCharacter(input: { region: BlizzardRegion; realm?: string; name: string; surname?: string | null; edition?: Edition } & AccountDetails) {
    const parsed = z.object({ region: z.enum(blizzardRegions), realm: z.string().trim().max(100).default(''), name: z.string().trim().min(2).max(24), surname: z.string().trim().min(2).max(24).nullable().default(null), edition: z.enum(['retail', 'forever']).default('retail'), characterId: z.number().int().positive().nullable().default(null), profilePath: z.string().max(200).nullable().default(null), className: z.string().max(100).nullable().default(null), raceName: z.string().max(100).nullable().default(null), level: z.number().int().nonnegative().nullable().default(null) })
      .safeParse(input)
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'That character could not be read')
    const lookup = { ...parsed.data, surname: parsed.data.surname ?? surnameFromPath(parsed.data.profilePath) }
    if (lookup.edition === 'forever') return addForeverCharacter(lookup)
    if (!lookup.realm) throw new Error('Enter the realm')
    const profile = await fetchBlizzardProfile(await blizzard(), lookup)
    const ref = { provider: 'blizzard' as const, edition: lookup.edition, region: lookup.region, realmId: profile.realmSlug, characterKey: String(profile.characterId) }
    const existing = await db.call('findCharacterByRef', ref, profile.name, profile.realm)
    const character = existing ?? await db.call('addCharacter', { edition: lookup.edition, region: lookup.region, realm: profile.realm, name: profile.name, surname: lookup.surname, sourceRefs: [ref] })
    if (existing?.archived) await db.call('restoreCharacter', existing.id)
    return applyProfile(character.id, profile, await collectedForAccount(lookup.region))
  }

  /**
   * Blizzard lists every Forever character on the account but shares a profile only from level 10, after logout.
   * The account list is enough to add the character; its profile fills in once Blizzard has one
   */
  async function addForeverCharacter(lookup: { region: BlizzardRegion; name: string; surname: string | null; characterId: number | null; profilePath: string | null; className: string | null; raceName: string | null; level: number | null }) {
    let profile: BlizzardProfile | null = null
    if (lookup.surname || lookup.profilePath) {
      profile = await fetchBlizzardProfile(await blizzard(), { ...lookup, realm: 'Forever', edition: 'forever', path: lookup.profilePath }).catch(error => {
        if (error instanceof BlizzardError && error.status === 404 && lookup.characterId) return null
        throw error
      })
    } else if (!lookup.characterId) throw new Error('Enter the surname for a WoW: Forever character')
    const characterKey = String(profile?.characterId ?? lookup.characterId)
    const ref = { provider: 'blizzard' as const, edition: 'forever' as const, region: lookup.region, realmId: profile?.realmSlug ?? 'forever', characterKey }
    const existing = await db.call('findCharacterByRef', ref, profile?.name ?? lookup.name, profile?.realm ?? 'Forever')
    const character = existing ?? await db.call('addCharacter', { edition: 'forever', region: lookup.region, realm: profile?.realm ?? 'Forever', name: profile?.name ?? lookup.name, surname: lookup.surname, className: lookup.className ?? 'Unknown', raceName: lookup.raceName ?? 'Unknown', level: lookup.level, sourceRefs: [ref] })
    if (existing?.archived) await db.call('restoreCharacter', existing.id)
    if (profile) return applyProfile(character.id, profile, null)
    await options.changed(character.id)
    return character
  }

  return {
    status,
    refreshCharacter,
    addCharacter,
    async initialize() {
      const settings = await db.call('getSettings')
      // Detection runs from the setup assistant; startup only reopens a folder the user already confirmed
      if (settings.wowInstallPath) await useInstallPath(settings.wowInstallPath).catch(() => {})
    },
    detectInstall: () => useInstallPath(null),
    /** Quietly finds the game, keeps the addon current, and starts reading its saved data; failures just leave things as they were */
    async discover(allowDetect: boolean) {
      try {
        if (!gameData.currentStatus.install && allowDetect) await useInstallPath(null)
        // Retail and Forever each keep their own addon copy and saved data, so both stay current whichever is shown
        for (const found of await editionInstalls()) {
          const addon = await addonStatus(options.addonDir, found.retail).catch(() => null)
          if (addon?.state === 'update-available') await installAddon(options.addonDir, found.retail).catch(() => {})
          if (!options.watchedPath(found.edition)) {
            const files = await savedVariableFiles(found.retail)
            if (files[0]) await options.setWatchPath(files[0].file, found.edition)
          }
        }
      } catch { /* detection is best effort */ }
    },
    useInstallPath,
    async rebuildIndex() { await gameData.call('ensureIndex', true); await options.changed() },
    async installAddon() {
      const editions = await editionInstalls()
      if (!editions.length) throw new Error('Find World of Warcraft before installing the addon')
      // One addon serves both games; it goes into each edition's AddOns folder
      for (const found of editions) {
        try { await installAddon(options.addonDir, found.retail) } catch (error) {
          const code = (error as NodeJS.ErrnoException).code
          throw new Error(code === 'EPERM' || code === 'EACCES' ? 'Windows blocked writing to the World of Warcraft folder. Close the game and try again, or copy the addon folder manually' : 'The addon could not be installed')
        }
        const files = await savedVariableFiles(found.retail)
        if (files[0] && !options.watchedPath(found.edition)) await options.setWatchPath(files[0].file, found.edition)
      }
      await options.changed()
      return status()
    },
    async removeAddon() {
      const editions = await editionInstalls()
      if (!editions.length) throw new Error('Find World of Warcraft first')
      for (const found of editions) {
        try { await removeAddon(found.retail) } catch (error) {
          const code = (error as NodeJS.ErrnoException).code
          throw new Error(code === 'EPERM' || code === 'EACCES' || code === 'EBUSY' ? 'Windows blocked removing the addon. Close the game and try again' : 'The addon could not be removed')
        }
      }
      await options.changed()
      return status()
    },
    async useSavedVariables(account: string) {
      const found = await install()
      if (!found) throw new Error('Find World of Warcraft first')
      const file = (await savedVariableFiles(found.retail)).find(entry => entry.account === account)
      if (!file) throw new Error('No addon data was found for that account yet. Log in to a character with the addon enabled, then type /reload')
      await options.setWatchPath(file.file, found.edition)
      await options.changed()
    },
    async setBlizzardKey(input: unknown) {
      const value = credentialsSchema.parse(input)
      await requestToken(value, { grant_type: 'client_credentials' })
      await secrets.set('blizzard-client', JSON.stringify(value))
      api = null
      realmCache.clear()
      await options.changed()
      return status()
    },
    async clearBlizzardKey() {
      pendingSignIn?.cancel()
      await secrets.delete('blizzard-client')
      await secrets.delete('battlenet-session')
      api = null
      await options.changed()
    },
    async realms(region: BlizzardRegion) {
      if (!realmCache.has(region)) realmCache.set(region, await fetchRealms(await blizzard(), region))
      return realmCache.get(region)!
    },
    async beginSignIn() {
      const value = await credentials()
      if (!value) throw new Error('Connect Blizzard data before signing in with Battle.net')
      pendingSignIn?.cancel()
      const state = randomBytes(24).toString('hex')
      const listener = waitForAuthorizationCode(state)
      listener.code.catch(() => {})
      pendingSignIn = { state, cancel: listener.cancel, code: listener.code, credentials: value }
      return { url: authorizeUrl(value, REDIRECT_URI, state) }
    },
    async completeSignIn(): Promise<AccountCharacter[]> {
      const pending = pendingSignIn
      if (!pending) throw new Error('Start Battle.net sign-in first')
      try {
        const code = await pending.code
        const token = await requestToken(pending.credentials, { grant_type: 'authorization_code', code, redirect_uri: REDIRECT_URI })
        const info = await userInfo(token.accessToken).catch(() => ({ battletag: undefined }))
        await secrets.set('battlenet-session', JSON.stringify({ accessToken: token.accessToken, expiresAt: token.expiresAt, battletag: info.battletag ?? null, region: pending.credentials.region }))
        await options.changed()
        return fetchAccountCharacters(await blizzard(), token.accessToken, pending.credentials.region)
      } finally { if (pendingSignIn === pending) pendingSignIn = null }
    },
    cancelSignIn() { pendingSignIn?.cancel(); pendingSignIn = null },
    async accountCharacters() {
      const signed = await session()
      if (!signed) throw new Error('Sign in with Battle.net to list your characters')
      return fetchAccountCharacters(await blizzard(), signed.accessToken, signed.region, undefined, gameData.currentStatus.install?.edition ?? 'retail')
    },
    async importAccountCharacters(characters: Array<{ name: string; realm: string } & AccountDetails>) {
      const signed = await session()
      if (!signed) throw new Error('Sign in with Battle.net to import your characters')
      const imported: string[] = [], failed: Array<{ name: string; reason: string }> = []
      for (const entry of characters.slice(0, 60)) {
        try { imported.push((await addCharacter({ ...entry, region: signed.region, edition: gameData.currentStatus.install?.edition ?? 'retail' })).id) } catch (error) { failed.push({ name: entry.name, reason: error instanceof Error ? error.message : 'Import failed' }) }
      }
      return { imported, failed }
    },
    async signOut() { await secrets.delete('battlenet-session'); await options.changed() },
    /** Deletes the cached Blizzard pictures of a removed character */
    async forgetRenders(characterId: string) {
      const dir = path.join(options.assetsDir, 'renders')
      for (const name of await readdir(dir).catch(() => [] as string[])) if (name.startsWith(`${characterId}-`)) await rm(path.join(dir, name), { force: true }).catch(() => {})
    },
    blizzardConfigured: async () => !!await credentials(),
    /** The Blizzard client for read-only Game Data requests, or null without a key */
    blizzardApi: async () => (await credentials()) ? blizzard() : null,
    rendersDir: () => path.join(options.assetsDir, 'renders'),
    realmSlug,
    isRateLimit: (error: unknown) => error instanceof BlizzardError && error.status === 429,
  }
}
export type Connections = ReturnType<typeof createConnections>
