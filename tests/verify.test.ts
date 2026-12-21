import { expect, test } from 'vitest'
import { buildTable, splitCsv } from '../src/core/parse'
import { buildProfile, pickMetric } from '../src/core/profile'
import { formatFact, verifyAnalysis, verifyAnswer } from '../src/core/verify'
import sample from '../src/assets/sample.csv?raw'

const table = buildTable(splitCsv(sample), 'sample.csv', 'utf-8')
const profile = buildProfile(table, pickMetric(table), ['담당자 연락처'])
const share = profile.facts.find((f) => f.label === '제품군=게이트웨이 비중(%)')!
const chart = { title: '', type: 'bar' as const, x: '제품군', y: '매출액', agg: 'sum' as const, reason: '' }

test('근거가 없는 인사이트와 그릴 수 없는 차트를 뺀다', () => {
  const result = verifyAnalysis(
    {
      overview: '',
      questions: [],
      cautions: [],
      insights: [
        { title: '맞는 근거', detail: '', evidence: [share.id, 'f9999'] },
        { title: '없는 근거', detail: '', evidence: ['f9999'] },
      ],
      charts: [chart, { ...chart, x: '없는 열' }, { ...chart, type: 'line' }, { ...chart, type: 'scatter' }],
    },
    profile,
    table,
  )
  expect(result.insights).toEqual([{ title: '맞는 근거', detail: '', evidence: [share.id] }])
  expect(result.charts).toEqual([chart])
})

test('답변의 근거 중 없는 통계는 뺀다', () => {
  expect(verifyAnswer({ answer: '  답변  ', evidence: [share.id, 'f9999', share.id] }, profile)).toEqual({
    answer: '답변',
    evidence: [share.id],
  })
})

test('근거 수치를 읽기 쉬운 글로 바꾼다', () => {
  expect(formatFact(share)).toBe('게이트웨이 비중 83.7%')
  expect(formatFact({ label: '전체 매출액 합계', value: 13294000 })).toBe('전체 매출액 합계 13,294,000')
})
