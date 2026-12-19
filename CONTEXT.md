# git-grow

git-grow plays back a repository's history as a growing tree of directories and files, so you can watch its structure appear, move and die over time.

## Language

### The tree

**Node**:
A File or a Directory in the drawn tree.
_Avoid_: dot, vertex, item

**File**:
One file tracked by git, followed across its whole life. A File keeps its identity when it is moved, so it can have different Paths at different times.
_Avoid_: blob, entry

**Path**:
Where a File or Directory lives at one point in history, relative to the Root.
_Avoid_: filename, location

**Directory**:
A folder that exists exactly while at least one living File is under it. It never exists on its own, so an empty Directory cannot occur.
_Avoid_: folder, tree (for a single directory)

**Root**:
The repository's top-level Directory. It always exists and sits at the center of the drawing.

**Move**:
A change that gives a File a new Path while it stays the same File, as detected by git's rename detection.
_Avoid_: rename (as a separate concept), copy

**Lifespan**:
The stretch of history during which a Node exists.
_Avoid_: lifetime, age
