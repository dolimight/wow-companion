import { describe, expect, it } from 'vite-plus/test'
import { decodeBlte, EncryptedGameAssetError } from './casc'

describe('BLTE asset readability', () => {
  it('distinguishes encrypted model data from unreadable sections of a game table', () => {
    const header = Buffer.alloc(36)
    header.write('BLTE')
    header.writeUInt32BE(header.length, 4)
    header.writeUInt8(0x0f, 8)
    header.writeUIntBE(1, 9, 3)
    header.writeUInt32BE(5, 12)
    header.writeUInt32BE(4, 16)
    const encrypted = Buffer.concat([header, Buffer.from('Edata')])
    const readable = Buffer.concat([header, Buffer.from('NMD20')])

    expect(decodeBlte(encrypted)).toEqual(Buffer.alloc(4))
    expect(() => decodeBlte(encrypted, true)).toThrow(EncryptedGameAssetError)
    expect(decodeBlte(readable, true).toString()).toBe('MD20')
  })
})
