# Measurement run 4: django with circles

Issue #128. [ADR 0006](../adr/0006-nested-circles-to-zoom-into.md) replaced the rings with circles, and packing those is more work than placing Nodes on rings. This compares three builds on django:

- **Rings**: `444cfa0`, the last commit before circles were drawn.
- **Circles, before**: `9f22b31`, which packs every Directory again for every Commit.
- **Circles, after**: this change, which keeps the packing of a Directory while its children's radii stay the same, works out the order of all Paths once per History File, and keeps the whole layout when a Commit only modifies Files.

## Machine and noise

One 4-core container, the script and method of [run 3](run-3.md) (`pnpm run build && pnpm run measure django`). The three builds took turns, three rounds. Other sessions were loading the machine, with a 1-minute load average from 3.5 to 9.3, so compare the builds within a round rather than the numbers with other runs.

## Results

Each cell has the three rounds. Stepping is 4 Commits per second, CPU throttled 4×. The drag is at full speed.

| | Rings | Circles, before | Circles, after |
|---|---|---|---|
| Stepping: fps | 8.7 / 7.9 / 17.1 | 12.2 / 5.8 / 21.5 | **27.2 / 43.0 / 28.7** |
| Stepping: p95 frame, ms | 200 / 217 / 117 | 250 / 367 / 183 | **117 / 67 / 117** |
| Stepping: layout per Commit, mean, ms | 23.9 / 24.8 / 15.6 | 117.4 / 151.2 / 97.1 | **12.8 / 8.2 / 11.0** |
| Stepping: layout per Commit, p95, ms | 45.5 / 41.9 / 22.2 | 174.2 / 222.2 / 133.5 | **40.4 / 19.9 / 26.0** |
| Dragging: fps | 14.5 / 11.9 / 19.4 | 20.3 / 19.9 / 21.1 | **38.2 / 45.7 / 38.4** |
| Dragging: layout per move, ms | 4.4 / 5.0 / 3.2 | 22.4 / 21.8 / 20.8 | **4.9 / 3.8 / 4.6** |
| Dragging: work per move, ms | 11.2 / 12.8 / 8.2 | 25.9 / 25.2 / 24.5 | **7.2 / 6.1 / 7.1** |
| JS heap, MiB | 52.0 / 52.0 / 52.3 | 66.6 / 66.4 / 66.7 | 60.6 / 60.6 / 60.6 |

Stepping and dragging are faster than with rings in every round. The layout was the cause: it took about five times as long as with rings.

A drag skips many Commits per move, so more Directories have changed and its layout takes about as long as that of the rings. The rest of the gain there is the drawing, which is cheaper with circles.

## Profile

`pnpm run profile`, 15 s of stepping, once per build. Share of the main thread:

| | Rings | Circles, before | Circles, after |
|---|---|---|---|
| fps | 11.5 | 16.3 | 37.2 |
| `Motion.go` | 6.9% | 42.6% | 3.0% |
| of which `layoutAt` | 4.9% | 39.1% | 1.5% |
| `drawNow` | 25.7% | 27.2% | 33.6% |
| Pixi render | 9.9% | 6.1% | 16.0% |

## Play

55 s of Play on django, once per build, at a load average of 1 to 2. Not part of `pnpm run measure`. Play lands on another Commit on nearly every frame, as django has 34k of them in a minute.

| | Rings | Circles, before | Circles, after |
|---|---|---|---|
| fps, full speed | 33.9 | 32.6 | **39.1** |
| p95 frame, full speed | 50 ms | 50 ms | **33 ms** |
| fps, throttled 4× | 10.0 | 10.2 | **12.5** |
| p95 frame, throttled 4× | 200 ms | 217 ms | **133 ms** |

## Do neighbours move aside too much?

Mostly not. Of the 33,942 Commits, 2,830 change the tree at all. In a second of Play, a top-level Directory moves by a median of 2% of the tree's width.

Six Commits are the exception: there `tests/` swings by 22% to 60% of the tree's width, and `django/` and `docs/` with it. In five of them, a new top-level Directory pushes the others on in the packing order:

| Commit | Date | New | `tests/` moves by |
|---|---|---|---|
| `f69cf70e` | 2006-05-02 | `examples/`, `extras/` | 22% |
| `22587230` | 2007-02-12 | `scripts/` | 25% |
| `97cb07c3` | 2008-08-23 | none, 188 Changes | 26% |
| `2f34d70b` | 2011-01-21 | `.tx/` | 60% |
| `2d0dead2` | 2015-07-01 | `js_tests/` | 30% |
| `551f644b` | 2020-01-24 | `.github/` | 47% |

`.tx/` and `.github/` have one File each but come first by Path, so everything is packed around them. This comes from the order in ADR 0006, not from this change, which leaves every circle where it was.
