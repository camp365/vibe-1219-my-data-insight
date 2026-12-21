import { useEffect, useMemo, useState } from 'react'
import type { Cell, ColumnType, ParsedTable, RawTable } from '../core/types'

const PAGE_SIZE = 10

const TYPE_OPTIONS: { value: ColumnType; label: string }[] = [
  { value: 'date', label: '날짜' },
  { value: 'number', label: '숫자' },
  { value: 'category', label: '분류' },
  { value: 'text', label: '글자' },
]

interface DataTableProps {
  raw: RawTable
  table: ParsedTable
  onTypeChange: (columnName: string, type: ColumnType) => void
  excluded: string[]
  metricColumn: string | null
  onToggleColumn: (columnName: string) => void
}

type SortDirection = 'asc' | 'desc'

export function DataTable({
  raw,
  table,
  onTypeChange,
  excluded,
  metricColumn,
  onToggleColumn,
}: DataTableProps) {
  const [query, setQuery] = useState('')
  const [appliedQuery, setAppliedQuery] = useState('')
  const [sortColumn, setSortColumn] = useState<string | null>(null)
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc')
  const [page, setPage] = useState(1)
  const visibleColumns = table.columns
    .map((column, columnIndex) => ({ column, columnIndex }))
    .filter(({ column }) => !excluded.includes(column.name))

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAppliedQuery(query)
      setPage(1)
    }, 200)
    return () => window.clearTimeout(timer)
  }, [query])

  const filteredIndexes = useMemo(() => {
    const keyword = appliedQuery.trim().toLowerCase()
    const indexes = raw.rows
      .map((row, index) => ({ row, index }))
      .filter(({ row }) => {
        if (keyword === '') return true
        const visibleIndexes = new Set(
          table.columns
            .map((column, columnIndex) => ({ column, columnIndex }))
            .filter(({ column }) => !excluded.includes(column.name))
            .map(({ columnIndex }) => columnIndex),
        )
        return row.some((cell, columnIndex) => visibleIndexes.has(columnIndex) && cell.toLowerCase().includes(keyword))
      })
      .map(({ index }) => index)

    if (!sortColumn || excluded.includes(sortColumn)) return indexes

    const columnIndex = table.columns.findIndex((column) => column.name === sortColumn)
    if (columnIndex < 0) return indexes

    return [...indexes].sort((left, right) => {
      const leftValue = table.rows[left]?.[sortColumn] ?? null
      const rightValue = table.rows[right]?.[sortColumn] ?? null
      const leftEmpty = leftValue === null
      const rightEmpty = rightValue === null
      if (leftEmpty && rightEmpty) return left - right
      if (leftEmpty) return 1
      if (rightEmpty) return -1

      const compared = compareCells(leftValue, rightValue)
      if (compared === 0) return left - right
      return sortDirection === 'asc' ? compared : -compared
    })
  }, [appliedQuery, excluded, raw.rows, sortColumn, sortDirection, table.columns, table.rows])

  const pageCount = Math.max(1, Math.ceil(filteredIndexes.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const pageIndexes = filteredIndexes.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const visibleCount = filteredIndexes.length
  const rangeStart = visibleCount === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1
  const rangeEnd = Math.min(currentPage * PAGE_SIZE, visibleCount)

  function toggleSort(columnName: string) {
    if (sortColumn !== columnName) {
      setSortColumn(columnName)
      setSortDirection('asc')
    } else if (sortDirection === 'asc') {
      setSortDirection('desc')
    } else {
      setSortColumn(null)
      setSortDirection('asc')
    }
    setPage(1)
  }

  return (
    <section className="flex w-full min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-slate-800">
          {table.rows.length.toLocaleString('ko-KR')}행 · {table.columns.length.toLocaleString('ko-KR')}열
        </p>
        <label className="flex min-w-0 items-center gap-2 text-sm text-slate-700">
          검색
          <input
            className="min-w-0 w-full rounded-md border border-slate-300 px-3 py-2 sm:w-64"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      </div>

      <fieldset className="flex flex-wrap gap-x-5 gap-y-2 rounded-lg border border-slate-200 px-4 py-3">
        <legend className="px-1 text-sm font-semibold text-slate-800">표시할 열</legend>
        {table.columns.map((column) => (
          <label key={column.name} className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              className="size-4 accent-blue-600"
              checked={!excluded.includes(column.name)}
              disabled={metricColumn === column.name}
              onChange={() => onToggleColumn(column.name)}
            />
            {column.name}
          </label>
        ))}
      </fieldset>

      <div className="max-w-full overflow-x-auto rounded-lg border border-slate-200">
        <table className="min-w-full border-collapse text-sm">
          <thead className="bg-slate-50">
            <tr>
              {visibleColumns.map(({ column }) => (
                <th key={column.name} className="min-w-40 border-b border-slate-200 px-3 py-3 text-left align-top">
                  <div className="flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-slate-900">{column.name}</span>
                      <button
                        type="button"
                        className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-white"
                        onClick={() => toggleSort(column.name)}
                      >
                        {sortColumn === column.name ? (sortDirection === 'asc' ? '오름차순' : '내림차순') : '정렬'}
                      </button>
                    </div>
                    <label className="flex flex-col gap-1 text-xs font-normal text-slate-600">
                      종류
                      <select
                        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-800"
                        value={column.type}
                        onChange={(event) => onTypeChange(column.name, event.target.value as ColumnType)}
                      >
                        {TYPE_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="flex flex-col gap-1 text-xs font-normal text-slate-500">
                      {column.missing > 0 ? <span>빈 값 {column.missing.toLocaleString('ko-KR')}</span> : null}
                      {column.invalid > 0 ? <span>형식 오류 {column.invalid.toLocaleString('ko-KR')}</span> : null}
                    </div>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageIndexes.map((rowIndex) => (
              <tr key={rowIndex} className="odd:bg-white even:bg-slate-50">
                {visibleColumns.map(({ column, columnIndex }) => {
                  const original = raw.rows[rowIndex]?.[columnIndex] ?? ''
                  const alignRight = column.type === 'number'
                  return (
                    <td
                      key={column.name}
                      className={`border-b border-slate-100 px-3 py-2 text-slate-800 ${alignRight ? 'text-right' : 'text-left'}`}
                    >
                      {original}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3" aria-live="polite">
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="rounded-md border border-slate-300 px-3 py-2 text-slate-700 disabled:opacity-50"
            onClick={() => setPage((value) => Math.max(1, value - 1))}
            disabled={currentPage <= 1}
          >
            이전
          </button>
          <p className="text-sm text-slate-600">
            {visibleCount === 0
              ? '0 / 0행'
              : `${rangeStart.toLocaleString('ko-KR')}~${rangeEnd.toLocaleString('ko-KR')} / ${visibleCount.toLocaleString('ko-KR')}행`}
          </p>
        </div>
        <p className="text-sm text-slate-600">
          {currentPage.toLocaleString('ko-KR')} / {pageCount.toLocaleString('ko-KR')} 페이지
        </p>
        <button
          type="button"
          className="rounded-md border border-slate-300 px-3 py-2 text-slate-700 disabled:opacity-50"
          onClick={() => setPage((value) => Math.min(pageCount, value + 1))}
          disabled={currentPage >= pageCount}
        >
          다음
        </button>
      </div>
    </section>
  )
}

function compareCells(left: Cell, right: Cell): number {
  if (typeof left === 'number' && typeof right === 'number') return left - right
  return String(left).localeCompare(String(right), 'ko')
}
