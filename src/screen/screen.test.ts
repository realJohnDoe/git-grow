import { expect, test } from 'vitest'
import { isKeyboard, layoutFor } from './index.ts'

test.each([
  [412, 784, 'phone'],
  [784, 412, 'low'],
  [844, 390, 'low'],
  [863, 360, 'low'],
  [667, 375, 'low'],
  [568, 320, 'phone'],
  [767, 1024, 'phone'],
  [768, 1024, 'wide'],
  [1440, 500, 'low'],
  [1440, 501, 'wide'],
])('%i × %i is %s', (width, height, layout) => {
  expect(layoutFor({ width, height })).toBe(layout)
})

test('only a change of the height while typing can be the keyboard', () => {
  const was = { width: 1024, height: 768 }
  expect(isKeyboard(was, { width: 1024, height: 400 }, true)).toBe(true)
  expect(isKeyboard(was, { width: 1024, height: 400 }, false)).toBe(false)
  expect(isKeyboard(was, { width: 768, height: 1024 }, true)).toBe(false)
})
