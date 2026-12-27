// Regenerates or checks the History Files of the Example Repos.
//
//   pnpm run examples:regen [--check] [name...]
//
// For each named repo (default: all of examples/repos.toml) it clones the repo
// at its pin with full history, runs the CLI, and writes examples/<name>.history.json,
// or with --check byte-compares the result with the committed file.
// `--names` prints the repo names as a JSON array (the CI matrix).
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'smol-toml'

const root = join(import.meta.dirname, '..')
const list = (parse(readFileSync(join(root, 'examples/repos.toml'), 'utf8')) as unknown as {
  repo: { name: string; url: string; commit: string }[]
}).repo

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

let failed = false
for (const repo of names.length ? list.filter((r) => names.includes(r.name)) : list) {
  const scratch = mkdtempSync(join(tmpdir(), `git-grow-${repo.name}-`))
  try {
    const checkout = join(scratch, repo.name)
    const out = join(scratch, 'out.json')
    console.error(`${repo.name}: cloning ${repo.url} at ${repo.commit}`)
    execFileSync('bash', [join(root, 'scripts/clone-at-pin.sh'), repo.url, repo.commit, checkout], { stdio: 'inherit' })
    // Merges one person's addresses; the repository's own .mailmap still counts.
    const mailmap = join(root, 'examples/mailmaps', repo.name)
    if (existsSync(mailmap)) execFileSync('git', ['-C', checkout, 'config', 'mailmap.file', mailmap])
    execFileSync('pnpm', ['exec', 'tsx', 'cli/main.ts', '--repo', checkout, '-o', out], { cwd: root, stdio: 'inherit' })
    const target = join(root, 'examples', `${repo.name}.history.json`)
    if (!check) writeFileSync(target, readFileSync(out))
    else if (readFileSync(out).equals(readFileSync(target))) console.error(`${repo.name}: identical`)
    else {
      console.error(`${repo.name}: NOT byte-identical to ${target}`)
      const [a, b] = [readFileSync(target, 'utf8').split('\n'), readFileSync(out, 'utf8').split('\n')]
      const i = a.findIndex((l, n) => l !== b[n])
      console.error(`first difference at line ${i + 1} (${a.length} committed lines, ${b.length} regenerated):`)
      console.error(`committed:\n${a.slice(Math.max(0, i - 8), i + 8).join('\n')}\nregenerated:\n${b.slice(Math.max(0, i - 8), i + 8).join('\n')}`)
      failed = true
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}
process.exit(failed ? 1 : 0)
