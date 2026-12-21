import { useEffect, useMemo, useRef, useState } from 'react'
import { canUseLogScale, chartData, defaultCharts, isDrawable, isMonthlyLine } from '../core/charts'
import { incompleteMonths } from '../core/profile'
import type { ChartSpec, Metric, ParsedTable } from '../core/types'
import { ChartCanvas } from './ChartCanvas'

const CHART_TYPES: { value: ChartSpec['type']; label: string }[] = [
  { value: 'bar', label: '막대' },
  { value: 'line', label: '꺾은선' },
  { value: 'area', label: '영역' },
  { value: 'pie', label: '원형' },
  { value: 'scatter', label: '산점도' },
  { value: 'bubble', label: '버블' },
  { value: 'histogram', label: '히스토그램' },
]
const AGG_OPTIONS: { value: ChartSpec['agg']; label: string }[] = [
  { value: 'sum', label: '합계' },
  { value: 'mean', label: '평균' },
  { value: 'count', label: '개수' },
  { value: 'none', label: '없음' },
]
const SCALE_OPTIONS: { value: NonNullable<ChartSpec['scale']>; label: string }[] = [
  { value: 'linear', label: '선형' },
  { value: 'log', label: '로그' },
]
const combinationCache = new WeakMap<ParsedTable, CombinationIndex>()

interface CombinationIndex {
  types: Set<ChartSpec['type']>
  xs: Map<ChartSpec['type'], Set<string>>
  firstByType: Map<ChartSpec['type'], ChartSpec>
  firstByTypeX: Map<string, ChartSpec>
}

interface ChartPanelProps {
  table: ParsedTable
  metric: Metric | null
  recommended?: ChartSpec[]
  gptStatus?: 'idle' | 'loading' | 'done' | 'error'
  gptError?: string | null
  savedEdits?: { sourceKey: string; edits: Record<string, ChartSpec> } | null
  onEditsChange?: (edits: { sourceKey: string; edits: Record<string, ChartSpec> }) => void
}

export function ChartPanel({
  table,
  metric,
  recommended = [],
  gptStatus = 'idle',
  gptError = null,
  savedEdits = null,
  onEditsChange,
}: ChartPanelProps) {
  const defaults = defaultCharts(table, metric).filter(
    (chart) => !recommended.some((item) => sameChart(item, chart)),
  )
  const partialMonths = incompleteMonths(table)
  const sourceKey = useMemo(
    () =>
      JSON.stringify({
        fileName: table.fileName,
        metric,
        columns: table.columns.map((column) => `${column.name}:${column.type}`),
        recommended,
      }),
    [table, metric, recommended],
  )
  const [editState, setEditState] = useState<{ sourceKey: string; edits: Record<string, ChartSpec> }>(() =>
    savedEdits && savedEdits.sourceKey === sourceKey
      ? { sourceKey, edits: savedEdits.edits }
      : { sourceKey, edits: {} },
  )
  const edits = useMemo(
    () => (editState.sourceKey === sourceKey ? editState.edits : {}),
    [editState, sourceKey],
  )

  useEffect(() => {
    onEditsChange?.({ sourceKey, edits })
  }, [sourceKey, edits, onEditsChange])

  function updateEdits(updater: (current: Record<string, ChartSpec>) => Record<string, ChartSpec>) {
    setEditState((current) => {
      const base = current.sourceKey === sourceKey ? current.edits : {}
      return { sourceKey, edits: updater(base) }
    })
  }

  return (
    <section id="charts" className="flex w-full min-w-0 flex-col gap-4">
      <h2 className="text-xl font-semibold text-slate-900">차트</h2>
      {gptStatus === 'loading' ? (
        <p className="text-slate-700" role="status" aria-live="polite">
          추천 차트를 만들고 있어요.
        </p>
      ) : null}
      {gptError ? (
        <p className="text-blue-800" role="alert" aria-live="assertive">
          {gptError}
        </p>
      ) : null}
      {gptStatus === 'done' && recommended.length === 0 ? (
        <p className="text-slate-700">추천 차트를 그릴 수 없어요. 기본 차트는 그대로 볼 수 있어요.</p>
      ) : null}
      {recommended.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {recommended.map((chart, index) => (
            <ChartCard
              key={`recommended-${index}-${chart.type}-${chart.x}-${chart.y}-${chart.agg}`}
              original={chart}
              spec={edits[`recommended-${index}`] ?? chart}
              table={table}
              partialMonths={partialMonths}
              onChange={(next) => updateEdits((current) => ({ ...current, [`recommended-${index}`]: next }))}
              onReset={() =>
                updateEdits((current) => {
                  const next = { ...current }
                  delete next[`recommended-${index}`]
                  return next
                })
              }
            />
          ))}
        </div>
      ) : null}
      {defaults.length === 0 && recommended.length === 0 ? (
        <p className="text-slate-700">그릴 수 있는 차트가 없어요.</p>
      ) : defaults.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {defaults.map((chart, index) => (
            <ChartCard
              key={`default-${index}-${chart.type}-${chart.x}-${chart.y}-${chart.agg}`}
              original={chart}
              spec={edits[`default-${index}`] ?? chart}
              table={table}
              partialMonths={partialMonths}
              onChange={(next) => updateEdits((current) => ({ ...current, [`default-${index}`]: next }))}
              onReset={() =>
                updateEdits((current) => {
                  const next = { ...current }
                  delete next[`default-${index}`]
                  return next
                })
              }
            />
          ))}
        </div>
      ) : null}
    </section>
  )
}

