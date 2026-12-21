import { metricLabelOf } from './profile'
import type { ChartSpec, Metric, ParsedTable } from './types'

export interface ChartPoint {
  x: string | number
  y: number
  r?: number // 버블 크기. 픽셀이 아니라 원본 숫자다.
}

const NICE_STEPS = [1, 2, 2.5, 5]

export function isDrawable(spec: ChartSpec, table: ParsedTable): boolean {
  const x = table.columns.find((column) => column.name === spec.x)
  if (!x) return false

  if (spec.type === 'histogram') return x.type === 'number'
  if (spec.type === 'scatter') {
    const y = table.columns.find((column) => column.name === spec.y)
    return x.type === 'number' && y?.type === 'number'
  }
  if (spec.type === 'bubble') {
    const y = table.columns.find((column) => column.name === spec.y)
    const r = table.columns.find((column) => column.name === spec.r)
    return x.type === 'number' && y?.type === 'number' && r?.type === 'number'
  }

  const yOk = spec.agg === 'count' || table.columns.find((column) => column.name === spec.y)?.type === 'number'
  if (!yOk) return false
  if (spec.type === 'line' || spec.type === 'area') return x.type === 'date'
  if (spec.type === 'bar' || spec.type === 'pie') return x.type === 'category'
  return false
}

export function chartData(spec: ChartSpec, table: ParsedTable): ChartPoint[] {
  if (!isDrawable(spec, table)) return []
  if (spec.type === 'line' || spec.type === 'area') return lineData(spec, table)
  if (spec.type === 'bar' || spec.type === 'pie') return barData(spec, table)
  if (spec.type === 'histogram') return histogramData(spec, table)
  if (spec.type === 'bubble') return bubbleData(spec, table)
  return scatterData(spec, table)
}

export function canUseLogScale(spec: ChartSpec, table: ParsedTable): boolean {
  if (spec.type === 'pie' || !isDrawable(spec, table)) return false
  const data = chartData(spec, table)
  if (data.length === 0) return false

  if (spec.type === 'scatter' || spec.type === 'bubble') {
    return data.every((point) => typeof point.x === 'number' && point.x > 0 && point.y > 0)
  }

  return data.every((point) => point.y > 0)
}

export function defaultCharts(table: ParsedTable, metric: Metric | null): ChartSpec[] {
  const charts: ChartSpec[] = []
  const dateColumn = table.columns.find((column) => column.type === 'date')
  const categoryColumns = table.columns.filter((column) => column.type === 'category').slice(0, 2)
  const metricName = metric?.column ?? null
  const agg = metric ? metric.agg : 'count'
  const label = metricLabelOf(metric)

  if (dateColumn) {
    charts.push({
      title: `${label} 추이`,
      type: 'line',
      x: dateColumn.name,
      y: metricName,
      r: null,
      agg,
      scale: 'linear',
      reason: '',
    })
  }

  for (const column of categoryColumns) {
    charts.push({
      title: `${column.name}별 ${label}`,
      type: 'bar',
      x: column.name,
      y: metricName,
      r: null,
      agg,
      scale: 'linear',
      reason: '',
    })
  }

  if (metric) {
    charts.push({
      title: `${metric.column} 분포`,
      type: 'histogram',
      x: metric.column,
      y: null,
      r: null,
      agg: 'none',
      scale: 'linear',
      reason: '',
    })
  }

  return charts.filter((chart) => isDrawable(chart, table))
}

export function isMonthlyLine(spec: ChartSpec, table: ParsedTable): boolean {
  if (spec.type !== 'line' && spec.type !== 'area') return false
  const dates = table.rows
    .map((row) => row[spec.x])
    .filter((value): value is string => typeof value === 'string')
    .sort()
  if (dates.length === 0) return false
  return dayDiff(dates[0], dates[dates.length - 1]) > 62
}

function lineData(spec: ChartSpec, table: ParsedTable): ChartPoint[] {
  const monthly = isMonthlyLine(spec, table)
  const groups = new Map<string, ParsedTable['rows']>()

  for (const row of table.rows) {
    const date = row[spec.x]
    if (typeof date !== 'string') continue
    const key = monthly ? date.slice(0, 7) : date
    const list = groups.get(key) ?? []
    list.push(row)
    groups.set(key, list)
  }

  return [...groups.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([x, rows]) => ({ x, y: aggregate(spec, rows) }))
}

function barData(spec: ChartSpec, table: ParsedTable): ChartPoint[] {
  const groups = new Map<string, ParsedTable['rows']>()
  for (const row of table.rows) {
    const key = row[spec.x]
    if (key === null) continue
    const name = String(key)
    const list = groups.get(name) ?? []
    list.push(row)
    groups.set(name, list)
  }

  return [...groups.entries()]
    .map(([x, rows]) => ({ x, y: aggregate(spec, rows) }))
    .sort((left, right) => right.y - left.y || String(left.x).localeCompare(String(right.x), 'ko'))
    .slice(0, 12)
}

