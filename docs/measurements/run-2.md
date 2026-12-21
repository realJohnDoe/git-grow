# Measurement run 2: after #27 and #28

The same script and method as [run 1](run-1.md) (`pnpm run build && pnpm run measure structra flask express django`; headless Chromium, CPU throttled 4×, software WebGL, 4 Commits per second for 30 s, heap after a forced collection), after two changes:

- `History.filesAt` keeps its position and a copy of the Files every 256 Commits, so stepping to a nearby Commit applies a few Changes instead of replaying the history (#27). `main.ts` is unchanged: it already called `filesAt` per frame, which is now cheap.
- `buildTree` takes the lifespans from one pass over the Changes and works out a Commit's Directories and edges from its Files when asked, instead of keeping a list per Commit (#28).

The script now also records two interaction times (#10): **Select**, the time from pointer-up on a tap that selects the Node nearest the middle of the canvas to the frame that shows its panel (median of 5 taps, touch); and **Jump**, the time from a Timeline jump between the first and the last Commit to the first frame after its 350 ms tween (median of 6 jumps). Jump is measured by polling the tween's end, so it is the settled frame to within one frame.

All four repos were re-run together, on one machine, in this session. As in run 1 these are container numbers, not phone numbers; the container is the pessimistic one.

| Repo | Commits | Files | History File | Load | fps | JS heap | Select | Jump |
|---|---|---|---|---|---|---|---|---|
| structra | 82 | 287 (230 at the last Commit) | 64 KiB | 213 ms (fetch 68, parse 10, first frame 135) | 54.4 (p95 frame 33.3 ms) | 6.2 MiB | 25.6 ms | 355.0 ms |
| flask | 2268 | 496 (235 at the last Commit) | 913 KiB | 223 ms (fetch 93, parse 55, first frame 76) | 47.5 (p95 frame 33.4 ms) | 7.3 MiB | 26.1 ms | 359.3 ms |
| express | 3909 | 774 (214 at the last Commit) | 1319 KiB | 237 ms (fetch 135, parse 54, first frame 48) | 44.5 (p95 frame 33.4 ms) | 8.0 MiB | 30.0 ms | 362.6 ms |
| django | 33942 | 9480 (7089 at the last Commit) | 20372 KiB | 3506 ms (fetch 998, parse 1506, first frame 1001) | 2.1 (p95 frame 799.8 ms) | 76.2 MiB | 25.5 ms | 421.7 ms |

Layout and draw, per Commit step and per frame:

- structra: recompute 1.3 ms; draw 1.2 ms (7% of an 18.4 ms frame).
- flask: recompute 1.9 ms; draw 2.1 ms (10% of a 21.0 ms frame).
- express: recompute 2.1 ms; draw 2.2 ms (10% of a 22.5 ms frame).
- django: recompute 63.7 ms (p95 104.5 ms); draw 91.3 ms (19% of a 468.2 ms frame).

Select is about one frame: the panel is shown by the frame after the tap. Jump is the 350 ms tween plus about one frame, so for flask and express the interaction times are the frame budget and the tween, with nothing to fix in them.

## Against run 1

Run 1 did not record Select or Jump, and its numbers come from an earlier run, so the fps and parse columns are a before-and-after comparison, not a same-run one.

| Repo | fps before | fps now | parse before | parse now |
|---|---|---|---|---|
| flask | 5.3 | 47.5 | 810 ms | 55 ms |
| express | 4.0 | 44.5 | 722 ms | 54 ms |

## Bottlenecks

- **flask and express:** none that the frame budget shows. Layout and draw are about 2 ms each per frame, and fps is 44 to 48 (p95 frame 33 ms). Nothing to file for them.
- **django, stepping:** 2.1 fps. The layout recompute (64 ms) and the draw (91 ms, a `Graphics` rebuilt every frame) scale with the Files in view, about 7,000 living Files at the last Commit, and the rest of the 470 ms frame is the software renderer drawing thousands of circles and edges. Tracked in #33, #39, #40 and #41.
- **django, load:** 3.5 s, of which parse is 1.5 s and the first frame 1.0 s. Filed as #42.

## Django

Before the changes django did not load. The cost was not only time: `filesAt` took about 10 s per call (unthrottled), and `buildTree` ran out of a 4 GB Node heap, because it kept a list of every living File for each of 33,942 Commits. It now loads in 2.4 to 3.5 s (the two runs differ in machine load) and holds 75 MiB. The measurement that followed the #27 and #28 change gave 2.4 s and 2.2 fps; this re-run gives 3.5 s and 2.1 fps.

## On the Pixel 7a

Still the maintainer's call (#10, Decision needed): flask and express opened with `?fps` on the phone, stepping and selecting, decide whether the bottlenecks above block the Change kinds and Heat tickets.
