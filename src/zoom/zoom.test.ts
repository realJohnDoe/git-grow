import { describe, expect, it } from 'vitest'
import { buildLayouts } from '../layout/index.ts'
import { filling, out, step } from './index.ts'

const paths = ['README.md', 'src/flask/app.py', 'src/flask/json/tag.py', 'src/flask/json/provider.py', 'docs/a.rst', 'docs/b.rst']
const tree = buildLayouts(paths)(paths.map((path, id) => ({ id, path })))

describe('step', () => {
  it('goes one level in towards anything inside the Directory shown', () => {
    expect(step(tree, '', 'docs/a.rst')).toBe('docs')
    expect(step(tree, 'src/flask', 'src/flask/json/tag.py')).toBe('src/flask/json')
    expect(step(tree, 'docs', 'docs')).toBe('docs')
  })

  it('goes one level out for anything outside it, and for nothing', () => {
    expect(step(tree, 'src/flask/json', 'docs/a.rst')).toBe('src/flask')
    expect(step(tree, 'src/flask/json', 'src/flask/app.py')).toBe('src/flask')
    expect(step(tree, 'src/flask/json', undefined)).toBe('src/flask')
    expect(step(tree, 'docs', 'README.md')).toBe('')
    expect(step(tree, '', undefined)).toBe('')
  })

  it('picks a File once its own Directory is shown', () => {
    expect(step(tree, 'src/flask', 'src/flask/app.py')).toBe('src/flask/app.py')
    expect(step(tree, '', 'README.md')).toBe('README.md')
  })

  it('skips a Directory that holds only another Directory, in and out', () => {
    expect(step(tree, '', 'src')).toBe('src/flask')
    expect(step(tree, '', 'src/flask/json/tag.py')).toBe('src/flask')
    expect(out(tree, 'src/flask')).toBe('')
  })
})

describe('after a zoom by hand', () => {
  /** A 400 × 400 px canvas with the circle of `path` in its middle, `diameter` px wide. */
  const view = (path: string, diameter: number) => {
    const i = tree.find(path)
    const scale = diameter / (2 * tree.radii[i]!)
    return { origin: { x: 200 - tree.xy[2 * i]! * scale, y: 200 - tree.xy[2 * i + 1]! * scale }, scale, width: 400, height: 400, full: 380 }
  }

  it('counts from the smallest Directory that fills the view', () => {
    const json = view('src/flask/json', 500)
    expect(filling(tree, json, '', false)).toBe('src/flask/json')
    // Zoomed in from the selection, a tap does not jump back out.
    expect(filling(tree, json, 'src/flask', false)).toBe('src/flask/json')
    expect(step(tree, filling(tree, json, '', false), 'src/flask/json/tag.py')).toBe('src/flask/json/tag.py')
    expect(filling(tree, view('docs', 100), '', true)).toBe('')
  })

  it('keeps a selected Directory too small to fill the view, unless zoomed out from it', () => {
    expect(filling(tree, view('docs', 100), 'docs', false)).toBe('docs')
    expect(filling(tree, view('docs', 100), 'docs', true)).toBe('')
  })
})
