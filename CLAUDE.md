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

## Regenerating example History Files

`pnpm run examples:regen` output depends on the git version (rename detection differs between releases), and CI byte-compares it. Regenerate only with the git of the CI `ubuntu-latest` runner (see the `git --version` line in an `example (...)` job log; 2.56.1 at the time of writing), never with a local git. If a runner image update turns the `example (...)` jobs red, regenerate the files from the runner's output.
