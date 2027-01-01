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

## Amendment: Heat by person (issue #55)

The tree now shows who works where and how recently, so colour has to say who. This **replaces the palette above and the Heat colour of Directories**. The maintainer picked it on the design canvas.

- **Hue** is the person with the largest share of the File's Heat, in the person colours of the lists (the top three Authors, grey for the others, white for a selected Author outside the top three).
- **Brightness** is the File's Heat, with the same half-life, scale and saturation. Along the scale there are four evenly spaced shades, mixed in sRGB: 55% of the colour on the ground `#0c0f13`, 78%, the colour itself, and 60% towards white.
- **What counts:** one bump per Contribution and File (it was per Change, so merged work now counts commit by commit), limited to the selected Author, Directory and period.
- **Floor:** a File with any counted Contribution is never darker than the first shade, so someone who stopped contributing years ago does not get a blank tree. A File with none is `#434e5b` (it was `#27303b`, which could not be seen on the ground of nested Directories).
- **Directories** are a neutral `#5b6d80` and do not glow, as one hue for a whole Directory would hide who works where inside it.

The half-life, the scale and the Change effects stay. Rejected: keeping the icon colours and showing the selected person's Heat in them, because someone whose last Contribution is years old then has a blank tree. The consequences below about saturated Directories and the icon's colours no longer apply.

## Amendment: the top three in view (issue #97)

The person colours went to the three Authors with the most Contributions of all time, whatever was shown, and a File's hue to the Author with the largest share of its Heat. So the tree and the lists ranked people differently. The tree, the Timeline's bars and the lists now all **count Contributions**. This **replaces whose hue a File gets and who gets a colour** above:

- **A File's hue** is that of the Author with the most counted Contributions to it; of equal counts, whoever got there first. Brightness is still its Heat.
- **The top three** are the first three in Who: the Authors with the most Contributions in the period and the selected Directory. They are worked out again with every answer, and the tree, the lists, the key and the Timeline's bars all use the same three.
- **A selected Author does not change them**, as the lists still show everyone.
- **Whoever stays in the top three keeps their colour**, even when their order changes, and a newcomer gets the colour of whoever left. So a colour depends on what was shown before, and the key's order can differ from Who's: that is the price for people not swapping colours during Play or a drag. A newly opened repository starts afresh.
- **Three stays the limit**, as more colours can't be told apart by colour-blind people.

