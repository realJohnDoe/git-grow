import { Container, Graphics, Particle, ParticleContainer, Rectangle, Texture, type Renderer } from 'pixi.js'
import type { Position } from '../layout'
import type { Edge } from '../tree'

/** The radius of the circle texture, large enough to stay sharp at the deepest zoom. */
const TEXTURE_RADIUS = 64
const FILE = { radius: 5, color: 0x7fd1ae }
const DIRECTORY = { radius: 4, color: 0x6b86a8 }
const EDGE_COLOR = 0x2a333d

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
    this.root.addChild(this.edges, this.circles)
  }

  /** Makes the particles for a Commit's Directories, Files and edges. */
  rebuild(directories: string[], files: string[], edges: Edge[]) {
    this.paths = [...directories, ...files]
    const id = new Map(this.paths.map((p, i) => [p, i]))
    this.nodes = this.paths.map((_, i) => {
      const { radius, color } = i < directories.length ? DIRECTORY : FILE
      const scale = radius / TEXTURE_RADIUS
      return new Particle({ texture: this.circle, anchorX: 0.5, anchorY: 0.5, scaleX: scale, scaleY: scale, tint: color })
    })
    this.ends = edges.map((e) => [id.get(e.parent) ?? 0, id.get(e.child) ?? 0])
    this.circles.particleChildren = this.nodes
    this.edges.particleChildren = this.ends.map(() => new Particle({ texture: Texture.WHITE, anchorY: 0.5, tint: EDGE_COLOR }))
    this.circles.update()
    this.edges.update()
  }

  /** Colours every Node; `colors[i]` is for the Node with id `i`. */
  tint(colors: ArrayLike<number>) {
    for (let i = 0; i < this.nodes.length; i++) this.nodes[i]!.tint = colors[i] ?? 0
  }

  /** Moves every Node to its Position, offset by `(cx, cy)`, and stretches the edges between them. */
  place(shown: Map<string, Position>, cx: number, cy: number) {
    for (let i = 0; i < this.nodes.length; i++) {
      const p = shown.get(this.paths[i]!)
      this.nodes[i]!.x = cx + (p?.x ?? 0)
      this.nodes[i]!.y = cy + (p?.y ?? 0)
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
  }
}
