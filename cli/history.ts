import { execFileSync } from 'node:child_process'

/** One Change of one File at one Commit. `path` is the Path after the Change. */
export interface Change {
  file: number
  kind: 'added' | 'modified' | 'deleted' | 'moved'
  path: string
}

export interface Commit {
  hash: string
  date: string
  /** The Author's email and name after `.mailmap`. */
  email: string
  name: string
  changes: Change[]
}

export interface HistoryFile {
  repository: string | null
  commit: string
  commits: Commit[]
}

function git(repo: string, args: string[]): string {
  return execFileSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 30 })
}

function globToRegExp(glob: string): RegExp {
  let re = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob.charAt(i)
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++
        if (glob[i + 1] === '/') i++
        re += '(?:.*/)?'
        if (glob[i] !== '/') re = re.slice(0, -'(?:.*/)?'.length) + '.*'
      } else re += '[^/]*'
    } else if (c === '?') re += '[^/]'
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${re}$`)
}

/** A path is excluded when it, or any directory above it, matches a glob. */
function excluder(globs: string[]): (path: string) => boolean {
  const res = globs.map(globToRegExp)
  return (path) => {
    const parts = path.split('/')
    return parts.some((_, i) => {
      const prefix = parts.slice(0, i + 1).join('/')
      return res.some((re) => re.test(prefix))
    })
  }
}

/** Parses `git log -z --name-status` output (oldest first) into raw Changes. */
function parseLog(out: string) {
  return out
    .split('\x01')
    .slice(1)
    .map((chunk) => {
      const [header = '', ...rest] = chunk.split('\0')
      const [hash = '', date = '', email = '', name = ''] = header.split('\x1f')
      const tokens = rest.filter((t) => t !== '')
      const raw: { status: string; from: string; path: string }[] = []
      for (let i = 0; i < tokens.length; ) {
        const status = (tokens[i++] ?? '').trim()
        const first = tokens[i++] ?? ''
        const isMove = status.startsWith('R')
        raw.push({ status: status.charAt(0), from: first, path: isMove ? (tokens[i++] ?? '') : first })
      }
      return { hash, date, email, name, raw }
    })
}

export function buildHistory(repo: string, exclude: string[] = []): HistoryFile {
  const isExcluded = excluder(exclude)
  const out = git(repo, [
    'log',
    '--first-parent',
    '--diff-merges=first-parent',
    '--reverse',
    '--use-mailmap',
    '-z',
    '-M',
    '--name-status',
    '--format=%x01%H%x1f%cI%x1f%aE%x1f%aN',
  ])
  const live = new Map<string, number>() // Path -> File id
  let nextId = 0
  const commits = parseLog(out).map(({ hash, date, email, name, raw }) => {
    const changes: Change[] = []
    const add = (path: string) => {
      const file = nextId++
      live.set(path, file)
      changes.push({ file, kind: 'added', path })
    }
    const remove = (path: string) => {
      const file = live.get(path)
      if (file === undefined) return
      live.delete(path)
      changes.push({ file, kind: 'deleted', path })
    }
    for (const { status, from, path } of raw) {
      if (status === 'R') {
        const file = live.get(from)
        if (file !== undefined && !isExcluded(path)) {
          live.delete(from)
          live.set(path, file)
          changes.push({ file, kind: 'moved', path })
        } else if (file !== undefined) remove(from)
        else if (!isExcluded(path)) add(path)
      } else if (isExcluded(path)) continue
      else if (status === 'D') remove(path)
      else if (status === 'A' || status === 'C') add(path)
      else {
        // M and T (type change) are both a modification
        const file = live.get(path)
        if (file !== undefined) changes.push({ file, kind: 'modified', path })
      }
    }
    return { hash, date, email, name, changes }
  })
  let repository: string | null = null
  try {
    repository = git(repo, ['remote', 'get-url', 'origin']).trim()
  } catch {
    // no origin
  }
  return { repository, commit: git(repo, ['rev-parse', 'HEAD']).trim(), commits }
}

export function serialize(history: HistoryFile): string {
  return JSON.stringify(history, null, 1) + '\n'
}
