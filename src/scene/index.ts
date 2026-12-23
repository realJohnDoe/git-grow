import { Container, Graphics, Particle, ParticleContainer, Rectangle, Texture, type Renderer } from 'pixi.js'
import { easeOutBack, progress, type Effect } from '../effects'
import type { Layout } from '../layout'
import { lookOf } from '../prototype/plan.ts'

/** The radius of the circle texture, large enough to stay sharp at the deepest zoom. */
const TEXTURE_RADIUS = 64
const FILE = { radius: 5, color: 0x7fd1ae }
const DIRECTORY = { radius: 4, color: 0x5b6d80 }
/** PROTOTYPE: a closed Directory grows with the logarithm of the Files under it: 7 for one, 20 for 4,000. */
const closedRadius = (files: number) => 7 + 1.1 * Math.log2(files)
const EDGE_COLOR = 0x2a333d
/** PROTOTYPE: open Directories by how far they are under the selected one, and those around it. */
const LEVEL_COLORS = [0xf2f6fa, 0xb4c1ce, 0x7f90a1, 0x5b6d80]
const levelColor = (level: number) => (level < 0 ? 0x3d4957 : LEVEL_COLORS[Math.min(level, 3)]!)
/** The tint a moved File starts with, fading back to its own colour; and the colour of a modified ring. */
const MOVED_TINT = 0xff70d4
const RING_COLOR = 0xecfff0
/** How far a modified ring travels past the Node's edge, in world units. */
const RING_REACH = 12

const channel = (c: number, shift: number) => (c >> shift) & 255
const mix = (a: number, b: number, f: number) =>
  [16, 8, 0].reduce((out, s) => out | (Math.round(channel(a, s) + (channel(b, s) - channel(a, s)) * f) << s), 0)

/** Particles whose position, size, angle, tint and alpha may change every frame without a rebuild. */
const layer = () =>
  new ParticleContainer({ dynamicProperties: { position: true, vertex: true, rotation: true, color: true, uvs: true } })

/** Gives a layer `count` particles, keeping the ones it has. */
function resize(layer: ParticleContainer, count: number, make: () => Particle) {
  const particles = layer.particleChildren
  // Pixi must hear only of new particles: what it uploads once is the same for all of a layer.
  if (particles.length < count) layer.update()
  while (particles.length < count) particles.push(make())
  particles.length = count
}

/**
 * The drawn tree: a particle per Node and per edge, so a frame only moves them and
 * Pixi never re-tessellates. Any particle can stand for any Node, so a new Commit reuses them.
 * Edges are under Directories, which are under Files.
 */
export class Scene {
  readonly root = new Container()
  /** The particle of each Node, by id: its index in the layout. */
  readonly nodes: Particle[] = []
  /** The edge to each Node from its Directory: edge `i` is Node `i + 1`'s, as the Root has none. */
  private readonly lines: Particle[] = []
  private layout: Layout | undefined
  /** PROTOTYPE: Directories are drawn as arcs by main.ts, so they and the edges are hidden here. */
  arcs = false
  /** The colour of each Node, by id. */
  private colors: number[] = []
  /** The Nodes whose size or tint an effect changed last frame, to put back. */
  private touched: number[] = []
  /** What effects draw besides the particles: rings, trails and the dying. */
  private readonly overlay = new Graphics()
  private readonly edges = layer()
  private readonly circles = layer()
  private readonly circle: Texture
  /** PROTOTYPE: a disc in a ring, for closed Directories. */
  private readonly ringed: Texture

  constructor(renderer: Renderer) {
    const disc = new Graphics().circle(0, 0, TEXTURE_RADIUS).fill(0xffffff)
    // Both shapes are in one texture, as all particles of a layer must share it.
    const far = 2 * TEXTURE_RADIUS + 4
    disc.circle(far, 0, 0.62 * TEXTURE_RADIUS).fill(0xffffff)
    disc.circle(far, 0, 0.9 * TEXTURE_RADIUS).stroke({ width: 0.17 * TEXTURE_RADIUS, color: 0xffffff })
    const r = TEXTURE_RADIUS + 2
    const both = renderer.generateTexture({
      target: disc,
      frame: new Rectangle(-r, -r, 4 * r, 2 * r),
      antialias: true,
      textureSourceOptions: { autoGenerateMipmaps: true },
    })
    disc.destroy()
    this.circle = new Texture({ source: both.source, frame: new Rectangle(0, 0, 2 * r, 2 * r) })
    this.ringed = new Texture({ source: both.source, frame: new Rectangle(2 * r, 0, 2 * r, 2 * r) })
    this.circles.particleChildren = this.nodes
    this.edges.particleChildren = this.lines
    this.root.addChild(this.edges, this.circles, this.overlay)
  }

