import { expect, test } from 'vitest'
import { chartData, defaultCharts } from '../src/core/charts'
import { buildTable, splitCsv } from '../src/core/parse'
import { buildProfile, pickMetric } from '../src/core/profile'
import sample from '../src/assets/sample.csv?raw'

const table = buildTable(splitCsv(sample), 'sample.csv', 'utf-8')
const metric = pickMetric(table)
const profile = buildProfile(table, metric, ['담당자 연락처'])
const value = (label: string) => profile.facts.find((f) => f.label === label)?.value

test('핵심 지표를 추천한다', () => {
  expect(metric).toEqual({ column: '매출액', agg: 'sum' })
})

test('통계가 엑셀 피벗 테이블로 구한 값과 같다', () => {
  expect(value('전체 매출액 합계')).toBe(13294000)
  expect(value('매출액 평균')).toBe(379829)
  expect(value('매출액 중앙값')).toBe(126000)
  expect(value('매출액 이상치 개수')).toBe(6)
  expect(value('제품군=게이트웨이 비중(%)')).toBe(83.7)
  expect(value('지역=서울 매출액 합계')).toBe(6635000)
  expect(value('2026-03 매출액 합계 전월 대비(%)')).toBe(32.4)
  expect(value('단가·매출액 상관계수')).toBe(0.75)
  expect(value('수량 형식 오류 개수')).toBe(1)
})

test('덜 끝난 달은 전월과 비교하지 않는다', () => {
  expect(value('2026-06 매출액 합계 (일부 기간)')).toBe(1629500)
  expect(profile.facts.some((f) => f.label.startsWith('2026-06') && f.label.includes('전월'))).toBe(false)
})

test('제외한 열은 보내는 내용에 남지 않는다', () => {
  expect(JSON.stringify(profile)).not.toContain('010-')
  expect(profile.facts[0].id).toBe('f1')
})

test('기본 차트 4개와 차트 값을 만든다', () => {
  const charts = defaultCharts(table, metric)
  expect(charts.map((c) => c.type)).toEqual(['line', 'bar', 'bar', 'histogram'])
  expect(chartData(charts[0], table)[0]).toEqual({ x: '2026-01', y: 831000 })
  expect(chartData(charts[2], table)[0]).toEqual({ x: '게이트웨이', y: 11122000 })
  expect(chartData(charts[3], table).reduce((sum, p) => sum + p.y, 0)).toBe(35)
})
