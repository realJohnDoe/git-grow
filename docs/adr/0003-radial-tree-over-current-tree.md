# A deterministic radial tree over the current tree

**Replaced by [ADR 0006](0006-nested-circles-to-zoom-into.md).** The tree is now drawn as nested circles.

Nodes are laid out as a radial tree computed from the tree at the Commit shown, with no simulation. The Root sits at the center of the rings, a Node's ring is its depth, and each Directory gets an angle wedge sized by its share of the living Files under it, its children ordered by Path. The layout is recomputed only when the Commit changes, and Nodes tween from their old positions to the new ones. We chose this after playing structra, flask and express on the Pixel 7a in the layout prototype (issue #5, code on the `prototype/layout-5` branch).

## Amendment: the Root may leave the middle of the drawing (issue #93)

The tree was scaled so that its farthest Node would fit in every direction from a Root in the middle of the drawing, so one deep branch shrank everything. It is now scaled to fit the smallest box around all Nodes, and **the middle of that box is in the middle of the drawing**, not the Root. The layout itself is unchanged: the Root is still the center of the rings, and ring distance still shows depth evenly. At their last Commits, the trees of the Example Repos are 1.3 to 1.8 times larger.

- **The box tweens as the Nodes do**, from the one shown to the new layout's, so the tree glides when the Commit changes. The smallest box around the Nodes as shown would jump whenever the outermost Node is deleted.
- **Names** of Directories go in their direction from the Root, just outside the box. While the tree is zoomed or moved, that place can be far from the Directory or out of view, so a name goes beside a part of its Directory that is in view instead, and is hidden when there is none (issue #116).
- **The outline of a selected Directory** stops at the box, as its wedge can reach far out of the drawing.

The price is that the Root moves during Play. Rejected: keeping the Root in the middle and only dropping spare padding (1.1 to 1.2 times larger), or drawing the outer rings closer together, where ring distance no longer shows depth evenly.

## Considered Options

- **Free force layout (d3-force)**: organic, but a Commit looks different depending on how you got to it (1.2% drift on return in the prototype), it costs simulation every frame, and a bad layout fails silently.
- **Force anchored to radial home positions, or restored from keyframes**: less drift (0.4%), but still a simulation to tune and run, for a look close to the radial tree's.
- **Icicle or sunburst**: shows sizes best and is cheap, but loses the node-link "growing tree" look.
- **Radial tree over the all-time tree** (every Path that ever existed): nothing ever moves except Moves, but early Commits look sparse and the space is badly used.

## Consequences

The layout is a pure function of the tree at a Commit, so a Commit always looks the same however you got there, and that can be unit-tested. A new File shifts its siblings within their Directory's wedge; the tween keeps that readable.
