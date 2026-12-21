import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { POST } from '../api/analyze'

const empty = { overview: '소개', insights: [], charts: [], questions: [], cautions: [] }
const send = (body: string) =>
  POST(new Request('http://localhost/api/analyze', { method: 'POST', body }))
const openaiReplies = (status: number, body: unknown) => {
  const mock = vi.fn(async (_url: unknown, _init?: RequestInit) => Response.json(body, { status }))
  vi.stubGlobal('fetch', mock)
  return mock
}
const completed = (text: string, status = 'completed') => ({
  id: 'r1', object: 'response', status,
  output: [{ id: 'm1', type: 'message', role: 'assistant', status, content: [{ type: 'output_text', text, annotations: [] }] }],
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

test('요청이 너무 크면 OpenAI를 호출하지 않는다', async () => {
  const mock = openaiReplies(200, completed(JSON.stringify(empty)))
  expect((await send('x'.repeat(50_001))).status).toBe(413)
  expect(mock).not.toHaveBeenCalled()
})

test('정해진 형식으로 요청하고 결과를 돌려준다', async () => {
  const mock = openaiReplies(200, completed(JSON.stringify(empty)))
  const response = await send('{"facts":[]}')
  expect(await response.json()).toEqual({ result: empty })
  const sent = JSON.parse(String(mock.mock.calls[0][1]?.body))
  expect(sent).toMatchObject({ store: false, max_output_tokens: 6000, text: { format: { type: 'json_schema', strict: true } } })
})

test('OpenAI 오류를 앱의 오류 코드로 바꾼다', async () => {
  const codeFor = async (status: number, body: unknown) => {
    openaiReplies(status, body)
    return ((await (await send('{}')).json()) as { error: string }).error
  }
  expect(await codeFor(429, { error: { code: 'rate_limit_exceeded' } })).toBe('busy')
  expect(await codeFor(429, { error: { code: 'project_spend_limit_exceeded' } })).toBe('limit')
  expect(await codeFor(500, { error: { code: 'server_error' } })).toBe('failed')
  expect(await codeFor(200, completed('{"overview":"잘', 'incomplete'))).toBe('failed')
})
