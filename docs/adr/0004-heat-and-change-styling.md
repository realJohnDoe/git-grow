# Heat in the icon colours, a 90-day half-life, and short Change effects

Heat and the four kinds of Change share the same visual channels, so we settled them together. The maintainer played the styling prototype (issue #11, code on the `prototype/styling-11` branch) on structra on the Pixel 7a and picked:

- **Palette: the app icon's colours**, on the dark background (`#0c0f13`). A Node's colour is interpolated in sRGB along cold navy-grey `#34405a`, teal `#139e96`, bright green `#4fe36a` and near-white `#ecfff0`. The stops were taken from the ticket's description of the icon, since no icon file is in the repo yet.
- **Heat scale:** colour from log(1 + heat) / log(1 + 8), so the colour saturates at a Heat of 8 (eight Changes made just now). Cold Nodes keep the first stop and never disappear. Edges stay a neutral grey (`#2a333d`).
- **Half-life: 90 days.**
- **Change effects, all four kept, on Files and Directories**, at half the prototype's lengths:
  - **added** grows in from zero, overshooting slightly (ease-out-back), in 225 ms.
  - **deleted** stays where it died, shrinking and fading, in 325 ms.
  - **modified** sends out a ring in the hottest colour, from the Node's edge to about 12 px further out, fading, in 350 ms.
  - **moved** slides with the layout tween, draws a fading trail from its old place, and is tinted pink (`#ff70d4`) fading back to its Heat colour, in 500 ms.

## Considered Options

- **Blackbody palette** (slate, red, orange, yellow-white): reads as temperature to everyone, but doesn't fit the brand. The icon colours were picked over it, so "hot = green" was judged readable enough.
- **Other half-lives** (3 to 180 days on the slider, 30 days the starting value): 90 days was picked. The longer the half-life, the longer a worked-on area stays warm.
- **Other effect lengths** (1× and 2× of the lengths above): 0.5× was picked.
- **Saturation at 4 or 16 fresh Changes, and edges tinted by Heat:** offered but left at the defaults.

## Consequences

The palette, half-life and effect lengths are constants, cheap to change later, unlike the shape of Heat itself (a sum of halving bumps per Change). If a real icon is made, its colours replace these stops. A 90-day half-life on an absolute scale keeps busy Directories, and the Root above all, saturated most of the time. That is expected, since a Directory counts every Change under it.
