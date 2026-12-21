import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const sample = readFileSync(join(root, 'src/assets/sample.csv'), 'utf8')
const lines = sample.replace(/^\uFEFF/, '').trimEnd().split(/\r?\n/)
const header = lines[0]
const rows = lines.slice(1).filter((line) => line !== '')

if (!header || rows.length === 0) {
  throw new Error('sample.csv에 헤더와 데이터 행이 필요해요.')
}

const output = [header]
while (output.length - 1 < 100_000) {
  output.push(rows[(output.length - 1) % rows.length])
}

writeFileSync(join(root, 'large.csv'), `${output.join('\n')}\n`)
console.log(`large.csv에 ${(100_000).toLocaleString('ko-KR')}행을 만들었어요.`)
