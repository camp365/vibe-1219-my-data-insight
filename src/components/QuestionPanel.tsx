import { useState, type FormEvent } from 'react'
import type { AnswerResult, DataProfile } from '../core/types'
import { formatFact } from '../core/verify'

interface QuestionPanelProps {
  questions: string[]
  gptStatus: 'idle' | 'loading' | 'done' | 'error'
  gptError: string | null
  answerStatus: 'idle' | 'loading' | 'done' | 'error'
  answerError: string | null
  askedQuestion: string | null
  answer: AnswerResult | null
  answerProfile: DataProfile | null
  answerStale: boolean
  onAsk: (question: string) => void
}

export function QuestionPanel({
  questions,
  gptStatus,
  gptError,
  answerStatus,
  answerError,
  askedQuestion,
  answer,
  answerProfile,
  answerStale,
  onAsk,
}: QuestionPanelProps) {
  const [draft, setDraft] = useState('')
  const trimmed = draft.trim()

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (trimmed === '' || answerStatus === 'loading') return
    onAsk(trimmed)
  }

  function askRecommended(question: string) {
    if (answerStatus === 'loading') return
    setDraft(question)
    onAsk(question)
  }

  const evidence =
    answer && answerProfile
      ? answer.evidence
          .map((id) => answerProfile.facts.find((fact) => fact.id === id))
          .filter((fact) => fact !== undefined)
      : []

  return (
    <section id="questions" className="flex w-full min-w-0 flex-col gap-4">
      <h2 className="text-xl font-semibold text-slate-900">데이터 질문하기</h2>

      <form className="flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={submit}>
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm text-slate-700">
          질문
          <input
            className="min-w-0 w-full rounded-md border border-slate-300 px-3 py-2 text-base text-slate-900"
            type="text"
            value={draft}
            maxLength={500}
            placeholder="데이터에 대해 궁금한 점을 입력해 주세요"
            onChange={(event) => setDraft(event.target.value)}
          />
        </label>
        <button
          type="submit"
          className="rounded-md bg-blue-600 px-4 py-2 text-white hover:bg-blue-700 disabled:opacity-50"
          disabled={trimmed === '' || answerStatus === 'loading'}
        >
          질문하기
        </button>
      </form>

      <p className="text-sm text-slate-600">GPT에는 질문과 열 이름, 예시 값, 앱이 계산한 통계만 보내요.</p>

      {answerStatus === 'loading' ? (
        <p className="flex items-center gap-2 text-slate-700" role="status" aria-live="polite">
          <span
            aria-hidden="true"
            className="inline-block size-4 shrink-0 animate-spin rounded-full border-2 border-blue-600 border-r-transparent"
          />
          답변을 만들고 있어요.
        </p>
      ) : null}
      {answerError ? (
        <p className="text-blue-800" role="alert" aria-live="assertive">
          {answerError}
        </p>
      ) : null}
      {answerStale && answer && answerStatus !== 'loading' ? (
        <p className="text-slate-700" aria-live="polite">
          설정이 바뀌었어요. 질문을 다시 해 주세요.
        </p>
      ) : null}

      {answerStatus === 'done' && answer && askedQuestion && !answerStale ? (
        <div className="flex flex-col gap-2 rounded-lg border border-slate-200 px-4 py-3" aria-live="polite">
          <h3 className="font-semibold text-slate-900">답변</h3>
          <p className="text-sm text-slate-600">질문: {askedQuestion}</p>
          <p className="text-slate-800">{answer.answer}</p>
          {evidence.length > 0 ? (
            <p className="text-sm text-slate-600">근거: {evidence.map((fact) => formatFact(fact)).join(' · ')}</p>
          ) : null}
        </div>
      ) : null}

      <h3 className="font-semibold text-slate-900">추천 질문</h3>
      {gptStatus === 'loading' ? (
        <p className="text-slate-700" role="status" aria-live="polite">
          추천 질문을 만들고 있어요.
        </p>
      ) : null}
      {gptError ? (
        <p className="text-blue-800" role="alert" aria-live="assertive">
          {gptError}
        </p>
      ) : null}
      {gptStatus === 'done' && questions.length === 0 ? (
        <p className="text-slate-700">추천 질문을 만들지 못했어요. 표와 기본 차트는 그대로 쓸 수 있어요.</p>
      ) : null}
      {questions.length > 0 ? (
        <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {questions.map((question, index) => (
            <li key={`${question}-${index}`} className="min-w-0">
              <button
                type="button"
                className="flex h-full w-full flex-col gap-2 rounded-lg border border-slate-200 bg-white px-4 py-4 text-left text-slate-800 hover:border-blue-600 hover:bg-blue-50 disabled:opacity-50"
                disabled={answerStatus === 'loading'}
                onClick={() => askRecommended(question)}
              >
                <span className="text-sm font-semibold text-blue-700">{index + 1}</span>
                <span>{question}</span>
              </button>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  )
}
