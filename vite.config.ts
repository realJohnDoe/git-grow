import { readFileSync } from 'node:fs'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vite'
import { parse } from 'smol-toml'

const { repo } = parse(readFileSync('examples/repos.toml', 'utf8')) as unknown as {
  repo: { name: string; release: string }[]
}

// BASE_PATH is set by the Pages workflow (`/git-grow/`).
export default defineConfig({
  plugins: [svelte()],
  base: process.env.BASE_PATH ?? '/',
  define: { __EXAMPLES__: JSON.stringify(repo.map(({ name, release }) => ({ name, release }))) },
})
