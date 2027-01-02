# git-grow

git-grow plays back a repository's history as a growing tree of directories and files, so you can watch its structure appear, move and die over time.

## Language

### The tree

**Node**:
A File or a Directory in the drawn tree.
_Avoid_: dot, vertex, item

**File**:
One file tracked by git, followed across its whole life. A File keeps its identity when it is moved, so it can have different Paths at different times. A file deleted and later added again at the same Path is a new File.
_Avoid_: blob, entry

**Path**:
Where a File or Directory lives at one point in history, relative to the Root. In a Project it starts with the repository's name.
_Avoid_: filename, location

**Directory**:
A folder that exists exactly while at least one living File is under it. It never exists on its own, so an empty Directory cannot occur.
_Avoid_: folder, tree (for a single directory)

**Root**:
The top-level Directory: the repository's, or in a Project the one around the repositories. It always exists, and in the tree its circle is around everything else.

**Move**:
A change that gives a File a new Path while it stays the same File, as detected by git's rename detection.
_Avoid_: rename (as a separate concept), copy

**Change**:
What one Commit does to one File: it is added, modified, deleted or moved. A Move that also edits the File's content counts as moved.
_Avoid_: diff, edit, status

**Project**:
Several repositories seen together, each a top-level Directory named after its History File. They share one Timeline. One History File alone is not a Project.
_Avoid_: workspace, organization, group

**End Date**:
The day, entered by the user, on which a repository left the Project. As that day ends (UTC) its Directory is deleted. Its work up to then still counts, later Commits are left out, and leaving is no one's work. The Timeline reaches it.
_Avoid_: archive date, removal date

**Lifespan**:
The stretches of history during which a Node exists. A File has one stretch; a Directory can have several, when it empties and later gains Files again.
_Avoid_: lifetime, age

### History

**Commit**:
One commit on the repository's main line, followed through first parents only. The tree shown at a Commit is the repository exactly as it was at that commit. Commits from merged branches are not Commits here: their changes arrive together in the merge, and each of them is a Contribution.
_Avoid_: step, revision, commit index

**Commit Date**:
The committer date of a Commit. It places the Commit on the Timeline.
_Avoid_: author date, timestamp

**Timeline**:
Real time from the first Commit's Commit Date to the last one's. Playback moves through it at one speed, faster only across a long gap between Commits, and the tree shown is the one at the latest Commit not after the current time.
_Avoid_: slider, history (for the axis)

**Period**:
The stretch of the Timeline from the first Commit to a selected end. Its start cannot be changed. Who and where are answered for it, and the tree shown is the one at its end. When it ends at the last Commit, it is all time.
_Avoid_: range, window, time filter

**Heat**:
How active a File has been recently. Every Contribution to a File adds the same bump to the File's Heat, and Heat halves over a fixed half-life of real time, measured at the current point on the Timeline. A File's Heat can be one person's: with an Author selected only their Contributions count, and a selected Directory or period limits what counts in the same way. In the tree, Files show Heat, and so do Directories while what is in them is too small to see. The lists are sorted by it. An Author or a Directory has the Heat of the Contributions made by or to it, each counted once however many Files it touched. Files that are not hot are cold.
_Avoid_: hotness, temperature, age, activity

**Author**:
A person who made Contributions, identified by their email after `.mailmap` has merged their addresses. Whoever only merges the work of other people is not its Author, but whoever merges the work of an Agent is: people are responsible for the Agent's work they merge.
_Avoid_: committer, contributor, merger, user

**Agent**:
An AI that writes code for a person, recognised by its whole name, such as "Claude". Its work counts as a Contribution by the person whose merge brought it in, and is marked as done with the Agent. Where no person merged it, the work stays under the Agent's name, which is listed and counted with the Bots.
_Avoid_: AI, assistant, co-author

**Bot**:
An Author that is an automated program, such as dependabot, recognised by a name ending in `[bot]` or by its whole name. Its work is never added to the merger's. Bots are listed and counted apart from people.
_Avoid_: automation, app, Agent

**Contribution**:
One Author's work on some Files at one time. A Commit that is not a merge is one Contribution. A merge brings in one for every non-merge commit it adds to the main line, each at that commit's own committer date, plus one by the merger if the merge itself changed Files that none of those commits touched.
_Avoid_: credit, work, merged commit

### Inputs

**History File**:
The Commits of one repository up to one commit, with the File changes of each and the commits each merge brought in, as written by the CLI and read by the app. A Project is made of one per repository, merged in the browser.
_Avoid_: data file, log, JSON

**Project File**:
A Project saved as one file to open again or share: its name and, for each repository, its name, End Date and History File. It is not the merged history.
_Avoid_: save file, export, workspace file

**Example Repo**:
A well-known repository pinned at a specific commit, shipped with a precomputed History File.

**Example Project**:
A Project shipped as a precomputed Project File, so that several repositories can be seen without the CLI: Joe's workshop, the maintainer's side projects.

**Example Repo List**:
The committed list of all Example Repos and Example Projects, naming each repository and the full commit it is pinned at, so its History File or Project File can be regenerated from the list alone.
