import { readFileSync } from 'node:fs'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vite'
import { parse } from 'smol-toml'

const { repo, project } = parse(readFileSync('examples/repos.toml', 'utf8')) as unknown as {
  repo: { name: string; release: string }[]
  project: { name: string; label: string }[]
}
// The menu, in order: the Example Projects follow the first Example Repo, which the site opens on.
const examples = repo.map(({ name, release }) => ({ name, label: `${name} ${release}` }))
examples.splice(1, 0, ...project.map(({ name, label }) => ({ name, label })))

// BASE_PATH is set by the Pages workflow (`/git-grow/`).
export default defineConfig({
  plugins: [svelte()],
  base: process.env.BASE_PATH ?? '/',
  define: { __EXAMPLES__: JSON.stringify(examples) },
})
