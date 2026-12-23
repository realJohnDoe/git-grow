import { Container, Graphics, Particle, ParticleContainer, Rectangle, Texture, type Renderer } from 'pixi.js'
import { easeOutBack, progress, type Effect } from '../effects'
import type { Layout } from '../layout'
import { ramp, roomOf } from '../prototype/map.ts'

/** The radius of the circle texture, large enough to stay sharp at the deepest zoom. */
const TEXTURE_RADIUS = 64
const FILE = { radius: 5, color: 0x7fd1ae }
const DIRECTORY = { radius: 4, color: 0x5b6d80 }
const EDGE_COLOR = 0x2a333d
/** PROTOTYPE: an open Directory with little room on the screen, and with much. */
const HUBS = [0x5b6d80, 0xe6edf3] as const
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
  /** The colour of each Node, by id. */
  private colors: number[] = []
  /** The Nodes whose size or tint an effect changed last frame, to put back. */
  private touched: number[] = []
  /** What effects draw besides the particles: rings, trails and the dying. */
  private readonly overlay = new Graphics()
  private readonly edges = layer()
  private readonly circles = layer()
  /** PROTOTYPE: how far effects reach, which is the same on the screen at every zoom. */
  reach = RING_REACH
  private readonly circle: Texture
  /** PROTOTYPE: a disc in a ring, for closed Directories. */
  private readonly ringed: Texture
  /** PROTOTYPE: the radius of each Node as drawn, in the drawing's units, and how much of it shows, from 0 to 1. */
  private radii = new Float32Array()
  shows = new Float32Array()
  /** The colour of each Directory while it is closed, or of each File. */
  private own: number[] = []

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
    this.radii = new Float32Array(count)
    this.shows = new Float32Array(count)
  }

  /** PROTOTYPE: sizes, colours and hides everything for a zoom of `scale` CSS px per unit; `detail` shows things earlier. */
  zoom(scale: number, detail: number) {
    const layout = roomOf(this.layout)!
    this.reach = RING_REACH / scale
    const { room, child, parents, directories, kind } = layout
    this.colors.length = this.nodes.length
    for (let i = 0; i < this.nodes.length; i++) {
      const px = room[i]! * scale
      const show = i ? ramp(px * detail) : 1
      this.shows[i] = show
      const node = this.nodes[i]!
      node.alpha = show
      if (i) this.lines[i - 1]!.alpha = 0
      if (!show) {
        node.scaleX = node.scaleY = 0
        continue
      }
      let radius: number
      if (i < directories) {
        const open = ramp(child[i]! * scale * detail)
        // Closed, it grows with its room; open, the more room it has the larger and brighter it is, so what is higher up stands out.
        const closed = Math.min(0.42 * px, kind === 'circles' ? 0.49 * px : 11)
        const large = Math.min(1, Math.max(0, Math.log2(Math.min(px, 1500) / 24) / 5))
        const hub = kind === 'circles' ? 0 : 2.5 + 6 * large
        radius = closed + (hub - closed) * open
        this.colors[i] = mix(this.own[i]!, mix(HUBS[0], HUBS[1], large), open)
        node.texture = open < 0.5 && kind !== 'circles' ? this.ringed : this.circle
        // A closed circle is shaded like a country on a map, so that it does not pass for a File, and fades as what is in it appears.
        if (kind === 'circles') {
          radius = 0.49 * px
          node.alpha = show * (0.6 - 0.56 * open)
          this.colors[i] = this.own[i]!
        }
      } else {
        radius = Math.min(0.42 * px, kind === 'circles' ? 16 : 7)
        this.colors[i] = this.own[i]!
        node.texture = this.circle
      }
      this.radii[i] = radius / scale
      node.scaleX = node.scaleY = this.radii[i]! / TEXTURE_RADIUS
      node.tint = this.colors[i]!
      if (!i || kind === 'circles') continue
      const line = this.lines[i - 1]!
      const dir = i < directories
      // A branch is as thick as what it carries. The Files of a Tree are a bunch, which needs no lines.
      const width = dir ? Math.min(6, 0.8 + room[i]! * scale * 0.012) : 0.6
      line.scaleY = width / scale
      line.tint = mix(EDGE_COLOR, 0x6b7d8f, dir ? Math.min(1, width / 5) : 0.15)
      line.alpha = kind === 'tree' && !dir ? 0 : show * Math.min(1, this.shows[parents[i]!]!)
    }
  }

  /** PROTOTYPE: the radius of a Node as drawn, in the drawing's units. */
  radius(id: number) {
    return this.radii[id]!
  }

  private look(id: number) {
    return { radius: this.radii[id]!, color: this.colors[id]! }
  }

  /** Colours every Node: Files by `fileColor`, given the File id, Directories always the same. */
  tint(fileColor: (file: number) => number, closedColor: (path: string) => number) {
    const { files, directories, paths } = this.layout!
    this.own = Array.from(files, (file, i) => (i < directories ? closedColor(paths[i]!) : fileColor(file)))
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
      const node = this.shows[id]! > 0.3 ? this.nodes[id] : undefined
      if (e.kind === 'deleted' && e.at) {
        const { radius, color } = e.directory ? DIRECTORY : FILE
        g.circle(cx + e.at.x, cy + e.at.y, Math.min(radius, this.reach) * (1 - p)).fill({ color, alpha: 1 - p })
      }
      if (!node) continue
      const { radius } = this.look(id)
      if (e.kind === 'added') node.scaleX = node.scaleY = (radius / TEXTURE_RADIUS) * Math.max(0, easeOutBack(p))
      else if (e.kind === 'modified') g.circle(node.x, node.y, radius + this.reach * p).stroke({ width: this.reach / 6, color: RING_COLOR, alpha: 1 - p })
      else if (e.kind === 'moved') {
        node.tint = mix(MOVED_TINT, this.colors[id] ?? 0, p)
        if (e.at) g.moveTo(cx + e.at.x, cy + e.at.y).lineTo(node.x, node.y).stroke({ width: this.reach / 6, color: MOVED_TINT, alpha: 0.7 * (1 - p) })
      }
      this.touched.push(id)
    }
  }
}
