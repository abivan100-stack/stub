import { expect, it } from 'vitest'
import { formatShortCode, newShortCode, parseShortCode } from '../src/pairing/shortcode'
import { decodeDirect } from '../src/pairing/directcode'

it('makes 6-character codes that read back, typed sloppily, and never pass as a phone code', () => {
  for (let i = 0; i < 200; i++) {
    const code = newShortCode()
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{6}$/)
    expect(parseShortCode(` ${formatShortCode(code).toLowerCase()} `)).toBe(code)
    expect(decodeDirect(code)).toBeNull()
  }
  expect(parseShortCode('o1l-ab2')).toBe('011AB2')
  expect(parseShortCode('7KQ-2MX4')).toBeNull() // a phone's 7-character code
  expect(parseShortCode('7KQ-2M!')).toBeNull()
})
