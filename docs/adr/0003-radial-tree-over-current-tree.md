# A deterministic radial tree over the current tree

Nodes are laid out as a radial tree computed from the tree at the Commit shown, with no simulation. The Root sits at the center, a Node's ring is its depth, and each Directory gets an angle wedge sized by its share of the living Files under it, its children ordered by Path. The layout is recomputed only when the Commit changes, and Nodes tween from their old positions to the new ones. We chose this after playing structra, flask and express on the Pixel 7a in the layout prototype (issue #5, code on the `prototype/layout-5` branch).

## Considered Options

- **Free force layout (d3-force)**: organic, but a Commit looks different depending on how you got to it (1.2% drift on return in the prototype), it costs simulation every frame, and a bad layout fails silently.
- **Force anchored to radial home positions, or restored from keyframes**: less drift (0.4%), but still a simulation to tune and run, for a look close to the radial tree's.
- **Icicle or sunburst**: shows sizes best and is cheap, but loses the node-link "growing tree" look.
- **Radial tree over the all-time tree** (every Path that ever existed): nothing ever moves except Moves, but early Commits look sparse and the space is badly used.

## Consequences

The layout is a pure function of the tree at a Commit, so a Commit always looks the same however you got there, and that can be unit-tested. A new File shifts its siblings within their Directory's wedge; the tween keeps that readable.
