import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { parse } from 'smol-toml'

const { repo } = parse(readFileSync('examples/repos.toml', 'utf8')) as unknown as {
  repo: { name: string; release: string }[]
}

// BASE_PATH is set by the Pages workflow (`/git-grow/`).
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  // prototypes/layout is the throwaway layout prototype of issue #5, deployed beside the app.
  build: { rolldownOptions: { input: { main: 'index.html', layout: 'prototypes/layout/index.html' } } },
  define: { __EXAMPLES__: JSON.stringify(repo.map(({ name, release }) => ({ name, release }))) },
})
