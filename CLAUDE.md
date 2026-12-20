# git-grow

git-grow plays back a repository's history as a growing tree of directories and files. See `GLOSSARY.md` for the domain glossary. It is this repo's `CONTEXT.md`: skills that read or update `CONTEXT.md` should use `GLOSSARY.md` instead.

Decisions are recorded in `docs/adr/`.

## Planning: wayfinder map on GitHub Issues

Planning lives on GitHub Issues in `realJohnDoe/git-grow`:

- The map is the issue labelled `wayfinder:map`. Its tickets are sub-issues.
- Ticket type labels: `wayfinder:research`, `wayfinder:prototype`, `wayfinder:grilling`, `wayfinder:task`.
- Blocking: GitHub's native issue dependencies.

When a ticket closes, add its line to the map's "Decisions so far".

## Workshop labels

Before creating, labelling or ordering a ticket, or opening a PR, follow the [workshop](https://github.com/realJohnDoe/joes-workshop) plugin's `conventions` skill. Every ticket gets a tier label (`haiku`, `sonnet` or `opus`); the map also gets `plan`. HITL prototyping tickets are `opus`, with the maintainer's part in a `## Decision needed` section.

## Before pushing

Run `pnpm run check` (typecheck, lint, tests, build); CI runs the same on pull requests. Use pnpm, never npm or yarn. TypeScript is pinned to 6.0.x because `typescript-eslint` does not support 7.
