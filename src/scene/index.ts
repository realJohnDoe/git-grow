import { Container, Graphics, Matrix, Particle, ParticleContainer, Shader, Texture, type Renderer } from 'pixi.js'
import { isDrawn, shows } from '../detail'
import { easeOutBack, progress, type Effect } from '../effects'
import { mix } from '../heat'
import type { Layout } from '../layout'
import type { Circles } from '../layout/motion.ts'

/** How much of its circle a File's disc fills, and its largest radius on screen. */
const FILE_SHARE = 0.84
const FILE_MAX = 16
/** The colour of the ground in an open Directory, and of the outline of every Directory. */
const LAND_COLOR = 0x8fa9c2
/** How opaque a Directory is: closed, open, and its outline. */
const CLOSED = 0.6
const OPEN = 0.09
const OUTLINE = 0.4
/**
 * Open Directories lie one over another, so each adds less than the one around it. Otherwise the ground
 * deep in the tree gets as light as the Files nothing has touched.
 */
const NESTED = 0.5
/** How opaque an open Directory is at this depth: together with those around it, less than 2 * OPEN. */
function openAlpha(depth: number) {
  const ground = (d: number) => (OPEN * (1 - NESTED ** (d + 1))) / (1 - NESTED)
  return 1 - (1 - ground(depth)) / (1 - ground(depth - 1))
}
/** What a deleted Node has while it goes. */
const DYING = { file: 0x7fd1ae, directory: 0x5b6d80 }
/** The tint a moved File starts with, fading back to its own colour; and the colour of a modified ring. */
const MOVED_TINT = 0xff70d4
const RING_COLOR = 0xecfff0
/** How far a modified ring travels past the Node's edge, and how wide it and a trail are, in CSS px. */
const RING_REACH = 12
const RING_WIDTH = 2

/** The radius of a File's disc in the drawing's units, at `scale` CSS px per unit. */
const fileRadius = (radius: number, scale: number) => Math.min(FILE_SHARE * radius, FILE_MAX / scale)

/**
 * Draws each particle as a disc, or as an outline `rim` device pixels wide inside its edge, and sharp at any
 * size. A texture would be blurred on a large circle and its outline too thin to see on a small one, and
 * `Graphics` would make every circle anew on every frame of a pinch.
 */
const circleShader = (rim?: number) =>
  Shader.from({
    gl: {
      vertex: `#version 300 es
        in vec2 aVertex;
        in vec2 aPosition;
        in vec2 aUV;
        in vec4 aColor;
        uniform mat3 uTranslationMatrix;
        uniform vec4 uColor;
        out vec2 vAt;
        out vec4 vColor;
        void main() {
          gl_Position = vec4((uTranslationMatrix * vec3(aVertex + aPosition, 1.0)).xy, 0.0, 1.0);
          vAt = aUV * 2.0 - 1.0;
          vColor = vec4(aColor.rgb * aColor.a, aColor.a) * uColor;
        }`,
      fragment: `#version 300 es
        precision highp float;
        in vec2 vAt;
        in vec4 vColor;
        out vec4 color;
        void main() {
          // How far inside the edge of the circle this is, in device pixels.
          float inside = (1.0 - length(vAt)) / fwidth(vAt.x);
          color = vColor * clamp(inside, 0.0, 1.0)${rim === undefined ? '' : ` * clamp(${(rim + 1).toFixed(2)} - inside, 0.0, 1.0)`};
        }`,
    },
    // Pixi sets these for the container it draws, as it does for its own shader.
    resources: {
      uTexture: Texture.WHITE.source,
      uniforms: {
        uTranslationMatrix: { value: new Matrix(), type: 'mat3x3<f32>' },
        uColor: { value: new Float32Array(4), type: 'vec4<f32>' },
      },
    },
  })

/** Circles whose position, size, tint and alpha may change every frame without a rebuild. */
const layer = (rim?: number) =>
  new ParticleContainer({ shader: circleShader(rim), dynamicProperties: { position: true, vertex: true, rotation: false, color: true } })

/** Gives a layer `count` particles, keeping the ones it has. The scale of a particle is the diameter of its circle. */
function resize(layer: ParticleContainer, count: number) {
  const particles = layer.particleChildren
  // Pixi must hear only of new particles: what it uploads once is the same for all of a layer.
  if (particles.length < count) layer.update()
  while (particles.length < count) particles.push(new Particle({ texture: Texture.WHITE, anchorX: 0.5, anchorY: 0.5 }))
  particles.length = count
}

/**
 * The drawn tree: a disc for every Node and an outline for every Directory, all particles, so a
 * frame only moves them and Pixi never re-tessellates. Any particle can stand for any Node, so a new
 * Commit reuses them. A Directory is under what is in it, as its index is lower.
 */
