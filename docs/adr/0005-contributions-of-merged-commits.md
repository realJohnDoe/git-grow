# Credit merged work to its Authors, beside the first-parent history

The playback stays first-parent ([ADR 0001](0001-first-parent-history.md)), but that alone credits everything a merged branch did to whoever pressed merge, on the day of the merge. So each merge in the History File also lists the commits it brought in, with their own committer date, Author and Files, and the loader turns them into Contributions. The tree shown at a Commit does not change.

- **Which merge brought a commit in:** the first Commit on the main line that can reach it. Merge commits inside a branch are not Contributions.
- **Which Files a merged commit touched:** a path in it is traced back through the branch's own renames, to the Commit the branch started from or to the commit that added the file. A file added on the branch is the File at its Path in the merge. If the branch's renames lead to one File and the merge shows another at that Path (git finds renames per diff, so the two can disagree), the commit is credited with both.
- **A file that never reached the main line** has no id. The Contribution still counts, without that file.
- **The merger** is credited only with Files the merge changed and no merged commit touched, such as a conflict fixed in the merge. The loader derives this, so the History File does not store it.
- **An Agent's work is the merger's** (amended 2026-12-26). A merged commit by an Agent such as Claude is a Contribution by whoever merged it, on its own date and with its own Files, "because people are still responsible for merging AI code". It keeps the Agent's name, and the app says how much of a person's work was with one. The Agent's commits name no person themselves, so without a merge by a person (a commit made on the main line, a squash merge, a merge by an Agent or a Bot) the work stays under the Agent, whatever its address, and is listed with the Bots. The loader does this, so the History File says what git says.
- **A Bot's work stays its own**, listed and counted apart from people.
- **Agents and Bots are known by their whole name**, or for Bots an ending in `[bot]`. django has a person called Claude Paroz, and an Agent can commit with a person's address.

## Considered Options

- **All commits as Commits:** rejected in ADR 0001, since the tree would jump between branches.
- **The merge's Changes split over the branch's Authors, on the day of the merge:** smaller, but puts the work at the wrong time.
- **Matching merged commits to Files by path alone:** simple, but silently loses the credit for every file renamed later on the branch.
- **A row for each person and their Agent ("Claude, merged by …"), or one group for Bots and Agents together:** rejected, as the person who merges the work answers for it.

## Consequences

A squash merge has one parent, so it stays one Contribution by its Author: git no longer knows who else worked on it. A conflict fix in a File that a merged commit also touched is not credited to the merger. History Files grow with the number of merged commits.
