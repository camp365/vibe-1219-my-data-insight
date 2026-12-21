import type { DataProfile, Fact, Metric, ParsedTable } from './types'

const METRIC_NAME_PARTS = ['매출', '금액', '합계', '판매액', '비용', '수익', '생산량', 'amount', 'sales', 'revenue', 'total', 'cost']
const MEAN_NAME_PARTS = ['단가', '가격', '평균', '비율', '점수', '나이', '온도', '습도', '압력', 'price', 'rate', 'avg', 'score', 'temp']

export interface NumericStat {
  column: string
  mean: number
  median: number
  min: number
  max: number
  outliers: number
}

export interface Correlation {
  left: string
  right: string
  value: number
}

export function pickMetric(table: ParsedTable): Metric | null {
  const numberColumns = table.columns.filter((column) => column.type === 'number')
  if (numberColumns.length === 0) return null

  const preferred = numberColumns.find((column) => containsAny(column.name, METRIC_NAME_PARTS))
  const column = preferred ?? numberColumns[0]
  return { column: column.name, agg: aggForColumn(column.name) }
}

export function aggForColumn(name: string): Metric['agg'] {
  if (name.endsWith('율') || name.endsWith('률')) return 'mean'
  return containsAny(name, MEAN_NAME_PARTS) ? 'mean' : 'sum'
}

export function numericStats(table: ParsedTable): NumericStat[] {
  return table.columns
    .filter((column) => column.type === 'number')
    .map((column) => {
      const values = numberValues(table, column.name)
      if (values.length === 0) {
        return { column: column.name, mean: 0, median: 0, min: 0, max: 0, outliers: 0 }
      }

      const sorted = [...values].sort((left, right) => left - right)
      const q1 = quantileInc(sorted, 0.25)
      const q3 = quantileInc(sorted, 0.75)
      const iqr = q3 - q1
      const low = q1 - 1.5 * iqr
      const high = q3 + 1.5 * iqr

      return {
        column: column.name,
        mean: mean(values),
        median: quantileInc(sorted, 0.5),
        min: sorted[0] ?? 0,
        max: sorted[sorted.length - 1] ?? 0,
        outliers: values.filter((value) => value < low || value > high).length,
      }
    })
}

export function correlations(table: ParsedTable): Correlation[] {
  const columns = table.columns.filter((column) => column.type === 'number').map((column) => column.name)
  const pairs: Correlation[] = []

  for (let i = 0; i < columns.length; i += 1) {
    for (let j = i + 1; j < columns.length; j += 1) {
      const left = columns[i]
      const right = columns[j]
      const value = pearson(table, left, right)
      if (value !== null && Math.abs(value) >= 0.5) {
        pairs.push({ left, right, value })
      }
    }
  }

  return pairs.sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, 5)
}

export function incompleteMonths(table: ParsedTable): string[] {
  const dateColumn = firstDateColumn(table)
  if (!dateColumn) return []

  const dates = table.rows
    .map((row) => row[dateColumn])
    .filter((value): value is string => typeof value === 'string')
    .sort()

  if (dates.length === 0) return []

  const first = dates[0]
  const last = dates[dates.length - 1]
  const months = new Set<string>()

  if (Number(first.slice(8, 10)) > 6) months.add(first.slice(0, 7))

  const lastDay = Number(last.slice(8, 10))
  const remaining = daysInMonth(last) - lastDay
  if (remaining >= 5) months.add(last.slice(0, 7))

  return [...months]
}

export function buildProfile(table: ParsedTable, metric: Metric | null, excluded: string[]): DataProfile {
  const excludedSet = new Set(excluded)
  const columns = table.columns
    .filter((column) => !excludedSet.has(column.name))
    .slice(0, 50)
    .map((column) => ({
      name: column.name,
      type: column.type,
      missing: column.missing,
      examples: column.examples,
    }))

  const facts: Fact[] = []
  const metricLabel = metricLabelOf(metric)
  const incomplete = new Set(incompleteMonths(table))

  addFact(facts, `전체 ${metricLabel}`, roundGeneral(metricValue(metric, table.rows)))

  const dateColumn = firstDateColumn(table, excludedSet)
  if (dateColumn) {
    const dates = table.rows
      .map((row) => row[dateColumn])
      .filter((value): value is string => typeof value === 'string')
      .sort()
    if (dates.length > 0) {
      addFact(facts, `${dateColumn} 시작`, dates[0])
      addFact(facts, `${dateColumn} 끝`, dates[dates.length - 1])
    }

    const monthly = monthlyValues(table, metric, dateColumn)
    const recent = monthly.slice(-24)
    for (let index = 0; index < recent.length; index += 1) {
      const current = recent[index]
      const partial = incomplete.has(current.month)
      const suffix = partial ? ' (일부 기간)' : ''
      addFact(facts, `${current.month} ${metricLabel}${suffix}`, roundGeneral(current.value))

      if (index === 0) continue
      const previous = recent[index - 1]
      if (partial || incomplete.has(previous.month) || previous.value === 0) continue
      const change = ((current.value - previous.value) / previous.value) * 100
      addFact(facts, `${current.month} ${metricLabel} 전월 대비(%)`, roundPercent(change))
    }
  }

  const categoryColumns = table.columns
    .filter((column) => column.type === 'category' && !excludedSet.has(column.name))
    .slice(0, 4)
  const includeShare = metric === null || metric.agg === 'sum'
  const total = metricValue(metric, table.rows)

  for (const column of categoryColumns) {
    const groups = groupValues(table, metric, column.name)
      .sort((left, right) => right.value - left.value || left.name.localeCompare(right.name, 'ko'))
      .slice(0, 8)

    for (const group of groups) {
      addFact(facts, `${column.name}=${group.name} ${metricLabel}`, roundGeneral(group.value))
      if (includeShare && total !== 0) {
        addFact(facts, `${column.name}=${group.name} 비중(%)`, roundPercent((group.value / total) * 100))
      }
    }
  }

  for (const stat of numericStats(table).filter((item) => !excludedSet.has(item.column))) {
    addFact(facts, `${stat.column} 평균`, roundGeneral(stat.mean))
    addFact(facts, `${stat.column} 중앙값`, roundGeneral(stat.median))
    addFact(facts, `${stat.column} 최솟값`, roundGeneral(stat.min))
    addFact(facts, `${stat.column} 최댓값`, roundGeneral(stat.max))
    if (stat.outliers > 0) addFact(facts, `${stat.column} 이상치 개수`, stat.outliers)
  }

  for (const column of table.columns.filter((item) => !excludedSet.has(item.name))) {
    if (column.missing > 0) addFact(facts, `${column.name} 빈 값 개수`, column.missing)
    if (column.invalid > 0) addFact(facts, `${column.name} 형식 오류 개수`, column.invalid)
  }

  for (const pair of correlations(table).filter((item) => !excludedSet.has(item.left) && !excludedSet.has(item.right))) {
    addFact(facts, `${pair.left}·${pair.right} 상관계수`, roundCorr(pair.value))
  }

  return {
    rowCount: table.rows.length,
    columns,
    facts: facts.slice(0, 200),
  }
}