export class Scene {
  readonly root = new Container()
  /** The particle of each Node, by id: its index in the layout. */
  readonly nodes: Particle[] = []
  /** The outline of each Directory, by id. */
  private readonly outlines: Particle[] = []
  private layout: Layout | undefined
  /** The colour of each Node, by id: of a Directory, the one it has while closed. */
  private colors: number[] = []
  /** How opaque each Directory is while open, by id. */
  private opens: number[] = []
  /** What effects draw besides the particles: rings, trails and the dying. */
  private readonly overlay = new Graphics()
  private readonly discs = layer()
  private readonly rims: ParticleContainer

  constructor(renderer: Renderer) {
    this.rims = layer(renderer.resolution)
    this.discs.particleChildren = this.nodes
    this.rims.particleChildren = this.outlines
    this.root.addChild(this.discs, this.rims, this.overlay)
  }

  /** Shows a Commit's Nodes, indexed as its layout is. `tint` and `place` must follow, for their colours and circles. */
  rebuild(layout: Layout) {
    this.layout = layout
    resize(this.discs, layout.paths.length)
    resize(this.rims, layout.directories)
    // A Directory comes after the one it is in.
    const depths: number[] = []
    for (let i = 0; i < layout.directories; i++) depths.push(i ? depths[layout.parents[i]!]! + 1 : 0)
    this.opens = depths.map(openAlpha)
  }

  /** Sets the colour of every File, given its id, and of every Directory, given its Path, for while it is closed. */
  tint(fileColor: (file: number) => number, directoryColor: (path: string) => number) {
    const { files, directories, paths } = this.layout!
    this.colors = Array.from(files, (file, i) => (i < directories ? directoryColor(paths[i]!) : fileColor(file)))
  }

  /**
   * Puts the circle of every Node where `circles` says, offset by `(cx, cy)`, and shows as much of it as
   * `scale`, in CSS px per unit, leaves room for. It runs on every frame of a pinch, so it allocates nothing per Node.
   */
  place({ xy, radii }: Circles, cx: number, cy: number, scale: number, effects: Effect[] = [], now = 0) {
    const { directories, largest } = this.layout!
    for (let i = 0; i < this.nodes.length; i++) {
      const node = this.nodes[i]!
      const r = radii[i]!
      // The Root is there at any zoom.
      const show = i ? shows(r, scale) : 1
      let radius = 0
      node.x = cx + xy[2 * i]!
      node.y = cy + xy[2 * i + 1]!
      if (i < directories) {
        const open = shows(largest[i]!, scale)
        radius = show && r
        node.alpha = show * (CLOSED + (this.opens[i]! - CLOSED) * open)
        node.tint = mix(this.colors[i]!, LAND_COLOR, open)
        const outline = this.outlines[i]!
        outline.x = node.x
        outline.y = node.y
        outline.tint = LAND_COLOR
        outline.scaleX = outline.scaleY = show && 2 * r
        outline.alpha = show * OUTLINE
      } else {
        radius = show && fileRadius(r, scale)
        node.alpha = show
        node.tint = this.colors[i]!
      }
      node.scaleX = node.scaleY = 2 * radius
    }
    this.applyEffects(effects, now, cx, cy, scale, radii)
  }

  /** Grows and tints the Nodes of running effects, and draws the rings, trails and dying Nodes. */
  private applyEffects(effects: Effect[], now: number, cx: number, cy: number, scale: number, radii: Float32Array) {
    const g = this.overlay.clear()
    const width = RING_WIDTH / scale
    for (const e of effects) {
      const p = progress(e, now)
      if (e.kind === 'deleted') {
        if (!e.at) continue
        const { x, y, r } = e.at
        const radius = e.directory ? r : fileRadius(r, scale)
        g.circle(cx + x, cy + y, radius * (1 - p)).fill({ color: e.directory ? DYING.directory : DYING.file, alpha: (e.directory ? CLOSED : 1) * (1 - p) })
        continue
      }
      const id = this.layout!.find(e.path)
      // The zoom may have changed since the effect started.
      if (id < 0 || !isDrawn(shows(radii[id]!, scale))) continue
      const node = this.nodes[id]!
      const outline = this.outlines[id]
      if (e.kind === 'added') {
        const grown = Math.max(0, easeOutBack(p))
        node.scaleX = node.scaleY = node.scaleX * grown
        if (outline) outline.scaleX = outline.scaleY = outline.scaleX * grown
      } else if (e.kind === 'modified') {
        const radius = outline ? radii[id]! : fileRadius(radii[id]!, scale)
        g.circle(node.x, node.y, radius + (RING_REACH / scale) * p).stroke({ width, color: RING_COLOR, alpha: 1 - p })
      } else {
        node.tint = mix(MOVED_TINT, this.colors[id]!, p)
        if (e.at) g.moveTo(cx + e.at.x, cy + e.at.y).lineTo(node.x, node.y).stroke({ width, color: MOVED_TINT, alpha: 0.7 * (1 - p) })
      }
    }
  }
}
