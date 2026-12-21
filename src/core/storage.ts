import { z } from 'zod'
import {
  analysisResultSchema,
  answerResultSchema,
  askRequestSchema,
  chartSpecSchema,
} from './types'
import type {
  AnalysisResult,
  AnswerResult,
  ChartSpec,
  ColumnType,
  DataProfile,
  Encoding,
  Metric,
} from './types'

const DB_NAME = 'mydatainsight'
const STORE_NAME = 'works'
const DB_VERSION = 1

const columnTypeSchema = z.enum(['number', 'date', 'category', 'text'])
const profileSchema = askRequestSchema.shape.profile

export interface SavedGpt {
  status: 'idle' | 'done' | 'error'
  analysis: AnalysisResult | null
  sentProfile: DataProfile | null
  error: string | null
  settingsKey: string | null
}

export interface SavedAnswer {
  status: 'idle' | 'done' | 'error'
  question: string | null
  result: AnswerResult | null
  profile: DataProfile | null
  error: string | null
  settingsKey: string | null
}

export interface SavedChartEdits {
  sourceKey: string
  edits: Record<string, ChartSpec>
}

export interface SavedWork {
  id: string
  fileName: string
  bytes: Uint8Array
  encoding: Encoding
  overrides: Record<string, ColumnType>
  metric: Metric | null
  excluded: string[]
  rowCount: number
  createdAt: number
  savedAt: number
  view: 'analysis' | 'questions'
  gpt: SavedGpt
  answer: SavedAnswer
  chartEdits: SavedChartEdits | null
}

const savedWorkSchema = z.object({
  id: z.string().min(1),
  fileName: z.string(),
  bytes: z.custom<Uint8Array>((value) => value instanceof Uint8Array),
  encoding: z.enum(['utf-8', 'euc-kr']),
  overrides: z.record(z.string(), columnTypeSchema),
  metric: z
    .object({
      column: z.string(),
      agg: z.enum(['sum', 'mean']),
    })
    .nullable(),
  excluded: z.array(z.string()),
  rowCount: z.number(),
  createdAt: z.number(),
  savedAt: z.number(),
  view: z.enum(['analysis', 'questions']),
  gpt: z.object({
    status: z.enum(['idle', 'done', 'error']),
    analysis: analysisResultSchema.nullable(),
    sentProfile: profileSchema.nullable(),
    error: z.string().nullable(),
    settingsKey: z.string().nullable(),
  }),
  answer: z.object({
    status: z.enum(['idle', 'done', 'error']),
    question: z.string().nullable(),
    result: answerResultSchema.nullable(),
    profile: profileSchema.nullable(),
    error: z.string().nullable(),
    settingsKey: z.string().nullable(),
  }),
  chartEdits: z
    .object({
      sourceKey: z.string(),
      edits: z.record(z.string(), chartSpecSchema),
    })
    .nullable(),
})

export function parseSavedWork(value: unknown): SavedWork | null {
  const parsed = savedWorkSchema.safeParse(value)
  if (!parsed.success) return null
  return parsed.data
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('storage_unavailable'))
      return
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'id' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('storage_unavailable'))
    request.onblocked = () => reject(new Error('storage_blocked'))
  })
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('storage_failed'))
  })
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('storage_failed'))
    transaction.onabort = () => reject(transaction.error ?? new Error('storage_failed'))
  })
}

let writeQueue: Promise<unknown> = Promise.resolve()

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(task, task)
  writeQueue = run.then(
    () => undefined,
    () => undefined,
  )
  return run
}

export function listSavedWorks(): Promise<SavedWork[]> {
  return enqueue(async () => {
    const database = await openDatabase()
    try {
      const transaction = database.transaction(STORE_NAME, 'readonly')
      const values = await requestResult(transaction.objectStore(STORE_NAME).getAll())
      return values
        .map((value) => parseSavedWork(value))
        .filter((value): value is SavedWork => value !== null)
        .sort((left, right) => right.savedAt - left.savedAt)
    } finally {
      database.close()
    }
  })
}

export function readSavedWork(id: string): Promise<SavedWork | null> {
  return enqueue(async () => {
    const database = await openDatabase()
    try {
      const transaction = database.transaction(STORE_NAME, 'readonly')
      const value = await requestResult(transaction.objectStore(STORE_NAME).get(id))
      return parseSavedWork(value)
    } finally {
      database.close()
    }
  })
}

export function writeSavedWork(
  work: SavedWork,
  options: { preserveAnswer?: boolean } = {},
): Promise<void> {
  return enqueue(async () => {
    const database = await openDatabase()
    try {
      const transaction = database.transaction(STORE_NAME, 'readwrite')
      const store = transaction.objectStore(STORE_NAME)
      let next = work
      if (options.preserveAnswer) {
        const previous = parseSavedWork(await requestResult(store.get(work.id)))
        if (previous) next = { ...work, answer: previous.answer }
      }
      store.put(next)
      await transactionDone(transaction)
    } finally {
      database.close()
    }
  })
}

export function deleteSavedWork(id: string): Promise<void> {
  return enqueue(async () => {
    const database = await openDatabase()
    try {
      const transaction = database.transaction(STORE_NAME, 'readwrite')
      transaction.objectStore(STORE_NAME).delete(id)
      await transactionDone(transaction)
    } finally {
      database.close()
    }
  })
}

export function clearSavedWorks(): Promise<void> {
  return enqueue(async () => {
    const database = await openDatabase()
    try {
      const transaction = database.transaction(STORE_NAME, 'readwrite')
      transaction.objectStore(STORE_NAME).clear()
      await transactionDone(transaction)
    } finally {
      database.close()
    }

    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(DB_NAME)
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error ?? new Error('storage_failed'))
      // 다른 연결이 닫히면 삭제가 이어서 끝나므로 blocked에서는 완료를 기다려요.
    })
  })
}

export interface StorageUsage {
  usage: number
}

export async function readStorageUsage(): Promise<StorageUsage | null> {
  if (typeof navigator === 'undefined' || !navigator.storage || typeof navigator.storage.estimate !== 'function') {
    return null
  }
  try {
    const estimate = await navigator.storage.estimate()
    if (typeof estimate.usage !== 'number') return null
    return { usage: estimate.usage }
  } catch {
    return null
  }
}

export function formatStorageSize(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = Math.max(0, bytes)
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  const digits = unit === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2
  return `${value.toLocaleString('ko-KR', { maximumFractionDigits: digits, minimumFractionDigits: 0 })} ${units[unit]}`
}

export function createWorkId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}
