# Profile: where django's frame goes

For #33, between measurement runs 2 and 3 (run 3 is #15). Run 2 said django steps at 2.2 fps and that the layout recompute (66 ms per Commit step) and the draw (97 ms per frame) explain only part of a 460 ms frame. This profiles the frame to account for the rest.

## Method

`pnpm run profile django` (new, `scripts/profile.ts`): an unminified build, the same page, viewport, software WebGL, 4× CPU throttling and stepping (4 Commits per second) as `pnpm run measure`, for 20 s. It records:

- the CDP sampling profiler on the page's main thread, summed as inclusive time per function (the app's and Pixi's phases) and self time per function;
- a Chromium trace of all processes, for what the main thread waits on and how busy the GPU process is.

This container is slower than run 2's: `pnpm run measure django` gave 1.4 fps here (layout recompute 113 ms per Commit step, draw 141 ms per frame) against 2.2 fps in run 2, and the profiler costs a little more (1.9 fps). The shares below held within a point or two over four runs, so they are the numbers to read, not the milliseconds.

At django's last Commit there are 7,089 Files and 3,273 Directories: 10,362 circles and 10,361 edges, each its own `circle`/`fill` or `moveTo`/`lineTo`/`stroke` call.

## Where the main thread goes

The page's main thread is busy 100% of the time; the GPU process 23%. So the main thread is the limit.

| Share of main thread | What | Where |
|---|---|---|
| **32%** | Pixi render | `renderer.render`, run by the ticker |
| 25% | of which: tessellating the `Graphics` into triangles | `buildContextBatches`; `triangulate` alone (the circle fans) 12% |
| 5% | of which: GL upload and draw calls | `execute`, `bufferSubData` |
| 3% | of which: batching | `break` |
| **26%** | Building the `Graphics` (`drawNow`) | `src/main.ts` |
| 8% | of which: `stroke` per edge (a stroke style object per call, `toStrokeStyle` 4%) | |
| 7% | of which: `pos`, a Map lookup and a new object per Node, two per edge and two per circle | |
| 6% | of which: `Motion.at` (a new Map of every Node each frame) and the Directories and edges of a Commit (`tree.edgesAt`, once per Commit) | |
| 4% | of which: `fill` | |
| **~12%** | Layout recompute per Commit step (the rest of `commit`) | `Motion.go` 10%, of which `layoutAt` 7% (`d3-hierarchy`); `filesAt` 0.5% |
| **23%** | Waiting for the GPU process: `GLES2::ReadPixels` | headless Chromium only, see below |
| **7%** | Garbage collection | the Maps and Position objects made per frame |

### Half the `Graphics` builds are not shown

`commit()` (the slider's `input` handler) calls `draw()`, and the ticker calls `draw()` again on the next frame while the tween runs, before Pixi renders. `drawNow` under `commit` is 15.5% of the main thread, more than half of all `drawNow` time. At high frame rates that first build is always thrown away. At django's 2 fps the frame is longer than the 350 ms tween, so the ticker finds the tween over and skips its draw, and what is rendered is the build from `commit`, at the tween's start: the tween is not seen at all.

### `ReadPixels` is the software renderer, not the app

23% of the main thread (throttled; 54% unthrottled) is `GLES2::ReadPixels`, inside the compositor's `Commit`: headless Chromium copies the WebGL canvas back every frame and blocks until SwiftShader in the GPU process has drawn it. It is about 90 ms per frame whether the CPU is throttled or not, because the GPU process is not throttled. For flask it is about 9 ms per frame, so it scales with the triangles drawn. On a phone with a GPU this wait mostly goes away, so it is the "software renderer" cost run 2 mentions, and the container overstates it. The triangle count still matters on a phone, through the tessellation above.

### Unthrottled

Without throttling django runs at 6 fps. JS shrinks about 4×, the `ReadPixels` wait does not, and it becomes half the main thread; the order of the JS costs stays the same (render 19%, `drawNow` 12%, `Motion.go` 4%, GC 9%).

## What this says about the directions in #33

1. **Rebuilding and re-tessellating 20,000 shapes per frame is the largest cost**: building the `Graphics` (26%) plus tessellating it (25%), about half the main thread. Reusing display objects that Pixi does not re-tessellate (sprites or a `ParticleContainer` for the circles, one mesh or one path for the edges with only positions updated) attacks both at once. Drawing fewer Nodes (culling, merging Files when zoomed out) cuts it in proportion.
2. **Stop drawing in `commit()`**: let the ticker draw. It saves up to 15% of the main thread for no new design, and makes the tween visible at low frame rates. The cheapest change here.
3. **Cheaper per-frame bookkeeping**: `pos`, `Motion.at` and GC are about 20% together, from making Maps and objects for every Node every frame. Typed arrays indexed by Node would remove most of it, and fit direction 1.
4. **The layout recompute is about 12%**, and only once per Commit step. Worth doing after the above, not before.
5. **Parse** was not profiled here; it costs at load, not per frame.

Whether django is smooth enough on the Pixel 7a still needs the maintainer's reading; this run only says where the container's frame goes.
