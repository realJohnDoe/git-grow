# Measurement run 1: structra

First measurements, before more features pile up (issue #7). Produced by `pnpm run build && pnpm run measure`, at commit `d2a688e` plus the fps overlay and the script.

**Read these as a baseline, not as phone numbers.** They come from headless Chromium in a shared cloud container, with the CPU throttled 4× (CDP `Emulation.setCPUThrottlingRate`), WebGL on software rendering (SwiftShader), a 412×915 viewport. Four structra runs gave 49.6 to 51.6 fps and loads of 184 to 257 ms, so expect about a couple of fps and tens of ms of noise. The tables are from the last run. The Pixel 7a reading is still the call: the `?fps` overlay shows the same fps there (see the open question in the issue).

Stepping: 4 Commits per second for 30 s, back and forth over the whole history, so a tween (350 ms) is always running.

The JS heap is read after forcing a garbage collection, so it is what stays live. (Without that it swung between 8 and 130 MiB from run to run.)

## structra

| Repo | Commits | Files | History File | Load | fps | JS heap |
|---|---|---|---|---|---|---|
| structra | 82 | 287 (230 at the last Commit) | 64 KiB | 194 ms (fetch 66, parse 34, first frame 94) | 50.1 (p95 frame 33.4 ms) | 5.6 MiB |

Load starts when the app begins fetching the History File, so it leaves out loading the page and starting Pixi. *Fetch* includes `JSON.parse`; *parse* is `loadHistory` plus `buildTree`; *first frame* runs until after the first render.

### The layout's share of a frame

- **Recompute** (`Motion.go`, once per Commit step: `layoutAt` plus building the tween): 1.3 ms mean, 3.3 ms p95.
- **Draw** (`drawNow`, every frame during a tween: `Motion.at` plus rebuilding the Pixi `Graphics`): 2.0 ms mean, 5.9 ms p95, 10% of a 20.0 ms frame.
- The rest of the frame is the browser and the software renderer, which no JS timing here separates out. On the Pixel 7a the GPU does that part, so the real split may differ.

The deterministic layout is cheap: `layoutAt` alone is 0.4 ms on 200 Files at full speed and runs once per Commit change, not per frame. On structra nothing in the layout is a bottleneck, and the frame is under 20 ms on average.

## Beyond structra: what happens as repos grow

Not asked for here (issue #10 is the flask and express run), but the same script was run on them and the draw cost stands out, so it is recorded. Same method, one run each.

| Repo | Commits | Files | History File | Load | fps | JS heap |
|---|---|---|---|---|---|---|
| flask | 2268 | 496 (235 at the last Commit) | 913 KiB | 1223 ms (fetch 78, parse 810, first frame 335) | 5.3 (p95 frame 266.7 ms) | 16.6 MiB |
| express | 3909 | 774 (214 at the last Commit) | 1319 KiB | 1160 ms (fetch 116, parse 722, first frame 323) | 4.0 (p95 frame 483.4 ms) | 21.3 MiB |

- flask: recompute 2.9 ms mean; draw 69.1 ms mean (37% of a 187.4 ms frame).
- express: recompute 3.1 ms mean; draw 102.9 ms mean (41% of a 252.7 ms frame).

Django (20 MB History File) was not run.

## On the Pixel 7a

Read by the maintainer from the PR preview with `?fps`, stepping through the Commits:

| Repo | fps | Feel |
|---|---|---|
| structra | 60 | very smooth |
| flask | 15 to 20 | reasonable |
| express | 15 to 20 | reasonable |
| django | does not load | unusable |

The phone is faster than the throttled container for flask and express (4 to 5 fps there), so the container is a pessimistic stand-in, but it ranks the repos the same way. Django's 20 MB History File was not measured in the container; why it fails to load on the phone is not yet known (download, `JSON.parse`, `buildTree` memory and time are the suspects).

## Bottlenecks

The layout is not one. Two costs in the data path are, and both grow with the number of Commits rather than with the number of Files:

1. **`History.filesAt(index)` replays the history from Commit 0 on every call**, and `drawNow` calls it every frame. On express, unthrottled, it takes about 24 ms; `layoutAt` takes 0.4 ms. At 4× throttling that is the ~70 to 100 ms draw above.
2. **`buildTree` materialises a snapshot of every File and Directory for every Commit** (`dirsByCommit`, `filesByCommit`). That costs 720 to 810 ms of parse on flask and express (unthrottled, `buildTree` alone is about 190 ms on express). The live heap stays modest (17 to 21 MiB), though the snapshots produce a lot of garbage.

Filed as #27 and #28, blocking the select (#8) and timeline (#9) tickets.
