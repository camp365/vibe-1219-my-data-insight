import Papa from 'papaparse'
import type { Cell, Column, ColumnType, Encoding, ParsedTable, RawTable } from './types'

const MISSING_VALUES = new Set(['', 'na', 'n/a', 'null', '-'])
const SENSITIVE_NAME_PARTS = [
  '이름',
  '성명',
  '전화',
  '연락처',
  '휴대폰',
  '이메일',
  '메일',
  '주소',
  '주민',
  '생년월일',
  '계좌',
  '카드번호',
  'phone',
  'mobile',
  'email',
  'address',
]

export function decodeCsv(bytes: Uint8Array, force?: Encoding): { text: string; encoding: Encoding } {
  if (force) {
    return { text: new TextDecoder(force).decode(bytes), encoding: force }
  }

  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'utf-8' }
  } catch {
    return { text: new TextDecoder('euc-kr').decode(bytes), encoding: 'euc-kr' }
  }
}

export function splitCsv(text: string): RawTable {
  const parsed = Papa.parse<string[]>(text, {
    skipEmptyLines: 'greedy',
    dynamicTyping: false,
  })

  const records = parsed.data.filter((row) => Array.isArray(row))
  if (records.length === 0) {
    return { names: [], rows: [], skipped: [] }
  }

  const names = uniquifyNames(records[0] ?? [])
  const rows: string[][] = []
  const skipped: string[][] = []

  for (const row of records.slice(1)) {
    if (row.length !== names.length) {
      skipped.push(row)
    } else {
      rows.push(row)
    }
  }

  return { names, rows, skipped }
}

export function toNumber(text: string): number | null {
  let value = text.trim()
  if (value === '') return null

  let negative = false
  if (value.startsWith('(') && value.endsWith(')')) {
    negative = true
    value = value.slice(1, -1).trim()
  }

  value = value.replace(/[,\s₩$원%]/g, '')
  if (value === '' || value === '+' || value === '-') return null
  if (/^[+-]?0\d/.test(value)) return null

  const number = Number(value)
  if (!Number.isFinite(number)) return null
  return negative ? -Math.abs(number) : number
}

export function toDate(text: string): string | null {
  const value = text.trim()
  if (value === '') return null

  const compact = value.match(/^(\d{4})(\d{2})(\d{2})(.*)$/)
  if (compact) {
    const rest = compact[4] ?? ''
    if (rest !== '' && !/^[\sT]/.test(rest)) return null
    return formatDate(Number(compact[1]), Number(compact[2]), Number(compact[3]))
  }

  const separated = value.match(/^(\d{4})\s*([./-])\s*(\d{1,2})\s*\2\s*(\d{1,2})\.?(.*)$/)
  if (!separated) return null

  const rest = separated[5] ?? ''
  if (rest !== '' && !/^[\sT]/.test(rest)) return null
  return formatDate(Number(separated[1]), Number(separated[3]), Number(separated[4]))
}

export function buildTable(
  raw: RawTable,
  fileName: string,
  encoding: Encoding,
  overrides?: Record<string, ColumnType>,
): ParsedTable {
  const columns = raw.names.map((name, index) => {
    const rawValues = raw.rows.map((row) => row[index] ?? '')
    const type = overrides?.[name] ?? inferType(name, rawValues, raw.rows.length)
    return buildColumn(name, type, rawValues)
  })

  const rows = raw.rows.map((rawRow) => {
    const row: Record<string, Cell> = {}
    columns.forEach((column, index) => {
      row[column.name] = convertCell(rawRow[index] ?? '', column.type)
    })
    return row
  })

  return {
    fileName,
    encoding,
    columns,
    rows,
    skippedRows: raw.skipped.length,
  }
}

function uniquifyNames(headers: string[]): string[] {
  const filled = headers.map((header, index) => {
    const name = header.trim()
    return name === '' ? `열 ${index + 1}` : name
  })

  const seen = new Map<string, number>()
  return filled.map((name) => {
    const count = seen.get(name) ?? 0
    seen.set(name, count + 1)
    return count === 0 ? name : `${name} (${count + 1})`
  })
}

function isMissing(text: string): boolean {
  return MISSING_VALUES.has(text.trim().toLowerCase())
}

function inferType(name: string, values: string[], rowCount: number): ColumnType {
  const present = values.filter((value) => !isMissing(value))
  if (present.length === 0) return 'text'

  const dateRatio = present.filter((value) => toDate(value) !== null).length / present.length
  if (dateRatio >= 0.95) return 'date'

  const numberRatio = present.filter((value) => toNumber(value) !== null).length / present.length
  if (numberRatio >= 0.95 && !name.includes('번호') && !name.includes('코드')) return 'number'

  const unique = new Set(present).size
  if (unique <= 50 && unique <= rowCount / 2) return 'category'

  return 'text'
}

function buildColumn(name: string, type: ColumnType, values: string[]): Column {
  let missing = 0
  let invalid = 0
  const converted: Cell[] = []
  const examples: string[] = []

  for (const value of values) {
    if (isMissing(value)) {
      missing += 1
      converted.push(null)
      continue
    }

    const cell = convertCell(value, type)
    if (cell === null) {
      invalid += 1
    } else if (examples.length < 3) {
      examples.push(value)
    }
    converted.push(cell)
  }

  const unique = new Set(converted.filter((cell) => cell !== null).map((cell) => String(cell))).size

  return {
    name,
    type,
    missing,
    invalid,
    unique,
    sensitive: isSensitive(name, values),
    examples,
  }
}

function convertCell(text: string, type: ColumnType): Cell {
  if (isMissing(text)) return null
  if (type === 'date') return toDate(text)
  if (type === 'number') return toNumber(text)
  return text
}

function isSensitive(name: string, values: string[]): boolean {
  const lowerName = name.toLowerCase()
  if (SENSITIVE_NAME_PARTS.some((part) => lowerName.includes(part))) return true

  const sample = values.slice(0, 50).filter((value) => !isMissing(value))
  if (sample.length === 0) return false

  const matched = sample.filter((value) => isSensitiveValue(value)).length
  return matched / sample.length >= 0.8
}

function isSensitiveValue(text: string): boolean {
  const value = text.trim()
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return true

  const digits = value.replace(/[\s-]/g, '')
  if (/^01[016789]\d{7,8}$/.test(digits)) return true
  if (/^\d{6}[1-4]\d{6}$/.test(digits)) return true
  return false
}

function formatDate(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}
