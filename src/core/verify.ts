import { isDrawable } from './charts'
import type { AnalysisResult, AnswerResult, DataProfile, Fact, ParsedTable } from './types'

export function verifyAnalysis(result: AnalysisResult, profile: DataProfile, table: ParsedTable): AnalysisResult {
  const factIds = new Set(profile.facts.map((fact) => fact.id))
  const insights = result.insights
    .map((insight) => ({
      ...insight,
      evidence: insight.evidence.filter((id) => factIds.has(id)),
    }))
    .filter((insight) => insight.evidence.length > 0)
    .slice(0, 5)

  const charts = result.charts.filter((chart) => isDrawable(chart, table)).slice(0, 6)
  const questions = (result.questions ?? [])
    .map((question) => question.trim())
    .filter((question) => question !== '')
    .slice(0, 6)

  return {
    overview: result.overview,
    insights,
    charts,
    questions,
    cautions: result.cautions,
  }
}

export function verifyAnswer(result: AnswerResult, profile: DataProfile): AnswerResult {
  const factIds = new Set(profile.facts.map((fact) => fact.id))
  return {
    answer: result.answer.trim(),
    evidence: [...new Set(result.evidence.filter((id) => factIds.has(id)))],
  }
}

export function formatFact(fact: Pick<Fact, 'label' | 'value'>): string {
  const isPercent = fact.label.endsWith('(%)')
  let label = isPercent ? fact.label.slice(0, -3).trimEnd() : fact.label
  const separator = label.indexOf('=')
  if (separator >= 0) label = label.slice(separator + 1)

  return `${label} ${formatFactValue(fact.value, isPercent)}`
}

function formatFactValue(value: number | string, isPercent: boolean): string {
  if (typeof value === 'string') return value
  const text = value.toLocaleString('ko-KR')
  return isPercent ? `${text}%` : text
}
