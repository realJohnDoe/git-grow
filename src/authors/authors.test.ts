import { expect, it } from 'vitest'
import { isAgent, isPerson } from './index.ts'

it('goes by the whole name, so that a person called Claude stays one', () => {
  expect(['Claude', 'Claude Paroz', 'claude', 'dependabot[bot]'].map(isAgent)).toEqual([true, false, false, false])
  expect(['Claude Paroz', 'Marc Hernandez Cabot', 'Botond Beres', 'Ann'].every(isPerson)).toBe(true)
  expect(['Claude', 'dependabot[bot]', 'Excalidraw Bot'].some(isPerson)).toBe(false)
})