export function metricLabelOf(metric: Metric | null): string {
  if (!metric) return '행 수'
  return `${metric.column} ${metric.agg === 'mean' ? '평균' : '합계'}`
}

function containsAny(name: string, parts: string[]): boolean {
  const lower = name.toLowerCase()
  return parts.some((part) => lower.includes(part.toLowerCase()))
}

function firstDateColumn(table: ParsedTable, excluded = new Set<string>()): string | null {
  return table.columns.find((column) => column.type === 'date' && !excluded.has(column.name))?.name ?? null
}

function numberValues(table: ParsedTable, column: string): number[] {
  return table.rows.map((row) => row[column]).filter((value): value is number => typeof value === 'number')
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function quantileInc(sorted: number[], p: number): number {
  if (sorted.length === 1) return sorted[0] ?? 0
  const position = (sorted.length - 1) * p
  const low = Math.floor(position)
  const high = Math.ceil(position)
  const weight = position - low
  return (sorted[low] ?? 0) * (1 - weight) + (sorted[high] ?? 0) * weight
}

function pearson(table: ParsedTable, left: string, right: string): number | null {
  const xs: number[] = []
  const ys: number[] = []
  for (const row of table.rows) {
    const x = row[left]
    const y = row[right]
    if (typeof x === 'number' && typeof y === 'number') {
      xs.push(x)
      ys.push(y)
    }
  }
  if (xs.length < 2) return null

  const meanX = mean(xs)
  const meanY = mean(ys)
  let cov = 0
  let varX = 0
  let varY = 0
  for (let i = 0; i < xs.length; i += 1) {
    const dx = xs[i] - meanX
    const dy = ys[i] - meanY
    cov += dx * dy
    varX += dx * dx
    varY += dy * dy
  }
  if (varX === 0 || varY === 0) return null
  return cov / Math.sqrt(varX * varY)
}

function metricValue(metric: Metric | null, rows: ParsedTable['rows']): number {
  if (!metric) return rows.length
  const values = rows.map((row) => row[metric.column]).filter((value): value is number => typeof value === 'number')
  if (values.length === 0) return 0
  if (metric.agg === 'mean') return mean(values)
  return values.reduce((sum, value) => sum + value, 0)
}

function monthlyValues(table: ParsedTable, metric: Metric | null, dateColumn: string): { month: string; value: number }[] {
  const groups = new Map<string, ParsedTable['rows']>()
  for (const row of table.rows) {
    const date = row[dateColumn]
    if (typeof date !== 'string') continue
    const month = date.slice(0, 7)
    const list = groups.get(month) ?? []
    list.push(row)
    groups.set(month, list)
  }

  return [...groups.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([month, rows]) => ({ month, value: metricValue(metric, rows) }))
}

function groupValues(table: ParsedTable, metric: Metric | null, column: string): { name: string; value: number }[] {
  const groups = new Map<string, ParsedTable['rows']>()
  for (const row of table.rows) {
    const key = row[column]
    if (key === null) continue
    const name = String(key)
    const list = groups.get(name) ?? []
    list.push(row)
    groups.set(name, list)
  }

  return [...groups.entries()].map(([name, rows]) => ({ name, value: metricValue(metric, rows) }))
}

function daysInMonth(date: string): number {
  const year = Number(date.slice(0, 4))
  const month = Number(date.slice(5, 7))
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function addFact(facts: Fact[], label: string, value: number | string) {
  facts.push({ id: `f${facts.length + 1}`, label, value })
}

function roundGeneral(value: number): number {
  if (Math.abs(value) >= 100) return Math.round(value)
  return Math.round(value * 100) / 100
}

function roundPercent(value: number): number {
  return Math.round(value * 10) / 10
}

function roundCorr(value: number): number {
  return Math.round(value * 100) / 100
}