function sameChart(left: ChartSpec, right: ChartSpec): boolean {
  return (
    left.type === right.type &&
    left.x === right.x &&
    left.y === right.y &&
    (left.r ?? null) === (right.r ?? null) &&
    left.agg === right.agg &&
    (left.scale ?? 'linear') === (right.scale ?? 'linear')
  )
}

function ChartCard({
  original,
  spec,
  table,
  partialMonths,
  onChange,
  onReset,
}: {
  original: ChartSpec
  spec: ChartSpec
  table: ParsedTable
  partialMonths: string[]
  onChange: (spec: ChartSpec) => void
  onReset: () => void
}) {
  const shown = isDrawable(spec, table) ? spec : original
  const data = chartData(shown, table)
  const monthly = isMonthlyLine(shown, table)
  const notes =
    (shown.type === 'line' || shown.type === 'area') && monthly
      ? partialMonths.filter((month) => data.some((point) => point.x === month))
      : []
  const [editing, setEditing] = useState(false)
  const chartRef = useRef<HTMLDivElement>(null)
  const changed = !sameChart(shown, original) || shown.title !== original.title

  if (!isDrawable(shown, table)) return null

  return (
    <article className="min-w-0 rounded-lg border border-slate-200 p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <h3 className="font-semibold text-slate-900">{shown.title}</h3>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="rounded-md border border-blue-600 px-3 py-1 text-sm text-blue-600 hover:bg-blue-50"
            onClick={() => setEditing((value) => !value)}
          >
            편집
          </button>
          {changed ? (
            <button
              type="button"
              className="rounded-md border border-blue-600 px-3 py-1 text-sm text-blue-600 hover:bg-blue-50"
              onClick={() => {
                onReset()
                setEditing(false)
              }}
            >
              되돌리기
            </button>
          ) : null}
          <button
            type="button"
            className="rounded-md border border-blue-600 px-3 py-1 text-sm text-blue-600 hover:bg-blue-50"
            onClick={() => {
              if (chartRef.current) void saveChartPng(shown.title, chartRef.current)
            }}
          >
            차트 저장
          </button>
        </div>
      </div>

      {editing ? (
        <ChartEditor
          spec={shown}
          table={table}
          onChange={(next) => onChange({ ...next, title: chartTitle(next), reason: original.reason })}
        />
      ) : null}

      <div ref={chartRef} className="h-72 min-w-0 bg-white" role="img" aria-label={chartAriaLabel(shown)}>
        <ChartCanvas spec={shown} table={table} />
      </div>
      {notes.map((month) => (
        <p key={month} className="mt-2 text-sm text-slate-600">
          {month}은 일부 기간의 값이에요.
        </p>
      ))}
      {shown.reason ? <p className="mt-2 text-sm text-slate-600">{shown.reason}</p> : null}
    </article>
  )
}

