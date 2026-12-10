import { describe, expect, it } from 'vite-plus/test'
import { decodeBlte, EncryptedGameAssetError, salsa20 } from './casc'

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

describe('encrypted BLTE blocks', () => {
  it('matches the published Salsa20 test vector for a 16-byte key', () => {
    // eSTREAM Salsa20/20, 128-bit key, set 1 vector 0
    const key = Buffer.alloc(16); key[0] = 0x80
    expect(salsa20(key, Buffer.alloc(8), Buffer.alloc(16)).toString('hex').toUpperCase()).toBe('4DFA5E481DA23EA09A31022050859936')
  })

  it('decrypts a block with its key and leaves it zeroed without one', () => {
    const key = Buffer.from('00112233445566778899aabbccddeeff', 'hex')
    const name = Buffer.from('0b4dc17acb28c0d2', 'hex')
    const iv = Buffer.from('01020304', 'hex')
    const nonce = Buffer.alloc(8); iv.copy(nonce)
    const sealed = salsa20(key, nonce, Buffer.from('NBLP2'))
    const block = Buffer.concat([Buffer.from('E'), Buffer.from([8]), name, Buffer.from([4]), iv, Buffer.from('S'), sealed])
    const header = Buffer.alloc(36)
    header.write('BLTE')
    header.writeUInt32BE(header.length, 4)
    header.writeUInt8(0x0f, 8)
    header.writeUIntBE(1, 9, 3)
    header.writeUInt32BE(block.length, 12)
    header.writeUInt32BE(4, 16)
    const file = Buffer.concat([header, block])

    expect(decodeBlte(file, true, new Map([[name.toString('hex'), key]])).toString()).toBe('BLP2')
    expect(() => decodeBlte(file, true, new Map())).toThrow(EncryptedGameAssetError)
  })
})
