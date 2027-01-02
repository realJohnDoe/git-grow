# Product

<!-- impeccable:product-schema 1 -->

Domain terms (Contribution, Author, Period, Heat, History File and so on) are defined in [`GLOSSARY.md`](GLOSSARY.md); decisions are in [`docs/adr/`](docs/adr/).

## Platform

web

## Users

**Primary: people on a team's repository.** Maintainers, leads and team members who open their own repository to learn who worked where and when, and come back with new questions.

They need git, Node.js and pnpm to make a History File. The Example Repos, and Joe's workshop, an Example Project of several repositories, let anyone look around before doing that.

## Product Purpose

git-grow plays back a repository's history as a growing tree of directories and files. Its main question is "who is active now, and where?", where "now" is the end of the Period. The second is "how did this change over time?".

It succeeds when someone on a team can open their own repository and get a clear, correct answer to both for any Author, Directory and Period.

## Positioning

- **People, places and time are on screen together, and selecting one filters the others.** One highlight colour marks what is selected in the tree, the lists and the Timeline.
- **Credit goes to whoever did the work.** Merged work counts for its Authors on its own dates, not for whoever pressed merge, except an Agent's work, which counts for the person who merged it ([ADR 0005](docs/adr/0005-contributions-of-merged-commits.md)).
- **The tree is the repository exactly as it was at each Commit.** A Commit always looks the same, however you got there ([ADR 0001](docs/adr/0001-first-parent-history.md), [ADR 0006](docs/adr/0006-nested-circles-to-zoom-into.md)). Files too small to see are not drawn; their Directory stands for them until you zoom in.
- **Your repository stays with you.** The History File is made locally, read in the browser and never uploaded ([ADR 0002](docs/adr/0002-cli-and-static-site.md)).

## Operating Context

- The site is static, on GitHub Pages: <https://realjohndoe.github.io/git-grow/>. It opens on the first repository in `examples/repos.toml`.
- To see their own repository, a user clones git-grow, runs the CLI on a local clone, then chooses the History File on the site or drops it on the page.
- Several History Files chosen or dropped together are shown as one Project, with a circle per repository ([ADR 0007](docs/adr/0007-several-repositories-as-one-project.md)).
- While own files are shown, a Repos panel adds, updates and removes repositories, renames the Project, takes an End Date for one that has left it and saves the Project as one file.
- If one person shows up as several Authors, a `.mailmap` in the repository merges them.
- The reference device is the maintainer's Pixel 7a.

## Capabilities and Constraints

- Playback, a Timeline to drag or tap, a date field, selection of an Author, Directory or File from the lists, which find a Directory or File by name at any depth, or a Directory or File from the tree with a tap that goes one level in or out, and pan and zoom. The Period always starts at the first Commit.
- The address holds the Example Repo or Example Project and what is selected in it, so an answer can be shared as a link, and Back undoes a choice. An Author is in it by name, and by email address only where several share the name. Nothing of a user's own History File is in the address.
- **No server, accounts or cloning by URL.** The browser downloads or reads a whole History File, so its size matters on a phone.
- A History File, and so a Project File, works only with the version of git-grow that made it. It holds commit hashes, dates, author names and email addresses, and file paths, but no file contents.
- Only first-parent Commits are replayed. A squash merge counts as one Contribution by its Author, because git no longer knows who else worked on it.
- Repositories range from a handful of Authors to thousands: django has 3,427. Names and lists must cope with both.
- Authors have no colours of their own. One colour shows Heat, another what is selected ([ADR 0004](docs/adr/0004-heat-and-change-styling.md)).

## Brand Commitments

- **Name:** git-grow, in lower case.
- **Logo:** a tree growing outwards, green `#70e97a` on the page's background: `public/logo.svg`, and with fewer, thicker branches at small sizes `public/favicon.svg`. Drawn after the maintainer's own design.
- **Description:** "Watch a repository grow, and see who worked where and when."
- **Voice:** short, plain sentences that say what happened and what to do next, with the glossary's terms.
- **Family look**, shared with Structra and Trace Map: IBM Plex, one flat dark surface separated by space and hairlines, and large rounded controls. The tokens are in `src/ui/family.css`, the same file in all three; each tool keeps its accent, logo and drawing.

## Evidence on Hand

- **Real data:** History Files of excalidraw, git-grow, meridian, flask, express, django and react and a Project File of Joe's workshop in `examples/`, pinned in `examples/repos.toml`, with sources and licenses in `examples/NOTICE.md`.
- **Performance:** measurement runs in `docs/measurements/`.
- **Design reviews:** critiques of 2026-12-22 in [#71](https://github.com/realJohnDoe/git-grow/issues/71) and [#91](https://github.com/realJohnDoe/git-grow/issues/91), including the findings not filed as issues.
- **Absent, and not to be invented:** testimonials, usage numbers, user research.

## Product Principles

1. **The tree draws people in; answers keep them.** The first seconds belong to the growing tree. Once someone interacts, clear answers to who, when and where come first.
2. **One answer everywhere.** The headline, tree, lists and Timeline always describe the same selection, count the same thing and use the same colours.
3. **Credit people correctly.** Never show work under the wrong person, place or date, and make Authors with the same name tellable apart. An Agent's work is credited to who merged it, and is marked. Bots are listed apart from people.
4. **Phone first.** Every feature works by touch on the reference phone. Hover and extra width are a bonus.
5. **Be honest about limits.** Say what is loading, what failed and what the data cannot show.

## Accessibility & Inclusion

Standing requirements for all future work, not a claim that the app already passes:

- **WCAG 2.2 AA**, including text contrast of at least 4.5:1, full keyboard use, visible focus and support for Reduce Motion.
- **Touch targets of at least 44 × 44 px.**
- **What is selected stays distinguishable with colour blindness** from what is not.