function histogramData(spec: ChartSpec, table: ParsedTable): ChartPoint[] {
  const values = table.rows.map((row) => row[spec.x]).filter((value): value is number => typeof value === 'number')
  if (values.length === 0) return []

  const min = Math.min(...values)
  const max = Math.max(...values)
  const width = binWidth(min, max, values.length)
  const start = Math.floor(min / width) * width
  const edges: number[] = []

  for (let edge = start; edge <= max || edges.length === 0; edge += width) {
    edges.push(edge)
    if (edge + width > max && max >= edge) break
  }

  const lastEdge = edges[edges.length - 1]
  if (lastEdge !== undefined && lastEdge + width <= max) {
    edges.push(lastEdge + width)
  }

  const bins: ChartPoint[] = edges.map((edge) => ({ x: edge, y: 0 }))

  for (const value of values) {
    let index = Math.floor((value - start) / width)
    if (index >= bins.length) index = bins.length - 1
    if (index < 0) index = 0
    const bin = bins[index]
    if (bin) bin.y += 1
  }

  return bins
}

function scatterData(spec: ChartSpec, table: ParsedTable): ChartPoint[] {
  const points = table.rows
    .map((row) => {
      const x = row[spec.x]
      const y = spec.y ? row[spec.y] : null
      if (typeof x !== 'number' || typeof y !== 'number') return null
      return { x, y }
    })
    .filter((point): point is { x: number; y: number } => point !== null)

  return samplePoints(points)
}

function bubbleData(spec: ChartSpec, table: ParsedTable): ChartPoint[] {
  const points = table.rows
    .map((row) => {
      const x = row[spec.x]
      const y = spec.y ? row[spec.y] : null
      const r = spec.r ? row[spec.r] : null
      if (typeof x !== 'number' || typeof y !== 'number' || typeof r !== 'number') return null
      return { x, y, r }
    })
    .filter((point): point is { x: number; y: number; r: number } => point !== null)

  return samplePoints(points)
}

function samplePoints(points: ChartPoint[]): ChartPoint[] {
  if (points.length <= 1000) return points

  const sampled: ChartPoint[] = []
  for (let i = 0; i < 1000; i += 1) {
    const index = Math.round((i * (points.length - 1)) / 999)
    const point = points[index]
    if (point) sampled.push(point)
  }
  return sampled
}

function aggregate(spec: ChartSpec, rows: ParsedTable['rows']): number {
  if (spec.agg === 'count' || !spec.y) return rows.length
  const values = rows.map((row) => row[spec.y as string]).filter((value): value is number => typeof value === 'number')
  if (values.length === 0) return 0
  if (spec.agg === 'mean') return values.reduce((sum, value) => sum + value, 0) / values.length
  return values.reduce((sum, value) => sum + value, 0)
}

function binWidth(min: number, max: number, count: number): number {
  const range = max - min
  if (range === 0) return niceNumber(Math.max(Math.abs(min), 1) / 10 || 1)

  const target = Math.min(20, Math.max(5, Math.round(Math.sqrt(count))))
  let width = niceNumber(range / target)
  let bins = Math.ceil(range / width) + (max === Math.floor(min / width) * width + Math.ceil(range / width) * width ? 0 : 0)

  while (bins > 20) {
    width = nextNice(width)
    bins = Math.ceil((max - Math.floor(min / width) * width) / width)
  }
  while (bins < 5 && width > 0) {
    const smaller = previousNice(width)
    if (smaller === width) break
    const nextBins = Math.ceil((max - Math.floor(min / smaller) * smaller) / smaller)
    if (nextBins > 20) break
    width = smaller
    bins = nextBins
  }

  return width
}

function niceNumber(value: number): number {
  if (value <= 0) return 1
  const exponent = Math.floor(Math.log10(value))
  const magnitude = 10 ** exponent
  const residual = value / magnitude
  const step = NICE_STEPS.find((candidate) => residual <= candidate) ?? 10
  return step * magnitude
}

function nextNice(width: number): number {
  const exponent = Math.floor(Math.log10(width))
  const magnitude = 10 ** exponent
  const residual = width / magnitude
  const index = NICE_STEPS.findIndex((step) => Math.abs(step - residual) < 1e-9)
  if (index >= 0 && index < NICE_STEPS.length - 1) return NICE_STEPS[index + 1] * magnitude
  return 10 * magnitude
}

function previousNice(width: number): number {
  const exponent = Math.floor(Math.log10(width))
  const magnitude = 10 ** exponent
  const residual = width / magnitude
  const index = NICE_STEPS.findIndex((step) => Math.abs(step - residual) < 1e-9)
  if (index > 0) return NICE_STEPS[index - 1] * magnitude
  return 5 * (magnitude / 10)
}

function dayDiff(start: string, end: string): number {
  const startTime = Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)) - 1, Number(start.slice(8, 10)))
  const endTime = Date.UTC(Number(end.slice(0, 4)), Number(end.slice(5, 7)) - 1, Number(end.slice(8, 10)))
  return Math.round((endTime - startTime) / 86_400_000)
}
