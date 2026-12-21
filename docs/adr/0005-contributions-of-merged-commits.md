# Credit merged work to its Authors, beside the first-parent history

The playback stays first-parent ([ADR 0001](0001-first-parent-history.md)), but that alone credits everything a merged branch did to whoever pressed merge, on the day of the merge. So each merge in the History File also lists the commits it brought in, with their own committer date, Author and Files, and the loader turns them into Contributions. The tree shown at a Commit does not change.

- **Which merge brought a commit in:** the first Commit on the main line that can reach it. Merge commits inside a branch are not Contributions.
- **Which Files a merged commit touched:** a path in it is traced back through the branch's own renames, to the Commit the branch started from or to the commit that added the file. A file added on the branch is the File at its Path in the merge. If the branch's renames lead to one File and the merge shows another at that Path (git finds renames per diff, so the two can disagree), the commit is credited with both.
- **A file that never reached the main line** has no id. The Contribution still counts, without that file.
- **The merger** is credited only with Files the merge changed and no merged commit touched, such as a conflict fixed in the merge. The loader derives this, so the History File does not store it.

## Considered Options

- **All commits as Commits:** rejected in ADR 0001, since the tree would jump between branches.
- **The merge's Changes split over the branch's Authors, on the day of the merge:** smaller, but puts the work at the wrong time.
- **Matching merged commits to Files by path alone:** simple, but silently loses the credit for every file renamed later on the branch.

## Consequences

A squash merge has one parent, so it stays one Contribution by its Author: git no longer knows who else worked on it. A conflict fix in a File that a merged commit also touched is not credited to the merger. History Files grow with the number of merged commits.
