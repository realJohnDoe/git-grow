# Nested circles to zoom into like a map

The tree is drawn as circles in circles: a File is a small circle, and a Directory is a circle around everything in it. You zoom into it like a map. **Where things are never depends on the zoom or the selection**; those only decide what is large enough to draw. This replaces [ADR 0003](0003-radial-tree-over-current-tree.md).

The maintainer chose it after three rounds of prototypes (issue #118, code on the `claude/amazing-cray-alte55` branch). In the rings of ADR 0003, a Directory was out of view by the time its Files were large enough to see, and django was a ring of specks. With circles you can always see what is inside what.

- **The layout** is packed from the living Files alone, with no simulation. In each Directory, Directories come first, then Files, both by Path and never by size, so that a growing Directory does not swap places with its neighbour. It is a pure function of the Paths at a Commit, so a Commit still looks the same however you got there. How a Directory's children are packed depends on their radii alone, so it is kept while they stay the same (issue #128).
- **Between Commits**, circles tween from where they are to their new place and size, as the Nodes did.
- **A Node fades in** while its circle grows from 2.8 to 4.5 px of diameter on screen. A child's circle is never larger than its Directory's, so nothing shows before the Directory it is in.
- **A Directory is closed** while its largest child is too small to show, and then stands for what is in it with the colour of its Heat ([ADR 0004](0004-heat-and-change-styling.md)). Once open it is an outline with a faint fill, fainter the deeper it is, so that nesting does not wash out what is in it.
- **Zooming by hand** goes on until a File's circle is 80 px wide, whatever the size of the repository.

## The price

ADR 0003 turned down layouts that lose the look of a growing tree. This one does: it looks more like a map than a tree, and has no branches. The maintainer has now chosen to pay that, because seeing what is inside what, and getting to it, matters more once someone looks for an answer.

Not every File is drawn at every zoom, and circles leave space unused. When a Directory grows, its neighbours move aside.

## Considered Options

- **Plain zoom into the rings**: the Directory is out of view by the time its Files can be seen.
- **At most a fixed number of Nodes, or only as many as fit, with the selected Directory unfolded in place**: less cluttered, but selecting something moved the Nodes, which was confusing.
- **A branching tree to zoom into**, each Directory a small tree at the end of a branch: compared with the circles in the last round, and the maintainer picked the circles.
