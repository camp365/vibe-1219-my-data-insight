import { expect, test } from 'vitest'
import { buildTable, decodeCsv, splitCsv, toDate, toNumber } from '../src/core/parse'
import sample from '../src/assets/sample.csv?raw'

const load = (text: string) => buildTable(splitCsv(text), 'test.csv', 'utf-8')

test('EUC-KR 파일을 자동으로 판별한다', () => {
  const bytes = new Uint8Array([193, 246, 191, 170, 44, 188, 246, 183, 174, 10, 188, 173, 191, 239, 44, 51, 10])
  expect(decodeCsv(bytes)).toEqual({ text: '지역,수량\n서울,3\n', encoding: 'euc-kr' })
})

test('UTF-8 파일의 BOM을 제거한다', () => {
  const bytes = new TextEncoder().encode('\uFEFF지역\n서울\n')
  expect(decodeCsv(bytes)).toEqual({ text: '지역\n서울\n', encoding: 'utf-8' })
})

test('셀 안의 쉼표와 줄바꿈, 짧은 파일의 구분자를 처리한다', () => {
  expect(splitCsv('이름,메모\n가,"쉼표, 포함"\n나,"두\n줄"\n').rows).toEqual([['가', '쉼표, 포함'], ['나', '두\n줄']])
  expect(splitCsv('a;b\n1;2\n').names).toEqual(['a', 'b'])
})

test('빈 열 이름과 겹치는 열 이름을 바꾸고, 칸 수가 다른 행을 뺀다', () => {
  const raw = splitCsv('값,값,\n1,2,3\n1,2\n1,2,3,4\n')
  expect(raw.names).toEqual(['값', '값 (2)', '열 3'])
  expect(raw.rows).toHaveLength(1)
  expect(raw.skipped).toHaveLength(2)
})

test('숫자와 날짜를 변환한다', () => {
  expect(['1,200,000', '₩3,000', '12%', '(500)', '-3.5', '010', '00123', '미정'].map(toNumber)).toEqual([1200000, 3000, 12, -500, -3.5, null, null, null])
  expect(['2026-01-05', '2026.1.5', '2026. 1. 5.', '20260105', '2026-02-30'].map(toDate)).toEqual(['2026-01-05', '2026-01-05', '2026-01-05', '2026-01-05', null])
})

test('예제 데이터의 열 종류와 상태를 판별한다', () => {
  const table = load(sample)
  expect(table.rows).toHaveLength(36)
  expect(table.columns.map((c) => c.type)).toEqual(['date', 'category', 'category', 'category', 'number', 'number', 'number', 'text'])
  expect(table.columns.find((c) => c.name === '수량')).toMatchObject({ missing: 1, invalid: 1 })
  expect(table.columns.find((c) => c.name === '지역')).toMatchObject({ missing: 1, invalid: 0 })
  expect(table.columns.filter((c) => c.sensitive).map((c) => c.name)).toEqual(['담당자 연락처'])
})

test('0으로 시작하는 값은 글자로 남기고, 열 종류를 직접 바꿀 수 있다', () => {
  const raw = splitCsv('우편번호,전화\n06236,01012345678\n04524,01023456789\n')
  expect(buildTable(raw, 'a.csv', 'utf-8').rows[0]).toEqual({ 우편번호: '06236', 전화: '01012345678' })
  const amounts = splitCsv('금액\n"1,000"\n"2,000"\n')
  expect(buildTable(amounts, 'a.csv', 'utf-8', { 금액: 'text' }).rows[0]).toEqual({ 금액: '1,000' })
})
