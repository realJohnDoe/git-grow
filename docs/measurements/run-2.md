# Measurement run 2: after #27 and #28

The same script and method as [run 1](run-1.md) (`pnpm run build && pnpm run measure structra flask express django`; headless Chromium, CPU throttled 4×, software WebGL, 4 Commits per second for 30 s, heap after a forced collection), after two changes:

- `History.filesAt` keeps its position and a copy of the Files every 256 Commits, so stepping to a nearby Commit applies a few Changes instead of replaying the history (#27). `main.ts` is unchanged: it already called `filesAt` per frame, which is now cheap.
- `buildTree` takes the lifespans from one pass over the Changes and works out a Commit's Directories and edges from its Files when asked, instead of keeping a list per Commit (#28).

As in run 1 these are container numbers, not phone numbers; the container is the pessimistic one.

| Repo | Commits | Files | History File | Load | fps | JS heap |
|---|---|---|---|---|---|---|
| structra | 82 | 287 (230 at the last Commit) | 64 KiB | 187 ms (fetch 75, parse 6, first frame 106) | 54.8 (p95 frame 33.3 ms) | 5.4 MiB |
| flask | 2268 | 496 (235 at the last Commit) | 913 KiB | 142 ms (fetch 69, parse 35, first frame 39) | 42.0 (p95 frame 33.4 ms) | 6.4 MiB |
| express | 3909 | 774 (214 at the last Commit) | 1319 KiB | 188 ms (fetch 107, parse 51, first frame 30) | 44.5 (p95 frame 33.4 ms) | 7.1 MiB |
| django | 33942 | 9480 (7089 at the last Commit) | 20372 KiB | 2406 ms (fetch 685, parse 1140, first frame 582) | 2.2 (p95 frame 750.0 ms) | 74.5 MiB |

Layout and draw, per Commit step and per frame:

- structra: recompute 1.1 ms; draw 1.2 ms (7% of a 18.2 ms frame).
- flask: recompute 1.9 ms; draw 2.1 ms (9% of a 23.8 ms frame).
- express: recompute 1.8 ms; draw 2.0 ms (9% of a 22.5 ms frame).
- django: recompute 65.7 ms; draw 96.6 ms (21% of a 459.7 ms frame).

## Against run 1

| Repo | fps before | fps now | parse before | parse now |
|---|---|---|---|---|
| flask | 5.3 | 42.0 | 810 ms | 35 ms |
| express | 4.0 | 44.5 | 722 ms | 51 ms |

## Django

Before the changes django did not load. The cost was not only time: `filesAt` took about 10 s per call (unthrottled), and `buildTree` ran out of a 4 GB Node heap, because it kept a list of every living File for each of 33,942 Commits. Now it loads in 2.4 s and holds 75 MiB.

It is still slow to step through (2.2 fps here). With about 7,000 living Files the layout recompute (66 ms) and the draw (97 ms, a `Graphics` rebuilt every frame) are real costs of their own, and the rest of the 460 ms frame is the software renderer drawing thousands of circles and edges. Load is also 2.4 s, of which parse is 1.1 s. Each of these scales with the Files in view, not with the Commits.
