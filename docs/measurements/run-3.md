# Measurement run 3: all features, django

Issue #15. The same script and method as [run 2](run-2.md) (`pnpm run build && pnpm run measure structra flask express django`; headless Chromium, CPU throttled 4×, software WebGL, 412×915 touch viewport, 4 Commits per second for 30 s, heap after a forced collection), with the features that #54–#57 added: the Timeline period, Heat by person, the who, where and when screens side by side, and the Author lines removed.

The script gained one measurement for this run (#15): **Pick**, the time from a tap on the first unselected row of the Who list (a person) or the Where list (a Directory) to the first DOM change it causes (**lists**), and to the next animation frame, which draws the tree from the same answer (**tree**). The answer is computed synchronously in the tap, so the two are the same task and the next frame. Each pick is cleared with Show everything, untimed. Median of 5. Run 1 and run 2 did not record it.

## Machine and noise

Two runs back to back on the same machine, this session: **A** and **B**. Other sessions were loading the 4-core machine throughout: the 1-minute load average was 6.1 before and 9.6 after run A, and 7.8 before and 8.2 after run B. Treat the timings as noisy. Run B's django numbers are up to 1.5× run A's, and the interaction times move with load. Run 2 was measured on a different machine state and its load was not recorded, so the comparison with run 2 below is for orientation, not a like-for-like.

The frame cap here is 60 Hz (p95 frame 16.7–16.8 ms for structra, flask and express), so their fps read as "at the display rate", not as a headroom measure.

## Results

Load is fetch, parse and first frame, in ms. Stepping is 4 Commits per second for 30 s.

| Repo | Commits | Files | History File | Load (A / B) | fps (A / B) | p95 frame (A / B) | JS heap |
|---|---|---|---|---|---|---|---|
| structra | 82 | 287 (230 at the last Commit) | 99 KiB | 882 / 591 ms | 59.0 / 58.3 | 16.8 / 16.8 ms | 7.1 / 7.4 MiB |
| flask | 2268 | 496 (235 at the last Commit) | 1652 KiB | 333 / 379 ms | 59.5 / 59.6 | 16.7 / 16.7 ms | 10.2 MiB |
| express | 3909 | 774 (214 at the last Commit) | 2063 KiB | 300 / 378 ms | 59.9 / 59.0 | 16.8 / 16.8 ms | 11.4 MiB |
| django | 33942 | 9480 (7089 at the last Commit) | 22796 KiB | 2011 / 2726 ms | 12.4 / 7.1 | 183.4 / 283.4 ms | 65.0 / 64.9 MiB |

Interactions, medians, ms (A / B). Select is the tap on the middle of the canvas to the panel; Jump is a Timeline jump between the first and the last Commit to the settled frame.

| Repo | Select | Jump | Pick a person: lists / tree | Pick a Directory: lists / tree |
|---|---|---|---|---|
| structra | 49 / 72 | 362 / 354 | 18 / 30 · 16 / 23 | 11 / 18 · 8 / 15 |
| flask | 88 / 117 | 360 / 362 | 17 / 21 · 24 / 28 | 31 / 36 · 48 / 61 |
| express | 111 / 183 | 358 / 361 | 23 / 29 · 29 / 37 | 30 / 33 · 50 / 55 |
| django | 757 / 432 | 371 / 373 | 84 / 132 · 60 / 111 | 568 / 622 · 449 / 490 |

Layout and draw, per Commit step and per frame (A / B):

- structra: recompute 1.3 / 1.3 ms; draw 0.5 / 0.4 ms.
- flask: recompute 1.9 / 2.2 ms; draw 0.5 / 0.5 ms.
- express: recompute 1.8 / 2.0 ms; draw 0.4 / 0.5 ms.
- django: recompute 53.1 / 67.2 ms (p95 78.0 / 119.4 ms); draw 24.0 / 46.6 ms (p95 71.0 / 116.4 ms), 30% / 33% of a 80.4 / 141.8 ms frame.

## Against run 2

Run 2's numbers are not re-run; they are quoted from [run 2](run-2.md).

- **History File sizes are not comparable.** They grew after the Author feature (89c91ec) put who-data in the file: structra 64 → 99 KiB, flask 913 → 1652 KiB, express 1319 → 2063 KiB, django 20.4 → 22.8 MiB. The run 3 sizes are the baseline for the compact-format ticket (#16).
- **Select** was 26–30 ms in run 2 and is 49–183 ms for the three small repos here, and 432–757 ms for django. The machine load was higher in this run, and the run does not separate load from code, so these are not a regression claim.
- **Load** for django is 2.0–2.7 s here against 3.5 s in run 2; for flask and express it is 0.3–0.4 s against 0.2 s. Again, the machine differs.

## Does django step smoothly?

No. It steps at 7–12 fps with a p95 frame of 183–283 ms. Up to express (3.9k Commits, 774 Files, all features) the stepping holds the display rate; the size at which it stops is between that and django (34k Commits, 9.5k Files), which was not measured in between.

The cost that comes next is the **layout recompute** on each Commit step: 53–67 ms on average, 78–119 ms at p95, against 24–47 ms of draw per frame. That is the larger of the two measured costs in both runs, and it runs as a stall on the step's frame. **Cheaper layout step** addresses it. **Draw fewer Nodes** addresses the draw, which is the second cost. The two measured parts do not cover the whole 80–140 ms frame; the rest is the software renderer, as in run 2, and JS timing does not split it out.

Two follow-ups, filed under the map with these numbers:

- **Cheaper layout step**: the recompute on each Commit step, as above.
- **Directory pick on django**: 449–568 ms to the lists and 490–622 ms to the tree, against 60–84 ms for a person pick. `ask()` in `src/main.ts` runs `contributions.query` and `buildFileHeat` synchronously on each pick, so the cost is in the answer, not in the drawing. Neither planned ticket addresses it, and the cause is not profiled yet.

Select on django (432–757 ms) is also far above its frame budget. It was not investigated here.

## Decision left to the maintainer

Open django with `?fps` on the Pixel 7a and note the numbers in #15 (Decision needed there). The numbers above are the baseline for the compact History File ticket (#16): django's file is 22.8 MiB and loads in 2.0–2.7 s on this machine.
