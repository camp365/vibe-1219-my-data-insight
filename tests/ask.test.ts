import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { POST } from '../api/ask'

const answer = { answer: '서울 지역의 매출 비중이 가장 높아요.', evidence: ['f1'] }
const profile = {
  rowCount: 1,
  columns: [{ name: '지역', type: 'category', missing: 0, examples: ['서울'] }],
  facts: [{ id: 'f1', label: '지역=서울 비중(%)', value: 49.9 }],
}
const send = (body: unknown) =>
  POST(
    new Request('http://localhost/api/ask', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )
const openaiReplies = (status: number, body: unknown) => {
  const mock = vi.fn(async (_url: unknown, _init?: RequestInit) => Response.json(body, { status }))
  vi.stubGlobal('fetch', mock)
  return mock
}
const completed = (text: string, status = 'completed') => ({
  id: 'r1',
  object: 'response',
  status,
  output: [
    {
      id: 'm1',
      type: 'message',
      role: 'assistant',
      status,
      content: [{ type: 'output_text', text, annotations: [] }],
    },
  ],
})

beforeEach(() => {
  vi.stubEnv('OPENAI_API_KEY', 'test-key')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('질문이 비어 있으면 OpenAI를 호출하지 않는다', async () => {
  const mock = openaiReplies(200, completed(JSON.stringify(answer)))
  expect((await send({ question: '   ', profile })).status).toBe(400)
  expect((await send('not json')).status).toBe(400)
  expect(mock).not.toHaveBeenCalled()
})

test('질문과 통계로 답변을 요청하고 결과를 돌려준다', async () => {
  const mock = openaiReplies(200, completed(JSON.stringify(answer)))
  const response = await send({ question: '어느 지역의 매출이 가장 커요?', profile, rows: [['원본 행']] })
  expect(await response.json()).toEqual({ result: answer })
  const sent = JSON.parse(String(mock.mock.calls[0][1]?.body))
  expect(sent).toMatchObject({ store: false, text: { format: { type: 'json_schema', strict: true } } })
  const input = JSON.parse(sent.input)
  expect(input.question).toBe('어느 지역의 매출이 가장 커요?')
  expect(input.facts).toEqual(profile.facts)
  expect(input.rows).toBeUndefined()
})

test('요청이 너무 크면 OpenAI를 호출하지 않는다', async () => {
  const mock = openaiReplies(200, completed(JSON.stringify(answer)))
  expect((await send('x'.repeat(50_001))).status).toBe(413)
  expect(mock).not.toHaveBeenCalled()
})

test('OpenAI 오류를 앱의 오류 코드로 바꾼다', async () => {
  openaiReplies(429, { error: { code: 'rate_limit_exceeded' } })
  expect((await send({ question: '질문', profile })).status).toBe(429)
  openaiReplies(200, completed('{"answer":"잘', 'incomplete'))
  expect((await send({ question: '질문', profile })).status).toBe(502)
})