function ChartEditor({
  spec,
  table,
  onChange,
}: {
  spec: ChartSpec
  table: ParsedTable
  onChange: (spec: ChartSpec) => void
}) {
  const logAvailable = canUseLogScale(spec, table)
  const index = combinationIndex(table)

  return (
    <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
      <label className="flex flex-col gap-1 text-sm text-slate-700">
        종류
        <select
          className="rounded-md border border-slate-300 bg-white px-2 py-2"
          value={spec.type}
          onChange={(event) => {
            const type = event.target.value as ChartSpec['type']
            const next = completeSpec(table, { ...spec, type })
            if (next) onChange(next)
          }}
        >
          {CHART_TYPES.map((option) => (
            <option key={option.value} value={option.value} disabled={!index.types.has(option.value)}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm text-slate-700">
        x 열
        <select
          className="rounded-md border border-slate-300 bg-white px-2 py-2"
          value={spec.x}
          onChange={(event) => {
            const next = completeSpec(table, { ...spec, x: event.target.value })
            if (next) onChange(next)
          }}
        >
          {table.columns.map((column) => (
            <option key={column.name} value={column.name} disabled={!index.xs.get(spec.type)?.has(column.name)}>
              {column.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm text-slate-700">
        y 열
        <select
          className="rounded-md border border-slate-300 bg-white px-2 py-2"
          value={spec.y ?? ''}
          disabled={spec.type === 'histogram'}
          onChange={(event) => {
            const y = event.target.value === '' ? null : event.target.value
            const next = completeSpec(table, { ...spec, y })
            if (next) onChange(next)
          }}
        >
          <option value="" disabled={!canUseY(table, spec, null)}>
            없음
          </option>
          {table.columns.map((column) => (
            <option key={column.name} value={column.name} disabled={!canUseY(table, spec, column.name)}>
              {column.name}
            </option>
          ))}
        </select>
      </label>
      {spec.type === 'bubble' ? (
        <label className="flex flex-col gap-1 text-sm text-slate-700">
          크기 열
          <select
            className="rounded-md border border-slate-300 bg-white px-2 py-2"
            value={spec.r ?? ''}
            onChange={(event) => {
              const next = completeSpec(table, { ...spec, r: event.target.value })
              if (next) onChange(next)
            }}
          >
            {table.columns.map((column) => (
              <option key={column.name} value={column.name} disabled={!canUseR(table, spec, column.name)}>
                {column.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="flex flex-col gap-1 text-sm text-slate-700">
        계산 방식
        <select
          className="rounded-md border border-slate-300 bg-white px-2 py-2"
          value={spec.agg}
          disabled={spec.type === 'histogram' || spec.type === 'scatter' || spec.type === 'bubble'}
          onChange={(event) => {
            const next = completeSpec(table, { ...spec, agg: event.target.value as ChartSpec['agg'] })
            if (next) onChange(next)
          }}
        >
          {AGG_OPTIONS.map((option) => (
            <option key={option.value} value={option.value} disabled={!canUseAgg(table, spec, option.value)}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm text-slate-700">
        척도
        <select
          className="rounded-md border border-slate-300 bg-white px-2 py-2"
          value={spec.scale ?? 'linear'}
          disabled={spec.type === 'pie'}
          onChange={(event) => {
            const next = completeSpec(table, { ...spec, scale: event.target.value as ChartSpec['scale'] })
            if (next) onChange(next)
          }}
        >
          {SCALE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value} disabled={option.value === 'log' && !logAvailable}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

function canUseY(table: ParsedTable, spec: ChartSpec, y: string | null): boolean {
  return isDrawable({ ...spec, y }, table)
}

function canUseR(table: ParsedTable, spec: ChartSpec, r: string): boolean {
  return isDrawable({ ...spec, r }, table)
}

function canUseAgg(table: ParsedTable, spec: ChartSpec, agg: ChartSpec['agg']): boolean {
  return isDrawable({ ...spec, agg }, table)
}

function combinationIndex(table: ParsedTable): CombinationIndex {
  const cached = combinationCache.get(table)
  if (cached) return cached

  const index: CombinationIndex = {
    types: new Set(),
    xs: new Map(),
    firstByType: new Map(),
    firstByTypeX: new Map(),
  }
  const columnsByType = {
    date: table.columns.filter((column) => column.type === 'date'),
    category: table.columns.filter((column) => column.type === 'category'),
    number: table.columns.filter((column) => column.type === 'number'),
  }
  const allYs: (string | null)[] = [null, ...table.columns.map((column) => column.name)]
  const numberYs: (string | null)[] = [null, ...columnsByType.number.map((column) => column.name)]
  const numberRs: (string | null)[] = columnsByType.number.map((column) => column.name)

  for (const type of CHART_TYPES.map((item) => item.value)) {
    const xColumns =
      type === 'line' || type === 'area'
        ? columnsByType.date
        : type === 'bar' || type === 'pie'
          ? columnsByType.category
          : columnsByType.number
    const ys = type === 'scatter' || type === 'bubble' ? numberYs : type === 'histogram' ? [null] : allYs
    const rs = type === 'bubble' ? numberRs : [null]

    for (const column of xColumns) {
      for (const y of ys) {
        for (const r of rs) {
          for (const agg of AGG_OPTIONS.map((item) => item.value)) {
            rememberSpec(index, table, {
              title: '',
              type,
              x: column.name,
              y,
              r,
              agg,
              scale: 'linear',
              reason: '',
            })
          }
        }
      }
    }
  }

  combinationCache.set(table, index)
  return index
}

function rememberSpec(index: CombinationIndex, table: ParsedTable, spec: ChartSpec) {
  if (!isDrawable(spec, table)) return
  index.types.add(spec.type)
  const xs = index.xs.get(spec.type) ?? new Set<string>()
  xs.add(spec.x)
  index.xs.set(spec.type, xs)
  if (!index.firstByType.has(spec.type)) index.firstByType.set(spec.type, spec)
  const key = `${spec.type}\0${spec.x}`
  if (!index.firstByTypeX.has(key)) index.firstByTypeX.set(key, spec)
}

function completeSpec(table: ParsedTable, draft: ChartSpec): ChartSpec | null {
  const normalized = normalizeSpec(table, draft)
  if (isDrawable(normalized, table) && (normalized.scale !== 'log' || canUseLogScale(normalized, table))) {
    return normalized
  }

  const index = combinationIndex(table)
  const fallback = index.firstByTypeX.get(`${normalized.type}\0${normalized.x}`) ?? index.firstByType.get(normalized.type) ?? null
  if (!fallback) return null
  return { ...fallback, scale: normalized.scale === 'log' && canUseLogScale(fallback, table) ? 'log' : 'linear' }
}

function normalizeSpec(table: ParsedTable, draft: ChartSpec): ChartSpec {
  if (draft.type !== 'bubble') {
    return { ...draft, r: null, scale: draft.type === 'pie' ? 'linear' : (draft.scale ?? 'linear') }
  }

  const numberColumns = table.columns.filter((column) => column.type === 'number').map((column) => column.name)
  const x = table.columns.find((column) => column.name === draft.x)?.type === 'number' ? draft.x : (numberColumns[0] ?? draft.x)
  const y = draft.y && table.columns.find((column) => column.name === draft.y)?.type === 'number' ? draft.y : (numberColumns.find((name) => name !== x) ?? numberColumns[0] ?? null)
  const r =
    draft.r && table.columns.find((column) => column.name === draft.r)?.type === 'number'
      ? draft.r
      : (numberColumns.find((name) => name !== x && name !== y) ?? numberColumns[0] ?? null)

  return { ...draft, x, y, r, agg: 'none', scale: draft.scale ?? 'linear' }
}

function chartTitle(spec: ChartSpec): string {
  if (spec.type === 'histogram') return `${spec.x} 분포`
  if (spec.type === 'scatter') return `${spec.x}와 ${spec.y ?? ''} 관계`
  if (spec.type === 'bubble') return `${spec.x}, ${spec.y ?? ''}, ${spec.r ?? ''} 관계`
  const agg = spec.agg === 'mean' ? '평균' : spec.agg === 'count' ? '개수' : spec.agg === 'none' ? '' : '합계'
  const metric = spec.agg === 'count' || !spec.y ? '행 수' : `${spec.y} ${agg}`.trim()
  if (spec.type === 'line') return `${metric} 추이`
  if (spec.type === 'area') return `${metric} 영역`
  if (spec.type === 'pie') return `${spec.x}별 ${metric} 비중`
  return `${spec.x}별 ${metric}`
}

function chartAriaLabel(spec: ChartSpec): string {
  const type = CHART_TYPES.find((item) => item.value === spec.type)?.label ?? spec.type
  if (spec.type === 'histogram') return `${spec.title}. ${spec.x} 값의 분포를 보여 주는 ${type} 차트예요.`
  if (spec.type === 'scatter') return `${spec.title}. ${spec.x}와 ${spec.y ?? ''}의 관계를 보여 주는 ${type} 차트예요.`
  if (spec.type === 'bubble') {
    return `${spec.title}. ${spec.x}, ${spec.y ?? ''}, ${spec.r ?? ''}의 관계를 보여 주는 ${type} 차트예요.`
  }
  const y = spec.agg === 'count' || !spec.y ? '행 수' : spec.y
  return `${spec.title}. ${spec.x}에 따른 ${y}을 보여 주는 ${type} 차트예요.`
}

async function saveChartPng(title: string, container: HTMLElement) {
  const source = container.querySelector('canvas')
  if (!source) return

  const rect = source.getBoundingClientRect()
  const width = Math.max(1, Math.round(rect.width))
  const height = Math.max(1, Math.round(rect.height))
  const titleHeight = 48
  const scale = 2
  const canvas = document.createElement('canvas')
  canvas.width = width * scale
  canvas.height = (height + titleHeight) * scale
  const context = canvas.getContext('2d')
  if (!context) return
  context.scale(scale, scale)
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height + titleHeight)
  context.fillStyle = '#0f172a'
  context.font = '600 18px sans-serif'
  context.fillText(title, 16, 30, width - 32)
  context.drawImage(source, 0, titleHeight, width, height)

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) return
  const downloadUrl = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = downloadUrl
  link.download = `${sanitizeFileName(title)}.png`
  link.click()
  URL.revokeObjectURL(downloadUrl)
}

function sanitizeFileName(title: string): string {
  const cleaned = title.replace(/[\\/:*?"<>|]/g, ' ').trim()
  return cleaned === '' ? 'chart' : cleaned
}
