# Several repositories as one Project, merged in the browser

A team often works in more than one repository, and the question is "where is the team now?", then "how did the focus shift between repositories?". So several History Files chosen or dropped together are shown as one Project. The CLI still writes one History File per repository, and the browser merges them into one history before loading it, so everything after that works unchanged. A CLI that writes one file for several repositories would need all of them in one place and a new run for every other combination.

- **A repository looks and works exactly like a top-level Directory**, named after its file: same outline, name sizes, Heat colour, row in Where and tap. There is no special styling for a quiet repository.
- **There is one Timeline**, whose bars sum the Contributions of all repositories.
- **With one History File, nothing changes**: no outer circle and no prefix on Paths.
- **Authors are matched by email**, as within one repository, never by name.
- **Commits are ordered by time**, but each repository keeps its own order, as its Commit Dates can run backwards.
- **The files replace what is shown.** If one is bad, or two have the same name, none is opened.
