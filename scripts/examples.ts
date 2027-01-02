// Regenerates or checks the History Files of the Example Repos and the Project
// files of the Example Projects.
//
//   pnpm run examples:regen [--check] [name...]
//
// For each named repo (default: all of examples/repos.toml) it clones the repo
// at its pin with full history, runs the CLI, and writes examples/<name>.history.json,
// or with --check byte-compares the result with the committed file.
// For an Example Project it does so with each of its repositories and writes
// them as one examples/<name>.project.json, as "Save Project" would.
// `--names` prints the names as a JSON array (the CI matrix).
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'smol-toml'
import { projectFile } from '../src/project/index.ts'

interface Pin {
  url: string
  commit: string
}
const root = join(import.meta.dirname, '..')
const toml = parse(readFileSync(join(root, 'examples/repos.toml'), 'utf8')) as unknown as {
  repo: (Pin & { name: string })[]
  project: { name: string; label: string; repo: Pin[] }[]
}
const list = [...toml.repo, ...toml.project]

const args = process.argv.slice(2)
if (args.includes('--names')) {
  console.log(JSON.stringify(list.map((r) => r.name)))
  process.exit(0)
}
const check = args.includes('--check')
const names = args.filter((a) => a !== '--check')
const unknown = names.filter((n) => !list.some((r) => r.name === n))
if (unknown.length) {
  console.error(`usage: pnpm run examples:regen [--check] [name...]\nnot in examples/repos.toml: ${unknown.join(', ')}`)
  process.exit(2)
}

/** The History File of the repository at its pin, as the CLI writes it. */
function historyOf(name: string, { url, commit }: Pin, mailmapName: string): Buffer {
  const scratch = mkdtempSync(join(tmpdir(), `git-grow-${name}-`))
  try {
    const checkout = join(scratch, name)
    const out = join(scratch, 'out.json')
    console.error(`${name}: cloning ${url} at ${commit}`)
    execFileSync('bash', [join(root, 'scripts/clone-at-pin.sh'), url, commit, checkout], { stdio: 'inherit' })
    // Merges one person's addresses; the repository's own .mailmap still counts.
    const mailmap = join(root, 'examples/mailmaps', mailmapName)
    if (existsSync(mailmap)) execFileSync('git', ['-C', checkout, 'config', 'mailmap.file', mailmap])
    execFileSync('pnpm', ['exec', 'tsx', 'cli/main.ts', '--repo', checkout, '-o', out], { cwd: root, stdio: 'inherit' })
    return readFileSync(out)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

// A Project file is all on one line, so break it up to show where two differ.
const lines = (file: Buffer) => file.toString().replaceAll('},{', '},\n{').split('\n')

let failed = false
for (const example of names.length ? list.filter((r) => names.includes(r.name)) : list) {
  const { name } = example
  const isProject = 'label' in example
  let out: Buffer
  if (isProject) {
    const repos = example.repo.map((pin) => {
      const repo = pin.url.slice(pin.url.lastIndexOf('/') + 1)
      return { name: repo, history: JSON.parse(historyOf(repo, pin, name).toString()) as unknown }
    })
    out = Buffer.from(JSON.stringify(projectFile(example.label, repos)))
  } else out = historyOf(name, example, name)
  const target = join(root, 'examples', `${name}.${isProject ? 'project' : 'history'}.json`)
  if (!check) writeFileSync(target, out)
  else if (out.equals(readFileSync(target))) console.error(`${name}: identical`)
  else {
    console.error(`${name}: NOT byte-identical to ${target}`)
    const [a, b] = [lines(readFileSync(target)), lines(out)]
    const i = a.findIndex((l, n) => l !== b[n])
    console.error(`first difference at line ${i + 1} (${a.length} committed lines, ${b.length} regenerated):`)
    console.error(`committed:\n${a.slice(Math.max(0, i - 8), i + 8).join('\n')}\nregenerated:\n${b.slice(Math.max(0, i - 8), i + 8).join('\n')}`)
    failed = true
  }
}
process.exit(failed ? 1 : 0)
