import { useEffect, useMemo, useState } from 'react'
import { aggForColumn, correlations, numericStats } from '../core/profile'
import { formatFact } from '../core/verify'
import type { AnalysisResult, DataProfile, Metric, ParsedTable } from '../core/types'

interface SummaryPanelProps {
  fileName: string
  table: ParsedTable
  metric: Metric | null
  onMetricChange: (metric: Metric) => void
  profile: DataProfile
  excluded: string[]
  gptStatus: 'idle' | 'loading' | 'done' | 'error'
  analysis: AnalysisResult | null
  sentProfile: DataProfile | null
  gptError: string | null
  settingsChanged: boolean
  hideRetry: boolean
  onStart: () => void
  onCancel: () => void
  onRetry: () => void
}

export function SummaryPanel({
  fileName,
  table,
  metric,
  onMetricChange,
  profile,
  excluded,
  gptStatus,
  analysis,
  sentProfile,
  gptError,
  settingsChanged,
  hideRetry,
  onStart,
  onCancel,
  onRetry,
}: SummaryPanelProps) {
  const [showAll, setShowAll] = useState(false)
  const [showPayload, setShowPayload] = useState(false)
  const [copied, setCopied] = useState(false)
  const numberColumns = table.columns.filter((column) => column.type === 'number')
  const stats = useMemo(() => numericStats(table), [table])
  const pairs = useMemo(() => correlations(table), [table])
  const metricStats = metric ? stats.find((item) => item.column === metric.column) : null
  const sum = metric
    ? table.rows.reduce((total, row) => {
        const value = row[metric.column]
        return total + (typeof value === 'number' ? value : 0)
      }, 0)
    : table.rows.length
  const excludedNames = excluded.filter((name) => table.columns.some((column) => column.name === name))

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])

  async function copySummary() {
    if (!analysis || !sentProfile) return
    const markdown = summaryMarkdown(fileName, analysis, sentProfile)
    await navigator.clipboard.writeText(markdown)
    setCopied(true)
  }

  return (
    <section id="summary" className="flex w-full min-w-0 flex-col gap-4">
      <h2 className="text-xl font-semibold text-slate-900">요약</h2>

      {numberColumns.length === 0 ? (
        <p className="text-slate-700" aria-live="polite">
          숫자 열이 없어서 행 수로 분석했어요.
        </p>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row">
          <label className="flex flex-col gap-1 text-sm text-slate-700">
            핵심 지표
            <select
              className="rounded-md border border-slate-300 bg-white px-3 py-2"
              value={metric?.column ?? ''}
              onChange={(event) => {
                const column = event.target.value
                onMetricChange({ column, agg: aggForColumn(column) })
              }}
            >
              {numberColumns.map((column) => (
                <option key={column.name} value={column.name}>
                  {column.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm text-slate-700">
            계산
            <select
              className="rounded-md border border-slate-300 bg-white px-3 py-2"
              value={metric?.agg ?? 'sum'}
              onChange={(event) => {
                if (!metric) return
                onMetricChange({ column: metric.column, agg: event.target.value as Metric['agg'] })
              }}
            >
              <option value="sum">합계</option>
              <option value="mean">평균</option>
            </select>
          </label>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        {metric ? (
          <>
            {metric.agg !== 'mean' ? <StatCard label={`${metric.column} 합계`} value={formatNumber(sum)} /> : null}
            {metricStats ? <StatCard label={`${metric.column} 평균`} value={formatNumber(metricStats.mean)} /> : null}
            {metricStats ? <StatCard label={`${metric.column} 중앙값`} value={formatNumber(metricStats.median)} /> : null}
          </>
        ) : (
          <StatCard label="행 수" value={formatNumber(table.rows.length)} />
        )}
      </div>

      <div>
        <button
          type="button"
          className="rounded-md border border-blue-600 px-3 py-2 text-blue-600 hover:bg-blue-50"
          onClick={() => setShowAll((value) => !value)}
        >
          전체 통계 보기
        </button>
      </div>

      {showAll ? (
        <div className="flex flex-col gap-4">
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="min-w-full border-collapse text-sm">
              <thead className="bg-slate-50">
                <tr>
                  {['열', '평균', '중앙값', '최솟값', '최댓값', '이상치 개수'].map((header) => (
                    <th key={header} className="border-b border-slate-200 px-3 py-2 text-left font-semibold">
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {stats.map((item) => (
                  <tr key={item.column}>
                    <td className="border-b border-slate-100 px-3 py-2">{item.column}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-right">{formatNumber(item.mean)}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-right">{formatNumber(item.median)}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-right">{formatNumber(item.min)}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-right">{formatNumber(item.max)}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-right">{item.outliers.toLocaleString('ko-KR')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="min-w-full border-collapse text-sm">
              <thead className="bg-slate-50">
                <tr>
                  {['열', '열', '상관계수'].map((header, index) => (
                    <th key={`${header}-${index}`} className="border-b border-slate-200 px-3 py-2 text-left font-semibold">
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pairs.length === 0 ? (
                  <tr>
                    <td className="px-3 py-2 text-slate-600" colSpan={3}>
                      절댓값이 0.5 이상인 상관관계가 없어요.
                    </td>
                  </tr>
                ) : (
                  pairs.map((pair) => (
                    <tr key={`${pair.left}-${pair.right}`}>
                      <td className="border-b border-slate-100 px-3 py-2">{pair.left}</td>
                      <td className="border-b border-slate-100 px-3 py-2">{pair.right}</td>
                      <td className="border-b border-slate-100 px-3 py-2 text-right">
                        {(Math.round(pair.value * 100) / 100).toLocaleString('ko-KR')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 p-4">
        <div className="flex flex-wrap items-center gap-3">
          {gptStatus !== 'loading' ? (
            settingsChanged && !hideRetry ? null : (
              <button
                type="button"
                className="w-fit rounded-md bg-blue-600 px-4 py-2 text-white hover:bg-blue-700"
                onClick={onStart}
              >
                GPT 요약 만들기
              </button>
            )
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <p role="status" aria-live="polite" className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="inline-block size-4 shrink-0 animate-spin rounded-full border-2 border-blue-600 border-r-transparent"
                />
                GPT 요약을 만들고 있어요.
              </p>
              <button
                type="button"
                className="rounded-md border border-red-600 px-3 py-2 text-red-600 hover:bg-red-50"
                onClick={onCancel}
              >
                취소
              </button>
            </div>
          )}

          {settingsChanged && !hideRetry ? (
            <div className="ml-auto flex flex-wrap items-center gap-3" aria-live="polite">
              <p className="text-red-600">설정이 바뀌었어요</p>
              <button
                type="button"
                className="w-fit rounded-md bg-red-600 px-4 py-2 text-white hover:bg-red-700"
                onClick={onRetry}
              >
                GPT 요약 다시 만들기
              </button>
            </div>
          ) : null}

          <button
            type="button"
            className={`w-fit rounded-md border border-blue-600 px-3 py-2 text-blue-600 hover:bg-blue-50 ${settingsChanged && !hideRetry ? '' : 'ml-auto'}`}
            onClick={() => setShowPayload((value) => !value)}
          >
            GPT에 보낼 내용 보기
          </button>
        </div>
        {showPayload ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-blue-600" aria-live="polite">
              {payloadSummary(profile, excludedNames)}
            </p>
            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-semibold text-slate-800">보낼 열</legend>
              {table.columns.map((column) => (
                <label key={column.name} className="flex items-center gap-2 text-sm text-slate-500">
                  <input
                    type="checkbox"
                    checked={!excluded.includes(column.name)}
                    disabled
                    readOnly
                  />
                  {column.name}
                </label>
              ))}
            </fieldset>
            <ul className="max-h-64 overflow-auto rounded-md border border-slate-200 p-3 text-sm text-slate-700">
              {profile.facts.map((fact) => (
                <li key={fact.id}>{formatFact(fact)}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {gptError ? (
          <div className="flex flex-col gap-2" role="alert" aria-live="assertive">
            <p className="text-blue-800">{gptError}</p>
            {gptError.startsWith('요약을 만들지 못했어요.') ? (
              <button
                type="button"
                className="w-fit rounded-md border border-blue-600 px-3 py-2 text-blue-600 hover:bg-blue-50"
                onClick={onRetry}
              >
                다시 시도
              </button>
            ) : null}
          </div>
        ) : null}

        {analysis && sentProfile ? (
          <div className="flex flex-col gap-4" aria-live="polite">
            <div>
              <h3 className="font-semibold text-slate-900">데이터 소개</h3>
              <p className="mt-2 text-slate-700">{analysis.overview}</p>
            </div>
            <ol className="flex flex-col gap-3">
              {analysis.insights.map((insight, index) => (
                <li key={`${insight.title}-${index}`}>
                  <p className="font-semibold text-slate-900">
                    {index + 1}. {insight.title}
                  </p>
                  <p className="mt-1 text-slate-700">{insight.detail}</p>
                  <p className="mt-1 text-sm text-slate-600">
                    근거:{' '}
                    {insight.evidence
                      .map((id) => sentProfile.facts.find((fact) => fact.id === id))
                      .filter((fact) => fact !== undefined)
                      .map((fact) => formatFact(fact))
                      .join(' · ')}
                  </p>
                </li>
              ))}
            </ol>
            {analysis.cautions.length > 0 ? (
              <div>
                <h3 className="font-semibold text-slate-900">주의할 점</h3>
                <ul className="mt-2 list-disc pl-5 text-slate-700">
                  {analysis.cautions.map((caution) => (
                    <li key={caution}>{caution}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className="w-fit rounded-md border border-blue-600 px-3 py-2 text-blue-600 hover:bg-blue-50"
                onClick={() => void copySummary()}
              >
                요약 복사
              </button>
              {copied ? <p className="text-sm text-blue-700">복사했어요</p> : null}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  )
}

function summaryMarkdown(fileName: string, analysis: AnalysisResult, profile: DataProfile): string {
  const lines = [`# ${fileName}`, '', '## 데이터 소개', analysis.overview, '', '## 인사이트']
  analysis.insights.forEach((insight, index) => {
    const evidence = insight.evidence
      .map((id) => profile.facts.find((fact) => fact.id === id))
      .filter((fact) => fact !== undefined)
      .map((fact) => formatFact(fact))
      .join(' · ')
    lines.push(`${index + 1}. ${insight.title}`, insight.detail, `근거: ${evidence}`, '')
  })
  if (analysis.cautions.length > 0) {
    lines.push('## 주의할 점')
    for (const caution of analysis.cautions) lines.push(`- ${caution}`)
  }
  return `${lines.join('\n').trim()}\n`
}

function payloadSummary(profile: DataProfile, excludedNames: string[]): string {
  const lastName = excludedNames[excludedNames.length - 1]
  const excludedText =
    lastName === undefined
      ? ''
      : ` ${excludedNames.map((name) => `'${name}'`).join(', ')}${topicParticle(lastName)} 제외했어요.`
  return `${profile.columns.length.toLocaleString('ko-KR')}개 열의 통계 ${profile.facts.length.toLocaleString('ko-KR')}개를 보내요.${excludedText}`
}

function topicParticle(name: string): string {
  const last = name.charCodeAt(name.length - 1)
  if (last < 0xac00 || last > 0xd7a3) return '는'
  return (last - 0xac00) % 28 === 0 ? '는' : '은'
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-200 px-4 py-4">
      <p className="text-sm text-slate-600">{label}</p>
      <p className="mt-2 text-2xl font-semibold text-blue-700">{value}</p>
    </div>
  )
}

function formatNumber(value: number): string {
  const rounded = Math.abs(value) >= 100 ? Math.round(value) : Math.round(value * 100) / 100
  return rounded.toLocaleString('ko-KR')
}