Rejected: the three who lead the most Files, by Heat share. It coloured much more of a large repository (41% of django's Files), but the coloured people could be far down the list, which was unintuitive. The price is that nearly all of django is grey at all time.

## Amendment: a fixed colour per Author (issue #104)

One colour could be one person in 2012 and another in 2020. The maintainer now wants a colour to always mean the same person. This **replaces the rule above on keeping and passing on colours**; still only the top three in view are coloured.

- **Every Author has a colour of their own**, never given to anyone else in the repository. It depends only on the History File, not on what is or was shown.
- **Whoever is ever in the top three of the whole repository**, for any period from the first Commit, gets the first colours, most Contributions first, then everyone else in the same order. At most eight Authors per Example Repo are ever in it.
- **The first eight colours are well apart**, chosen by a search in OKLab: at least 18 (times 100) with full colour vision, 10 with red- or green-blindness and 8 with blue-blindness. The first three, which all time shows, are at least 23, 20 and 15 apart. They differ in lightness too, as hue alone does not separate eight colours for colour-blind people. Sixteen more colours follow, then generated ones.
- **The top three are listed in Who's order** in the key and the bars, as places no longer carry a colour.

The price: inside some Directories, two of the three can have similar colours, and the lighter and darker colours can look a little more or less hot than they are.

## Amendment: the lists are sorted by Heat (after issue #104)

Who and Where were sorted by Contributions, so the brightest parts of the tree could be far down Where, and people who left years ago came first in Who. The maintainer now wants both **sorted by Heat, highest first**, and Where before Who.

- **An Author's or a place's Heat** is that of its counted Contributions, with the half-life above, at the end of the period. Each Contribution is one bump however many Files it touches, as in the counts, so one reformatting commit does not outweigh months of work. For a File it is the Heat the tree shows.
- **The rows show both**: the bar is the Heat ("Recent"), the number the Contributions ("Total").
- **The top three still go by Contributions**, for the Timeline's bars, the key and all colours. This replaces "the first three in Who" and "listed in Who's order" above. The headline counts Contributions too.

The price: the coloured people need not be first in Who, and whoever is first there can be grey.

## Amendment: the top three by Heat

With the lists sorted by Heat, the coloured people could be anywhere in Who, and whoever was first there could be grey. The maintainer now wants **the first three in Who** coloured. This **replaces "the top three still go by Contributions"** and its price above.

- **The top three** are the Authors with the highest Heat in the period and the selected Directory, in Who's order, for the tree, the lists, the key and the Timeline's bars. The headline still counts Contributions.
- **A File's hue** is again that of the Author with the largest share of its Heat, not the most Contributions to it; of equal shares, whoever got there first. It went by Contributions only to match the lists, which now go by Heat.
- **The person named and coloured for a place** in Where, and named in the tree's panel, is also the one with the largest share of its Heat ("lately", not "most by").
- **Three stays the limit.** Five would colour few more Files (express 7% instead of 5%, flask 76% instead of 75%, django 29% instead of 18%), and two of the five would look alike for about 40% of the Timeline.
- **Colours stay fixed per Author.** The top three of all time get the first three colours, then whoever is ever in the top three for a period from the first Commit, most Contributions first, then everyone else.

The price: far more people are ever in the top three (137 in express, 71 in flask, 35 in django, where it was at most eight), so not all of them get one of the first eight colours, and at some points in time two of the three look alike. Fewer Files have a colour in some repositories, as Files no one has touched for years belong to people no longer in the top three: at the end of express 5% instead of 85% and of flask 75% instead of 91%, but of django 18% instead of 13%.

## Amendment: rows of Where flash with the tree

A row of Where flashes faintly in the ring's colour, fading in 350 ms, when the tree's effects start on its File or on anything under its Directory. It follows the effects, not the lists' refresh, so jumps, scrubbing backwards and Play with Reduce Motion behave as in the tree.

Rejected: listing only Files in Where, so that a flash points at exactly one Node. In django, express and flask, release notes, CI config and manifests lead such a list.

## Amendment: closed Directories show Heat (issue #125)

The tree is now circles in circles ([ADR 0006](0006-nested-circles-to-zoom-into.md)), and Files too small to see are not drawn. This **replaces the neutral colour of Directories**, and the size of some Change effects:

- **A closed Directory**, whose largest child is too small to show, is filled with the colour of its Heat, by the same rule as its row in Where. The one hue no longer hides who works where inside it, as that could not be seen anyway. The fill is 60% opaque and has the outline of an open one, so that it does not pass for a File.
- **An open Directory** is an outline in a neutral `#8fa9c2`, with next to no fill. The colour of its Heat fades as what is in it appears.
- **Outside the selected Path**, closed Directories are grey like the Files there. One that the selected Path is in shows the Heat of the selection.
- **There are no edges.**
- **Change effects have the same size on screen at every zoom.** A Change to a File too small to see sends out its ring from the smallest visible Directory it is in, whatever kind of Change it is, once per Directory and Commit. If that is only the Root there is no ring, as it would not say where the Change is.
- **With Reduce Motion there are no effects**, also when the Timeline is dragged.
- **Rows of Where flash** for every Change under them, also for one too small to see in the tree.

## Amendment: one highlight colour (after issue #127)

At most three Authors could be told apart, and in a large repository most Files belonged to none of them (at the end of express 95% were grey). The maintainer compared a prototype with a single highlight colour (PR #138) on the Pixel 7a and picked it. This **replaces every colour per person** above: the amendments about the top three, and hue as "who".

- **While nothing is selected**, everything counted is blue `#4c8fd6`: the tree, the dots and bars of Who and Where, and the Timeline's bars.
- **With an Author, a Directory or a File selected**, what is counted is what is selected, so the tree, Where and the Timeline are amber `#ffb13d`. In Who only the selected Author is. A Period alone is not a selection.
- **Brightness is still Heat**, in four shades of the colour in use.
- **Who works where** is said in words: in Where, the tree's panel and the headline. There is no key of people.

Blue and amber stay apart with every common kind of colour blindness. The price: without selecting someone, the tree no longer shows that one person works here and another there, and two people's areas cannot be seen side by side.

## Amendment: the headline goes by Heat (issue #164)

The headline named the two Authors with the most Contributions, so it could name someone who was far down Who. The maintainer decided that the main question is "who is active now, and where?". This **replaces "the headline still counts Contributions"** above:

- **The headline names the first two of Who and the first of Where**, so by Heat at the end of the period. With an Author selected, it names the first of Where for them. The number of people and of Contributions, and an Author's busiest year, are in the line below.
- **It says "last active", not "now"**, as Heat never reaches zero: a repository nobody has touched for years still has a first person. For a period it adds the month the period ends in.
- **The people and the place are named apart**, as the first place need not be where the first people worked most.

## Amendment: the family look's ground (issue #192)

With the look shared with Structra and Trace Map, the ground is `#13171d`. The darker two of the four shades are mixed from the new ground. Colours, scale and effects stay.

## Considered Options

- **Blackbody palette** (slate, red, orange, yellow-white): reads as temperature to everyone, but doesn't fit the brand. The icon colours were picked over it, so "hot = green" was judged readable enough.
- **Other half-lives** (3 to 180 days on the slider, 30 days the starting value): 90 days was picked. The longer the half-life, the longer a worked-on area stays warm.
- **Other effect lengths** (1× and 2× of the lengths above): 0.5× was picked.
- **Saturation at 4 or 16 fresh Changes, and edges tinted by Heat:** offered but left at the defaults.

## Consequences

The palette, half-life and effect lengths are constants, cheap to change later, unlike the shape of Heat itself (a sum of halving bumps per Change). If a real icon is made, its colours replace these stops. A 90-day half-life on an absolute scale keeps busy Directories, and the Root above all, saturated most of the time. That is expected, since a Directory counts every Change under it.
