import { Container, Graphics, Particle, ParticleContainer, Rectangle, Texture, type Renderer } from 'pixi.js'
import type { AuthorMark } from '../authors'
import { easeOutBack, progress, type Beam, type Effect } from '../effects'
import type { Layout } from '../layout'
import type { Edge } from '../tree'

/** The radius of the circle texture, large enough to stay sharp at the deepest zoom. */
const TEXTURE_RADIUS = 64
const FILE = { radius: 5, color: 0x7fd1ae }
const DIRECTORY = { radius: 4, color: 0x5b6d80 }
const EDGE_COLOR = 0x2a333d
/** The tint a moved File starts with, fading back to its own colour; and the colour of a modified ring. */
const MOVED_TINT = 0xff70d4
const RING_COLOR = 0xecfff0
/** How far a modified ring travels past the Node's edge, in world units. */
const RING_REACH = 12
const AUTHOR_RADIUS = 6

const channel = (c: number, shift: number) => (c >> shift) & 255
const mix = (a: number, b: number, f: number) =>
  [16, 8, 0].reduce((out, s) => out | (Math.round(channel(a, s) + (channel(b, s) - channel(a, s)) * f) << s), 0)

/** Particles whose position, size, angle, tint and alpha may change every frame without a rebuild. */
const layer = () =>
  new ParticleContainer({ dynamicProperties: { position: true, vertex: true, rotation: true, color: true } })

/**
 * The drawn tree: a particle per Node and per edge, so a frame only moves them and
 * Pixi never re-tessellates. The particles are rebuilt only when the Commit changes.
 * Edges are under Directories, which are under Files.
 */
export class Scene {
  readonly root = new Container()
  /** The Paths of the Nodes, Directories first; a Node's id is its index. */
  paths: string[] = []
  /** The particle of each Node, by id. */
  nodes: Particle[] = []
  private ends: [number, number][] = []
  /** The id of each Node by Path. */
  ids = new Map<string, number>()
  private directories = 0
  /** The colour of each Node, by id. */
  private colors: ArrayLike<number> = []
  /** The Nodes whose size or tint an effect changed last frame, to put back. */
  private touched: number[] = []
  /** What effects draw besides the particles: rings, trails and the dying. */
  private readonly overlay = new Graphics()
  /** The Authors and their lines to the Files they changed. */
  private readonly authors = new Graphics()
  private readonly edges = layer()
  private readonly circles = layer()
  private readonly circle: Texture

  constructor(renderer: Renderer) {
    const disc = new Graphics().circle(0, 0, TEXTURE_RADIUS).fill(0xffffff)
    const r = TEXTURE_RADIUS + 2
    this.circle = renderer.generateTexture({
      target: disc,
      frame: new Rectangle(-r, -r, 2 * r, 2 * r),
      antialias: true,
      textureSourceOptions: { autoGenerateMipmaps: true },
    })
    disc.destroy()
    this.root.addChild(this.edges, this.circles, this.overlay, this.authors)
  }

  /** Makes the particles for a Commit's Nodes, indexed as its layout is, and its edges. */
  rebuild(layout: Layout, edges: Edge[]) {
    this.paths = layout.paths
    const id = (this.ids = new Map(this.paths.map((p, i) => [p, i])))
    this.directories = layout.directories
    this.touched = []
    this.nodes = this.paths.map((_, i) => {
      const { radius, color } = this.look(i)
      const scale = radius / TEXTURE_RADIUS
      return new Particle({ texture: this.circle, anchorX: 0.5, anchorY: 0.5, scaleX: scale, scaleY: scale, tint: color })
    })
    this.ends = edges.map((e) => [id.get(e.parent) ?? 0, id.get(e.child) ?? 0])
    this.circles.particleChildren = this.nodes
    this.edges.particleChildren = this.ends.map(() => new Particle({ texture: Texture.WHITE, anchorY: 0.5, tint: EDGE_COLOR }))
    this.circles.update()
    this.edges.update()
  }

  private look(id: number) {
    return id < this.directories ? DIRECTORY : FILE
  }

  /** Colours every Node: Files by `fileColor`, Directories always the same. */
  tint(fileColor: (path: string) => number) {
    this.colors = this.paths.map((path, i) => (i < this.directories ? DIRECTORY.color : fileColor(path)))
    for (let i = 0; i < this.nodes.length; i++) this.nodes[i]!.tint = this.colors[i]!
  }

  /** Moves Node `i` to `(xy[2i], xy[2i + 1])`, offset by `(cx, cy)`, and stretches the edges between them. */
  place(xy: Float32Array, cx: number, cy: number, effects: Effect[] = [], now = 0) {
    for (let i = 0; i < this.nodes.length; i++) {
      this.nodes[i]!.x = cx + xy[2 * i]!
      this.nodes[i]!.y = cy + xy[2 * i + 1]!
    }
    const lines = this.edges.particleChildren
    for (let i = 0; i < lines.length; i++) {
      const [a, b] = this.ends[i]!
      const from = this.nodes[a]!
      const to = this.nodes[b]!
      const line = lines[i]!
      line.x = from.x
      line.y = from.y
      line.scaleX = Math.hypot(to.x - from.x, to.y - from.y)
      line.rotation = Math.atan2(to.y - from.y, to.x - from.x)
    }
    this.applyEffects(effects, now, cx, cy)
  }

  /** Draws the Authors as Nodes at `(cx, cy)` plus their place, and the fading lines of `beams` to the Files they changed. */
  drawAuthors(marks: AuthorMark[], beams: { beam: Beam; alpha: number }[], cx: number, cy: number) {
    const g = this.authors.clear()
    const by = new Map(marks.map((m) => [m.email, m]))
    for (const { beam, alpha } of beams) {
      const from = by.get(beam.email)
      if (!from) continue
      for (const path of beam.paths) {
        const id = this.ids.get(path)
        const to = id === undefined ? undefined : this.nodes[id]
        if (to) g.moveTo(cx + from.x, cy + from.y).lineTo(to.x, to.y)
      }
      g.stroke({ width: 1, color: from.color, alpha: 0.6 * alpha })
    }
    for (const m of marks) g.circle(cx + m.x, cy + m.y, AUTHOR_RADIUS).fill({ color: m.color, alpha: m.alpha })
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
      const id = this.ids.get(e.path)
      const node = id === undefined ? undefined : this.nodes[id]
      if (e.kind === 'deleted' && e.at) {
        const { radius, color } = e.directory ? DIRECTORY : FILE
        g.circle(cx + e.at.x, cy + e.at.y, radius * (1 - p)).fill({ color, alpha: 1 - p })
      }
      if (id === undefined || !node) continue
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
