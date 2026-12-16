import { describe, expect, it } from 'vitest'
import { normalize } from '../src/shared/normalize'

describe('normalize', () => {
  it.each([
    ['Beyoncé', 'beyonce'],
    ['  AC/DC ', 'ac dc'],
    ['Sigur Rós – Hoppípolla', 'sigur ros hoppipolla'],
    ['', ''],
    ['Guns N’ Roses', 'guns n roses'],
    ['ＡＢＣ　１２３', 'abc 123'], // full-width → NFKD
    ['Motörhead\t\n  Ace', 'motorhead ace']
  ])('%j → %j', (input, expected) => {
    expect(normalize(input)).toBe(expected)
  })

  it('idempoten', () => {
    const once = normalize('Café — Déjà Vu!!')
    expect(normalize(once)).toBe(once)
  })
})
