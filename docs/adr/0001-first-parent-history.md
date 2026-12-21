# Replay only the first-parent history

The app shows the repository as it was after each commit, so the sequence of commits must be one in which each snapshot grows out of the previous one. We replay only the first-parent chain (`git log --first-parent`): each step is what the main branch looked like after a push or merge, and a merged branch's changes arrive together in its merge commit.

## Considered Options

- **All commits in date order**: every snapshot is correct on its own, but the sequence jumps between branches, so files flicker in and out whenever a feature-branch commit sits between two main-line commits.
- **All commits with merge diffs (`-m`)**: correct but much larger, and still interleaves branches.

## Consequences

Individual commits on feature branches are invisible; only their merge shows (who made them is recorded beside it, see [ADR 0005](0005-contributions-of-merged-commits.md)). Squash and rebase workflows lose nothing. Changing this later means a new History File format and regenerated Example Repos.
