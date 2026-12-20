import { writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { buildHistory, serialize } from './history.ts'

const { values } = parseArgs({
  options: {
    output: { type: 'string', short: 'o' },
    exclude: { type: 'string', multiple: true, default: [] },
    repo: { type: 'string', default: '.' },
  },
})

if (!values.output) {
  console.error('usage: git-grow -o name.history.json [--repo DIR] [--exclude GLOB]...')
  process.exit(2)
}
writeFileSync(values.output, serialize(buildHistory(values.repo, values.exclude)))
