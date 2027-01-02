<img src="public/logo.svg" alt="" width="96" height="96">

# git-grow

Watch a repository grow, and see who worked where and when.

**[Open git-grow](https://realjohndoe.github.io/git-grow/)**

Its menu has example repositories, and "Joe's workshop", an Example Project of eight of the maintainer's, to see several together.

## Open your own repo

git-grow draws a History File: the commits of your repository, with their authors and changed paths, but not the files' contents. To make one you need git, Node.js and pnpm:

```sh
git clone https://github.com/realJohnDoe/git-grow
cd git-grow
pnpm install
pnpm exec tsx cli/main.ts --repo ../your-repo \
  -o your-repo.history.json
```

Then choose the file under "Open your own repo" ("Open yours" on a phone) on the site, or drop it anywhere on the page. It is read in your browser and never uploaded.

To see several repositories together, make a History File for each and choose or drop them all at once. Each is shown as a circle of its own, named after its file. To change them later, use "Repos" in the header: add, update or remove one, or set an end date for one that has left the project.

"Save Project" under "Repos" downloads the Project as one file, `<name>.project.json`, as a reload forgets your files. Choose or drop it like a History File, on its own, to see the Project again or to share it. It holds the authors' names and email addresses and the file paths, but not the files' contents, and only works with the version of git-grow that made it.

If one person shows up as several Authors, add a [`.mailmap`](https://git-scm.com/docs/gitmailmap) file to your repository that merges their addresses, and make the History File again. Where Authors share a name, their email addresses are shown to tell them apart.

A History File only works with the version of git-grow that made it, so if you cloned git-grow before, run `git pull` first.