  /** Shows a Commit's Nodes, indexed as its layout is, and their edges. `tint` must follow, as it gives them their colours. */
  rebuild(layout: Layout) {
    this.layout = layout
    this.touched = []
    const count = layout.paths.length
    resize(this.circles, count, () => new Particle({ texture: this.circle, anchorX: 0.5, anchorY: 0.5 }))
    resize(this.edges, count - 1, () => new Particle({ texture: Texture.WHITE, anchorY: 0.5, tint: EDGE_COLOR }))
    // A reused particle may have been another kind of Node, or in the middle of an effect.
    for (let i = 0; i < count; i++) {
      const node = this.nodes[i]!
      node.texture = layout.closed[i] ? this.ringed : this.circle
      node.scaleX = node.scaleY = this.look(i).radius / TEXTURE_RADIUS
    }
    const look = lookOf(layout)
    for (let i = 1; i < count; i++) {
      const line = this.lines[i - 1]!
      line.scaleY = 1
      line.tint = EDGE_COLOR
      if (!look) continue
      const level = look.levels[i]!
      const open = i < layout.directories && !layout.closed[i]
      // A branch is as thick as what it carries, and tapers off with every level.
      line.scaleY = this.arcs ? 0 : level < 0 ? 1 : open ? Math.max(1.5, 7 - 2 * level) : 0.8
      line.tint = level < 0 ? EDGE_COLOR : open ? mix(levelColor(level), 0x0c0f13, 0.45) : 0x33404d
    }
  }

  private look(id: number) {
    const closed = this.layout!.closed[id]
    const look = lookOf(this.layout)
    if (look) {
      const directory = id < this.layout!.directories
      return { radius: this.arcs && directory ? 0 : look.radii[id]!, color: directory ? levelColor(look.levels[id]!) : FILE.color }
    }
    if (closed) return { radius: closedRadius(closed), color: DIRECTORY.color }
    return id < this.layout!.directories ? DIRECTORY : FILE
  }

  /** PROTOTYPE: the colour of a Node. */
  color(id: number) {
    return this.colors[id]!
  }

  /** PROTOTYPE: the radius of a Node, in the drawing's units. */
  radius(id: number) {
    return this.look(id).radius
  }

  /** Colours every Node: Files by `fileColor`, given the File id, Directories always the same. */
  tint(fileColor: (file: number) => number, closedColor: (path: string) => number) {
    const { files, directories, closed, paths } = this.layout!
    this.colors = Array.from(files, (file, i) => (closed[i] ? closedColor(paths[i]!) : i < directories ? this.look(i).color : fileColor(file)))
    for (let i = 0; i < this.nodes.length; i++) this.nodes[i]!.tint = this.colors[i]!
  }

  /** Moves Node `i` to `(xy[2i], xy[2i + 1])`, offset by `(cx, cy)`, and stretches the edges between them. */
  place(xy: Float32Array, cx: number, cy: number, effects: Effect[] = [], now = 0) {
    for (let i = 0; i < this.nodes.length; i++) {
      this.nodes[i]!.x = cx + xy[2 * i]!
      this.nodes[i]!.y = cy + xy[2 * i + 1]!
    }
    const { parents } = this.layout!
    for (let i = 0; i < this.lines.length; i++) {
      const from = this.nodes[parents[i + 1]!]!
      const to = this.nodes[i + 1]!
      const line = this.lines[i]!
      const dx = to.x - from.x
      const dy = to.y - from.y
      line.x = from.x
      line.y = from.y
      // Not `Math.hypot`, which is several times slower.
      line.scaleX = Math.sqrt(dx * dx + dy * dy)
      line.rotation = Math.atan2(dy, dx)
    }
    this.applyEffects(effects, now, cx, cy)
  }

  /** Grows and tints the Nodes of running effects, and draws the rings, trails and dying Nodes. */
  private applyEffects(effects: Effect[], now: number, cx: number, cy: number) {
    for (const id of this.touched) {
      const node = this.nodes[id]!
      node.scaleX = node.scaleY = this.look(id).radius / TEXTURE_RADIUS
      node.tint = this.colors[id] ?? 0
    }
    this.touched = []
    const g = this.overlay.clear()
    for (const e of effects) {
      const p = progress(e, now)
      const id = this.layout!.find(e.path)
      const node = this.nodes[id]
      if (e.kind === 'deleted' && e.at) {
        const { radius, color } = e.directory ? DIRECTORY : FILE
        g.circle(cx + e.at.x, cy + e.at.y, radius * (1 - p)).fill({ color, alpha: 1 - p })
      }
      if (!node) continue
      const { radius } = this.look(id)
      if (e.kind === 'added') node.scaleX = node.scaleY = (radius / TEXTURE_RADIUS) * Math.max(0, easeOutBack(p))
      else if (e.kind === 'modified') g.circle(node.x, node.y, radius + RING_REACH * p).stroke({ width: 2, color: RING_COLOR, alpha: 1 - p })
      else if (e.kind === 'moved') {
        node.tint = mix(MOVED_TINT, this.colors[id] ?? 0, p)
        if (e.at) g.moveTo(cx + e.at.x, cy + e.at.y).lineTo(node.x, node.y).stroke({ width: 2, color: MOVED_TINT, alpha: 0.7 * (1 - p) })
      }
      this.touched.push(id)
    }
  }
}
