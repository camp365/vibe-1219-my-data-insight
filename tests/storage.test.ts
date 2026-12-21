import { expect, test } from 'vitest'
import { parseSavedWork } from '../src/core/storage'

const validWork = {
  id: 'work-1',
  fileName: 'sample.csv',
  bytes: new Uint8Array([97, 44, 98]),
  encoding: 'utf-8',
  overrides: { 매출액: 'number' },
  metric: { column: '매출액', agg: 'sum' },
  excluded: ['담당자 연락처'],
  rowCount: 36,
  createdAt: 1,
  savedAt: 2,
  view: 'analysis',
  gpt: {
    status: 'done',
    analysis: {
      overview: '소개',
      insights: [],
      charts: [],
      questions: ['월별 매출액은 어떤 흐름을 보여요?'],
      cautions: [],
    },
    sentProfile: { rowCount: 36, columns: [], facts: [] },
    error: null,
    settingsKey: '{}',
  },
  answer: {
    status: 'done',
    question: '월별 매출액은 어떤 흐름을 보여요?',
    result: { answer: '증가했어요.', evidence: [] },
    profile: { rowCount: 36, columns: [], facts: [] },
    error: null,
    settingsKey: '{}',
  },
  chartEdits: null,
}

test('저장한 작업의 파일과 분석 결과를 읽는다', () => {
  const parsed = parseSavedWork(validWork)
  expect(parsed?.fileName).toBe('sample.csv')
  expect(parsed?.bytes).toEqual(new Uint8Array([97, 44, 98]))
  expect(parsed?.gpt.analysis?.overview).toBe('소개')
  expect(parsed?.answer.result?.answer).toBe('증가했어요.')
})

test('형식이 깨진 저장 작업은 읽지 않는다', () => {
  expect(parseSavedWork({ ...validWork, bytes: 'broken' })).toBeNull()
  expect(parseSavedWork(null)).toBeNull()
})
