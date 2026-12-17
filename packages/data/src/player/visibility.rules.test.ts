import { describe, expect, it } from 'vitest'
import {
  effectiveVisibility,
  isListedInDirectory,
  isNameMasked,
  playerNameAccess,
  projectPlayerName,
} from './visibility.rules'

describe('Profile visibility › name masking (D-2026-11-12-01)', () => {
  const visitor = { signedIn: false, isSelf: false }
  const player = { signedIn: true, isSelf: false }
  const self = { signedIn: true, isSelf: true }
  const queueMaster = { signedIn: false, isSelf: false, queueMaster: true }

  it('never masks a public profile', () => {
    expect(isNameMasked('public', visitor)).toBe(false)
    expect(isNameMasked('public', player)).toBe(false)
  })
  it('masks a private profile for visitors only', () => {
    expect(isNameMasked('private', visitor)).toBe(true)
    expect(isNameMasked('private', player)).toBe(false)
    expect(isNameMasked('private', self)).toBe(false)
  })
  it('masks an always-private profile for everyone but the player and their Queue Master', () => {
    expect(isNameMasked('always_private', visitor)).toBe(true)
    expect(isNameMasked('always_private', player)).toBe(true)
    expect(isNameMasked('always_private', self)).toBe(false)
    expect(isNameMasked('always_private', queueMaster)).toBe(false)
  })
})

describe('One name and link rule (D-2026-12-15-01)', () => {
  const visitor = { signedIn: false, isSelf: false }
  const player = { signedIn: true, isSelf: false }
  const self = { signedIn: true, isSelf: true }
  const masked = { nameMasked: true, opensProfile: false }
  const open = { nameMasked: false, opensProfile: true }

  it('signed out: only a public player shows their name and opens their profile', () => {
    expect(playerNameAccess('public', visitor)).toEqual(open)
    expect(playerNameAccess('private', visitor)).toEqual(masked)
    expect(playerNameAccess('always_private', visitor)).toEqual(masked)
  })
  it('signed in: private shows, always private stays masked but opens its private card', () => {
    expect(playerNameAccess('public', player)).toEqual(open)
    expect(playerNameAccess('private', player)).toEqual(open)
    expect(playerNameAccess('always_private', player)).toEqual({
      nameMasked: true,
      opensProfile: true,
    })
    expect(playerNameAccess('always_private', self)).toEqual(open)
  })
  it('sends a visitor no id or full name for a masked player', () => {
    const kat = { playerId: 'kat', name: 'Kat Lim' }
    const hidden = { name: 'K*** L***', playerId: null, opensProfile: false }
    expect(projectPlayerName(kat, 'public', null)).toEqual(kat)
    expect(projectPlayerName(kat, 'private', null)).toEqual(hidden)
    expect(projectPlayerName(kat, 'always_private', null)).toEqual(hidden)
  })
  it('keeps the id for a signed-in viewer, masking an always-private name for others only', () => {
    const kat = { playerId: 'kat', name: 'Kat Lim' }
    expect(projectPlayerName(kat, 'private', 'jose')).toEqual(kat)
    expect(projectPlayerName(kat, 'always_private', 'jose')).toEqual({
      name: 'K*** L***',
      playerId: 'kat',
    })
    expect(projectPlayerName(kat, 'always_private', 'kat')).toEqual(kat)
  })
  it('reads an unclaimed player as public unless they are always private', () => {
    const of = (profileState: string, profileVisibility: 'public' | 'private' | 'always_private') =>
      effectiveVisibility({ profileState, profileVisibility })
    expect(of('unclaimed', 'private')).toBe('public')
    expect(of('unclaimed', 'always_private')).toBe('always_private')
    expect(of('claimed', 'private')).toBe('private')
  })
})

describe('Hide me from Player Information', () => {
  it('lists a profile unless the switch is on, including profiles without the flag', () => {
    expect(isListedInDirectory(undefined)).toBe(true)
    expect(isListedInDirectory({})).toBe(true)
    expect(isListedInDirectory({ hiddenFromDirectory: false })).toBe(true)
    expect(isListedInDirectory({ hiddenFromDirectory: true })).toBe(false)
  })
})
