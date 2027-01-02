# Several repositories as one Project, merged in the browser

A team often works in more than one repository, and the question is "where is the team now?", then "how did the focus shift between repositories?". So several History Files chosen or dropped together are shown as one Project. The CLI still writes one History File per repository, and the browser merges them into one history before loading it, so everything after that works unchanged. A CLI that writes one file for several repositories would need all of them in one place and a new run for every other combination.

- **A repository looks and works exactly like a top-level Directory**, named after its file: same outline, name sizes, Heat colour, row in Where and tap. There is no special styling for a quiet repository.
- **There is one Timeline**, whose bars sum the Contributions of all repositories.
- **With one History File, nothing changes**: no outer circle and no prefix on Paths.
- **Authors are matched by email**, as within one repository, never by name.
- **Commits are ordered by time**, but each repository keeps its own order, as its Commit Dates can run backwards.
- **Opened over an Example Repo, the files replace it; over the user's own files, they are added**, where one with the name of a repository already there takes its place. If one is bad, or two chosen together have the same name, nothing changes.

## End Date

Git does not record that a repository left the Project, so the user enters an End Date for it.

- As that day ends (UTC), the repository leaves like a deleted Directory, with the same effect. Commits after it are left out.
- Its work up to then still counts in Who, the Timeline and the totals.
- The merged history says this with one more entry that deletes its Files. It is not a Commit: it is no one's Contribution, and changes no Heat, count, "Commit n / total" or "last changed".
- The Timeline reaches the End Date, also after the last Commit of all repositories.
- There is no start date.

## Project File

A reload forgets own files, so a Project can be saved as one file, downloaded, which opens it again and can be shared. Nothing is stored in the browser or uploaded.

- It holds the format version, the Project's name, and each repository's name, End Date and History File as it was read, not the merged history, so a repository can still be updated or removed. What is selected is not in it.
- It is opened wherever a History File is, told apart by its contents. It is a whole Project, so it replaces what is shown and is opened alone.
