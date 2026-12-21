import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import sampleCsv from './assets/sample.csv?raw'
import { ChartPanel } from './components/ChartPanel'
import { DataTable } from './components/DataTable'
import { QuestionPanel } from './components/QuestionPanel'
import { SavedWorks } from './components/SavedWorks'
import { SummaryPanel } from './components/SummaryPanel'
import { UploadArea } from './components/UploadArea'
import { buildProfile, pickMetric } from './core/profile'
import {
  clearSavedWorks,
  createWorkId,
  deleteSavedWork,
  formatStorageSize,
  listSavedWorks,
  readStorageUsage,
  writeSavedWork,
  type SavedChartEdits,
  type SavedWork,
  type StorageUsage,
} from './core/storage'
import { analysisResultSchema, answerResultSchema } from './core/types'
import { verifyAnalysis, verifyAnswer } from './core/verify'
import type { ParseWorkerRequest } from './core/parse.worker'
import type {
  AnalysisResult,
  AnswerResult,
  ColumnType,
  DataProfile,
  Encoding,
  Metric,
  ParsedTable,
  RawTable,
} from './core/types'

const MAX_FILE_BYTES = 10 * 1024 * 1024
const MAX_ROWS = 100_000

const MESSAGES = {
  excel: '엑셀 파일은 아직 열 수 없어요. 엑셀에서 CSV로 저장한 뒤 올려 주세요.',
  tooLarge: '10MB 또는 10만 행이 넘는 파일이에요. 기간을 나누거나 필요한 열만 남겨서 올려 주세요.',
  empty: '데이터가 없어요. 첫 줄에는 열 이름, 둘째 줄부터는 값이 있어야 해요.',
} as const

const GPT_ERRORS = {
  busy: '지금 요청이 많아요. 잠시 뒤 다시 시도해 주세요.',
  limit: '이번 달 GPT 사용 한도에 도달했어요. 표와 기본 차트는 계속 쓸 수 있어요.',
  failed: '요약을 만들지 못했어요. 표와 기본 차트는 그대로 쓸 수 있어요.',
} as const

function NavIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={16}
      height={16}
      aria-hidden="true"
      className="shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  )
}

function TableNavIcon() {
  return (
    <NavIcon>
      <rect x="2" y="2.5" width="12" height="11" rx="1" />
      <path d="M2 6.5h12M2 10h12M6.5 6.5v7" />
    </NavIcon>
  )
}

function SummaryNavIcon() {
  return (
    <NavIcon>
      <path d="M4 2.5h5.5L12 5v8.5H4z" />
      <path d="M9.5 2.5V5H12" />
      <path d="M6 8h4M6 10.5h4" />
    </NavIcon>
  )
}

function ChartNavIcon() {
  return (
    <NavIcon>
      <path d="M2.5 13.5h11" />
      <rect x="3.4" y="8" width="2.2" height="5.5" />
      <rect x="6.9" y="4.5" width="2.2" height="9" />
      <rect x="10.4" y="6.5" width="2.2" height="7" />
    </NavIcon>
  )
}

function QuestionNavIcon() {
  return (
    <NavIcon>
      <circle cx="8" cy="8" r="6" />
      <path d="M6.4 6.3c.25-1 1-1.5 1.85-1.5 1.05 0 1.8.7 1.8 1.65 0 1.25-1.55 1.55-1.55 2.7" />
      <circle cx="8" cy="11.55" r="0.55" fill="currentColor" stroke="none" />
    </NavIcon>
  )
}

function ClearStorageButton({
  confirming,
  clearing,
  cleared,
  onAsk,
  onConfirm,
  onCancel,
  centered = false,
}: {
  confirming: boolean
  clearing: boolean
  cleared: boolean
  onAsk: () => void
  onConfirm: () => void
  onCancel: () => void
  centered?: boolean
}) {
  return (
    <div className={`mt-2 flex flex-col gap-2 ${centered ? 'items-center' : 'items-start'}`}>
      {confirming ? (
        <div className="flex flex-wrap items-center justify-center gap-3">
          <p className="text-sm text-slate-700">불러온 데이터와 저장된 분석 데이터를 모두 삭제할까요?</p>
          <button
            type="button"
            className="rounded-md border border-red-600 px-3 py-2 text-red-600 hover:bg-red-50"
            onClick={onConfirm}
          >
            비우기
          </button>
          <button
            type="button"
            className="rounded-md border border-blue-600 px-3 py-2 text-blue-600 hover:bg-blue-50"
            onClick={onCancel}
          >
            취소
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="whitespace-pre rounded-md border border-blue-600 px-3 py-2 text-blue-600 hover:bg-blue-50 disabled:opacity-50"
          disabled={clearing}
          onClick={onAsk}
        >
          로컬  스토리지 비우기
        </button>
      )}
      {clearing ? (
        <p className="text-sm text-slate-700" role="status" aria-live="polite">
          로컬 스토리지를 비우고 있어요.
        </p>
      ) : null}
      {cleared && !clearing ? (
        <p className="text-sm text-slate-700" role="status" aria-live="polite">
          로컬 스토리지를 비웠어요.
        </p>
      ) : null}
    </div>
  )
}

interface OpenedFile {
  fileName: string
  bytes: Uint8Array
  encoding: Encoding
  raw: RawTable
  table: ParsedTable
  overrides: Record<string, ColumnType>
  metric: Metric | null
  excluded: string[]
}

interface GptState {
  status: 'idle' | 'loading' | 'done' | 'error'
  analysis: AnalysisResult | null
  sentProfile: DataProfile | null
  error: string | null
  settingsKey: string | null
}

interface AnswerState {
  status: 'idle' | 'loading' | 'done' | 'error'
  question: string | null
  result: AnswerResult | null
  profile: DataProfile | null
  error: string | null
  settingsKey: string | null
}

interface AppState {
  opened: OpenedFile | null
  loading: boolean
  error: string | null
  showSkipped: boolean
  gpt: GptState
  answer: AnswerState
  view: 'analysis' | 'questions'
}

type ParseWorkerResponse = {
  id: number
  encoding?: Encoding
  raw?: RawTable
  table?: ParsedTable | null
  error?: string
}

type Action =
  | { type: 'loadStart' }
  | { type: 'loadSuccess'; opened: OpenedFile }
  | { type: 'loadError'; error: string }
  | { type: 'setOverrides'; overrides: Record<string, ColumnType>; table: ParsedTable; metric: Metric | null }
  | { type: 'setMetric'; metric: Metric | null }
  | { type: 'setExcluded'; excluded: string[] }
  | { type: 'toggleSkipped' }
  | { type: 'gptStart' }
  | { type: 'gptCancel' }
  | { type: 'gptSuccess'; analysis: AnalysisResult; profile: DataProfile; settingsKey: string }
  | { type: 'gptError'; error: string }
  | { type: 'setView'; view: 'analysis' | 'questions' }
  | { type: 'answerStart'; question: string }
  | { type: 'answerSuccess'; result: AnswerResult; profile: DataProfile; settingsKey: string }
  | { type: 'answerError'; error: string }
  | {
      type: 'restore'
      opened: OpenedFile
      gpt: GptState
      answer: AnswerState
      view: 'analysis' | 'questions'
    }
  | { type: 'closeToList' }

const emptyGpt: GptState = {
  status: 'idle',
  analysis: null,
  sentProfile: null,
  error: null,
  settingsKey: null,
}

const emptyAnswer: AnswerState = {
  status: 'idle',
  question: null,
  result: null,
  profile: null,
  error: null,
  settingsKey: null,
}

const initialState: AppState = {
  opened: null,
  loading: false,
  error: null,
  showSkipped: false,
  gpt: emptyGpt,
  answer: emptyAnswer,
  view: 'analysis',
}

function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'loadStart':
      return { ...state, loading: true, error: null }
    case 'loadSuccess':
      return {
        opened: action.opened,
        loading: false,
        error: null,
        showSkipped: false,
        gpt: emptyGpt,
        answer: emptyAnswer,
        view: 'analysis',
      }
    case 'loadError':
      return { ...state, loading: false, error: action.error }
    case 'setOverrides':
      if (!state.opened) return state
      return {
        ...state,
        opened: {
          ...state.opened,
          overrides: action.overrides,
          table: action.table,
          metric: action.metric,
          excluded: keepMetricIncluded(action.table, action.metric, state.opened.excluded),
        },
      }
    case 'setMetric':
      if (!state.opened) return state
      return {
        ...state,
        opened: {
          ...state.opened,
          metric: action.metric,
          excluded: keepMetricIncluded(state.opened.table, action.metric, state.opened.excluded),
        },
      }
    case 'setExcluded':
      if (!state.opened) return state
      return { ...state, opened: { ...state.opened, excluded: action.excluded } }
    case 'toggleSkipped':
      return { ...state, showSkipped: !state.showSkipped }
    case 'gptStart':
      return {
        ...state,
        gpt: { ...state.gpt, status: 'loading', error: null },
      }
    case 'gptCancel':
      return {
        ...state,
        gpt: {
          ...state.gpt,
          status: state.gpt.analysis ? 'done' : 'idle',
        },
      }
    case 'gptSuccess':
      return {
        ...state,
        gpt: {
          status: 'done',
          analysis: action.analysis,
          sentProfile: action.profile,
          error: null,
          settingsKey: action.settingsKey,
        },
      }
    case 'gptError':
      return {
        ...state,
        gpt: {
          ...state.gpt,
          status: 'error',
          error: action.error,
        },
      }
    case 'setView':
      return { ...state, view: action.view }
    case 'answerStart':
      return {
        ...state,
        answer: { ...state.answer, status: 'loading', question: action.question, error: null },
      }
    case 'answerSuccess':
      return {
        ...state,
        answer: {
          ...state.answer,
          status: 'done',
          result: action.result,
          profile: action.profile,
          error: null,
          settingsKey: action.settingsKey,
        },
      }
    case 'answerError':
      return {
        ...state,
        answer: { ...state.answer, status: 'error', error: action.error },
      }
    case 'restore':
      return {
        opened: action.opened,
        loading: false,
        error: null,
        showSkipped: false,
        gpt: action.gpt,
        answer: action.answer,
        view: action.view,
      }
    case 'closeToList':
      return {
        ...initialState,
      }
    default:
      return state
  }
}

function waitForPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve())
    })
  })
}

function isExcelFile(fileName: string): boolean {
  return /\.(xlsx|xls)$/i.test(fileName)
}

function defaultExcluded(table: ParsedTable, metric: Metric | null): string[] {
  return table.columns
    .filter((column) => column.sensitive && column.name !== metric?.column)
    .map((column) => column.name)
}

function keepMetricIncluded(table: ParsedTable, metric: Metric | null, excluded: string[]): string[] {
  const names = new Set(table.columns.map((column) => column.name))
  return excluded.filter((name) => names.has(name) && name !== metric?.column)
}

function settingsKey(opened: OpenedFile): string {
  return JSON.stringify({
    overrides: opened.overrides,
    metric: opened.metric,
    excluded: opened.excluded,
  })
}

function gptErrorMessage(code: string | undefined): string {
  if (code === 'busy') return GPT_ERRORS.busy
  if (code === 'limit') return GPT_ERRORS.limit
  return GPT_ERRORS.failed
}

function answerErrorMessage(code: string | undefined): string {
  if (code === 'busy') return '지금 요청이 많아요. 잠시 뒤 다시 질문해 주세요.'
  if (code === 'limit') return '이번 달 GPT 사용 한도에 도달했어요. 표와 기본 차트는 계속 쓸 수 있어요.'
  return '답변을 만들지 못했어요. 잠시 뒤 다시 질문해 주세요.'
}

export default function App() {
  const [state, dispatch] = useReducer(reducer, initialState)
  const replaceInputRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const requestIdRef = useRef(0)
  const answerAbortRef = useRef<AbortController | null>(null)
  const answerRequestIdRef = useRef(0)
  const workerRef = useRef<Worker | null>(null)
  const workerWaitersRef = useRef(new Map<number, { resolve: (value: ParseWorkerResponse) => void; reject: (reason?: unknown) => void }>())
  const workerMessageIdRef = useRef(0)
  const loadJobIdRef = useRef(0)
  const rebuildJobIdRef = useRef(0)
  const gptRefreshTimerRef = useRef<number | null>(null)
  const [gptRefreshPending, setGptRefreshPending] = useState(false)
  const [savedWorks, setSavedWorks] = useState<SavedWork[]>([])
  const [savedWorksLoading, setSavedWorksLoading] = useState(true)
  const [storageError, setStorageError] = useState<string | null>(null)
  const [storageUsage, setStorageUsage] = useState<StorageUsage | null>(null)
  const [storageUsageChecked, setStorageUsageChecked] = useState(false)
  const [confirmClearStorage, setConfirmClearStorage] = useState(false)
  const [storageCleared, setStorageCleared] = useState(false)
  const [clearingStorage, setClearingStorage] = useState(false)
  const [chartEdits, setChartEdits] = useState<SavedChartEdits | null>(null)
  const [chartPanelKey, setChartPanelKey] = useState(0)
  const currentWorkRef = useRef<{ id: string; createdAt: number } | null>(null)
  const deletedWorkIdsRef = useRef(new Set<string>())
  const savedEditsRef = useRef<SavedChartEdits | null>(null)
  const usageRequestRef = useRef(0)

  const opened = state.opened
  const openedRef = useRef(opened)
  const overridesRef = useRef<Record<string, ColumnType>>({})
  const profile = useMemo(() => {
    if (!opened) return null
    return buildProfile(opened.table, opened.metric, opened.excluded)
  }, [opened])

  useEffect(() => {
    openedRef.current = opened
  }, [opened])

  const refreshSavedWorks = useCallback(async () => {
    try {
      const works = await listSavedWorks()
      setSavedWorks(works.filter((work) => !deletedWorkIdsRef.current.has(work.id)))
      setStorageError(null)
    } catch {
      setStorageError('이 브라우저에 작업을 저장하거나 불러올 수 없어요. 브라우저 저장소 설정을 확인해 주세요.')
    } finally {
      setSavedWorksLoading(false)
    }
    const usageRequest = usageRequestRef.current + 1
    usageRequestRef.current = usageRequest
    const usage = await readStorageUsage()
    if (usageRequest !== usageRequestRef.current) return
    setStorageUsage(usage)
    setStorageUsageChecked(true)
  }, [])

  useEffect(() => {
    void refreshSavedWorks()
  }, [refreshSavedWorks])

  const handleChartEdits = useCallback((next: SavedChartEdits) => {
    setChartEdits((current) => {
      if (
        current &&
        current.sourceKey === next.sourceKey &&
        JSON.stringify(current.edits) === JSON.stringify(next.edits)
      ) {
        return current
      }
      return next
    })
  }, [])

  useEffect(() => {
    const work = currentWorkRef.current
    if (!opened || !work || deletedWorkIdsRef.current.has(work.id)) return

    const gptStatus = state.gpt.status === 'loading' ? (state.gpt.analysis ? 'done' : 'idle') : state.gpt.status
    const record: SavedWork = {
      id: work.id,
      fileName: opened.fileName,
      bytes: opened.bytes.slice(),
      encoding: opened.encoding,
      overrides: opened.overrides,
      metric: opened.metric,
      excluded: opened.excluded,
      rowCount: opened.table.rows.length,
      createdAt: work.createdAt,
      savedAt: Date.now(),
      view: state.view,
      gpt: {
        status: gptStatus,
        analysis: state.gpt.analysis,
        sentProfile: state.gpt.sentProfile,
        error: state.gpt.status === 'loading' ? null : state.gpt.error,
        settingsKey: state.gpt.settingsKey,
      },
      answer: {
        status: state.answer.status === 'loading' ? (state.answer.result ? 'done' : 'idle') : state.answer.status,
        question: state.answer.question,
        result: state.answer.result,
        profile: state.answer.profile,
        error: state.answer.status === 'loading' ? null : state.answer.error,
        settingsKey: state.answer.settingsKey,
      },
      chartEdits,
    }

    void writeSavedWork(record, { preserveAnswer: state.answer.status === 'loading' })
      .then(() => refreshSavedWorks())
      .catch(() => {
        setStorageError('작업을 이 브라우저에 저장하지 못했어요. 저장 공간이 부족하거나 저장이 막혀 있을 수 있어요.')
      })
  }, [opened, state.gpt, state.answer, state.view, chartEdits, refreshSavedWorks])

  useEffect(() => {
    return () => {
      workerRef.current?.terminate()
      answerAbortRef.current?.abort()
      if (gptRefreshTimerRef.current !== null) window.clearTimeout(gptRefreshTimerRef.current)
    }
  }, [])

  function abortGpt() {
    abortRef.current?.abort()
    abortRef.current = null
    requestIdRef.current += 1
  }

  function clearGptRefresh() {
    if (gptRefreshTimerRef.current !== null) {
      window.clearTimeout(gptRefreshTimerRef.current)
      gptRefreshTimerRef.current = null
    }
    setGptRefreshPending(false)
  }

  function scheduleGptRefresh(sourceOpened: OpenedFile) {
    clearGptRefresh()
    setGptRefreshPending(true)
    gptRefreshTimerRef.current = window.setTimeout(() => {
      gptRefreshTimerRef.current = null
      setGptRefreshPending(false)
      void startGpt(sourceOpened, buildProfile(sourceOpened.table, sourceOpened.metric, sourceOpened.excluded))
    }, 400)
  }

  function ensureWorker(): Worker {
    if (workerRef.current) return workerRef.current
    const worker = new Worker(new URL('./core/parse.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (event: MessageEvent<ParseWorkerResponse>) => {
      const waiter = workerWaitersRef.current.get(event.data.id)
      if (!waiter) return
      workerWaitersRef.current.delete(event.data.id)
      waiter.resolve(event.data)
    }
    worker.onerror = () => {
      for (const waiter of workerWaitersRef.current.values()) waiter.reject(new Error('parse_failed'))
      workerWaitersRef.current.clear()
    }
    workerRef.current = worker
    return worker
  }

  function resetWorker() {
    workerRef.current?.terminate()
    workerRef.current = null
    for (const waiter of workerWaitersRef.current.values()) waiter.reject(new Error('aborted'))
    workerWaitersRef.current.clear()
  }

  function runWorker(message: ParseWorkerRequest): Promise<ParseWorkerResponse> {
    const worker = ensureWorker()
    return new Promise((resolve, reject) => {
      workerWaitersRef.current.set(message.id, { resolve, reject })
      worker.postMessage(message)
    })
  }

  function nextWorkerId(): number {
    workerMessageIdRef.current += 1
    return workerMessageIdRef.current
  }

  function abortAnswer() {
    answerAbortRef.current?.abort()
    answerAbortRef.current = null
    answerRequestIdRef.current += 1
  }

  function beginLoad(): number {
    setStorageCleared(false)
    setConfirmClearStorage(false)
    clearGptRefresh()
    abortGpt()
    abortAnswer()
    resetWorker()
    const loadJobId = loadJobIdRef.current + 1
    loadJobIdRef.current = loadJobId
    rebuildJobIdRef.current += 1
    dispatch({ type: 'loadStart' })
    return loadJobId
  }

  async function parseBytes(
    bytes: Uint8Array,
    fileName: string,
    loadJobId: number,
    encoding?: Encoding,
    keepWork = false,
  ) {
    try {
      const result = await runWorker({
        id: nextWorkerId(),
        op: 'parse',
        bytes,
        fileName,
        encoding,
      })
      if (loadJobId !== loadJobIdRef.current) return
      if (result.error || !result.raw || !result.encoding) {
        dispatch({ type: 'loadError', error: MESSAGES.empty })
        return
      }
      if (result.raw.names.length === 0 || result.raw.rows.length === 0 || !result.table) {
        dispatch({ type: 'loadError', error: MESSAGES.empty })
        return
      }
      if (result.raw.rows.length + result.raw.skipped.length > MAX_ROWS) {
        dispatch({ type: 'loadError', error: MESSAGES.tooLarge })
        return
      }

      const metric = pickMetric(result.table)
      overridesRef.current = {}
      const nextOpened = {
        fileName,
        bytes,
        encoding: result.encoding,
        raw: result.raw,
        table: result.table,
        overrides: {},
        metric,
        excluded: defaultExcluded(result.table, metric),
      }
      openedRef.current = nextOpened
      if (!keepWork || !currentWorkRef.current) {
        const now = Date.now()
        currentWorkRef.current = { id: createWorkId(), createdAt: now }
      }
      savedEditsRef.current = null
      setChartEdits(null)
      setChartPanelKey((value) => value + 1)
      dispatch({ type: 'loadSuccess', opened: nextOpened })
      void startGpt(nextOpened, buildProfile(nextOpened.table, nextOpened.metric, nextOpened.excluded))
    } catch {
      if (loadJobId !== loadJobIdRef.current) return
      dispatch({ type: 'loadError', error: MESSAGES.empty })
    }
  }

  async function readBytes(bytes: Uint8Array, fileName: string, encoding?: Encoding, keepWork = false) {
    const loadJobId = beginLoad()
    await waitForPaint()
    if (loadJobId !== loadJobIdRef.current) return
    await parseBytes(bytes, fileName, loadJobId, encoding, keepWork)
  }

  async function openFile(file: File) {
    if (isExcelFile(file.name)) {
      dispatch({ type: 'loadError', error: MESSAGES.excel })
      return
    }
    if (file.size > MAX_FILE_BYTES) {
      dispatch({ type: 'loadError', error: MESSAGES.tooLarge })
      return
    }

    const loadJobId = beginLoad()
    await waitForPaint()
    if (loadJobId !== loadJobIdRef.current) return
    const buffer = await file.arrayBuffer()
    if (loadJobId !== loadJobIdRef.current) return
    await parseBytes(new Uint8Array(buffer), file.name, loadJobId)
  }

  async function openSavedWork(work: SavedWork) {
    const loadJobId = beginLoad()
    await waitForPaint()
    if (loadJobId !== loadJobIdRef.current) return

    try {
      const result = await runWorker({
        id: nextWorkerId(),
        op: 'parse',
        bytes: work.bytes,
        fileName: work.fileName,
        encoding: work.encoding,
      })
      if (loadJobId !== loadJobIdRef.current) return
      if (result.error || !result.raw || !result.encoding || !result.table) {
        dispatch({ type: 'loadError', error: '저장한 파일을 열지 못했어요.' })
        return
      }

      const rebuilt = await runWorker({
        id: nextWorkerId(),
        op: 'rebuild',
        raw: result.raw,
        fileName: work.fileName,
        encoding: result.encoding,
        overrides: work.overrides,
      })
      if (loadJobId !== loadJobIdRef.current) return
      if (!rebuilt.table) {
        dispatch({ type: 'loadError', error: '저장한 파일을 열지 못했어요.' })
        return
      }

      const table = rebuilt.table
      const savedMetric = work.metric
      const metric =
        savedMetric &&
        table.columns.some((column) => column.name === savedMetric.column && column.type === 'number')
          ? savedMetric
          : pickMetric(table)
      const columnNames = new Set(table.columns.map((column) => column.name))
      const excluded = keepMetricIncluded(
        table,
        metric,
        work.excluded.filter((name) => columnNames.has(name)),
      )
      const nextOpened: OpenedFile = {
        fileName: work.fileName,
        bytes: work.bytes,
        encoding: result.encoding,
        raw: result.raw,
        table,
        overrides: work.overrides,
        metric,
        excluded,
      }

      overridesRef.current = work.overrides
      openedRef.current = nextOpened
      currentWorkRef.current = { id: work.id, createdAt: work.createdAt }
      savedEditsRef.current = work.chartEdits
      setChartEdits(work.chartEdits)
      setChartPanelKey((value) => value + 1)
      dispatch({
        type: 'restore',
        opened: nextOpened,
        gpt: { ...work.gpt },
        answer: { ...work.answer },
        view: work.view,
      })
    } catch {
      if (loadJobId !== loadJobIdRef.current) return
      dispatch({ type: 'loadError', error: '저장한 파일을 열지 못했어요.' })
    }
  }

  function showSavedWorks() {
    clearGptRefresh()
    abortGpt()
    abortAnswer()
    loadJobIdRef.current += 1
    rebuildJobIdRef.current += 1
    currentWorkRef.current = null
    dispatch({ type: 'closeToList' })
    void refreshSavedWorks()
  }

  async function removeSavedWork(id: string) {
    deletedWorkIdsRef.current.add(id)
    setSavedWorks((works) => works.filter((work) => work.id !== id))
    try {
      await deleteSavedWork(id)
      await refreshSavedWorks()
    } catch {
      deletedWorkIdsRef.current.delete(id)
      setStorageError('저장한 작업을 삭제하지 못했어요. 잠시 뒤 다시 시도해 주세요.')
      await refreshSavedWorks()
    }
  }

  async function clearStorage() {
    clearGptRefresh()
    abortGpt()
    abortAnswer()
    loadJobIdRef.current += 1
    rebuildJobIdRef.current += 1
    resetWorker()
    currentWorkRef.current = null
    openedRef.current = null
    overridesRef.current = {}
    setChartEdits(null)
    savedEditsRef.current = null
    setConfirmClearStorage(false)
    setStorageCleared(false)
    setClearingStorage(true)
    dispatch({ type: 'closeToList' })

    try {
      await clearSavedWorks()
      setSavedWorks([])
      setStorageCleared(true)
      await refreshSavedWorks()
      await new Promise((resolve) => window.setTimeout(resolve, 500))
      await refreshSavedWorks()
    } catch {
      setStorageError('로컬 스토리지를 비우지 못했어요. 잠시 뒤 다시 시도해 주세요.')
      await refreshSavedWorks()
    } finally {
      setClearingStorage(false)
    }
  }

  async function openSample() {
    const bytes = new TextEncoder().encode(sampleCsv)
    await readBytes(bytes, 'sample.csv')
  }

  async function changeType(columnName: string, type: ColumnType) {
    const currentFile = openedRef.current
    if (!currentFile) return
    const overrides = { ...overridesRef.current, [columnName]: type }
    overridesRef.current = overrides
    const rebuildJobId = rebuildJobIdRef.current + 1
    rebuildJobIdRef.current = rebuildJobId
    const loadJobId = loadJobIdRef.current

    try {
      const result = await runWorker({
        id: nextWorkerId(),
        op: 'rebuild',
        raw: currentFile.raw,
        fileName: currentFile.fileName,
        encoding: currentFile.encoding,
        overrides,
      })
      if (rebuildJobId !== rebuildJobIdRef.current || loadJobId !== loadJobIdRef.current) return
      if (!result.table) return
      const current = currentFile.metric
      const metric =
        current && result.table.columns.some((column) => column.name === current.column && column.type === 'number')
          ? current
          : pickMetric(result.table)
      const nextOpened = {
        ...currentFile,
        overrides: overridesRef.current,
        table: result.table,
        metric,
        excluded: keepMetricIncluded(result.table, metric, currentFile.excluded),
      }
      openedRef.current = nextOpened
      dispatch({ type: 'setOverrides', overrides: overridesRef.current, table: result.table, metric })
      scheduleGptRefresh(nextOpened)
    } catch {
      // 다른 파일을 여는 중이면 이전 열 종류 변경 결과는 버려요.
    }
  }

  function changeMetric(metric: Metric) {
    const currentFile = openedRef.current
    if (!currentFile) return
    const nextOpened = {
      ...currentFile,
      metric,
      excluded: keepMetricIncluded(currentFile.table, metric, currentFile.excluded),
    }
    openedRef.current = nextOpened
    dispatch({ type: 'setMetric', metric })
    scheduleGptRefresh(nextOpened)
  }

  async function toggleEncoding() {
    if (!state.opened) return
    const nextEncoding: Encoding = state.opened.encoding === 'utf-8' ? 'euc-kr' : 'utf-8'
    await readBytes(state.opened.bytes, state.opened.fileName, nextEncoding, true)
  }

  function handleReplaceChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) void openFile(file)
  }

  function toggleColumn(columnName: string) {
    if (!opened) return
    if (opened.metric?.column === columnName) return
    const excluded = opened.excluded.includes(columnName)
      ? opened.excluded.filter((name) => name !== columnName)
      : [...opened.excluded, columnName]
    dispatch({ type: 'setExcluded', excluded })
  }

  async function startGpt(sourceOpened = openedRef.current, sourceProfile?: DataProfile) {
    if (!sourceOpened) return
    const sentProfile = sourceProfile ?? buildProfile(sourceOpened.table, sourceOpened.metric, sourceOpened.excluded)

    clearGptRefresh()
    abortGpt()
    const controller = new AbortController()
    abortRef.current = controller
    const requestId = requestIdRef.current + 1
    requestIdRef.current = requestId
    const sentKey = settingsKey(sourceOpened)
    dispatch({ type: 'gptStart' })

    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
        },
        body: JSON.stringify(sentProfile),
        signal: controller.signal,
      })
      if (requestId !== requestIdRef.current) return

      const payload = (await response.json()) as { result?: unknown; error?: string }
      if (requestId !== requestIdRef.current) return

      if (!response.ok || !payload.result) {
        dispatch({ type: 'gptError', error: gptErrorMessage(payload.error) })
        return
      }

      const parsed = analysisResultSchema.safeParse(payload.result)
      if (!parsed.success) {
        dispatch({ type: 'gptError', error: GPT_ERRORS.failed })
        return
      }

      dispatch({
        type: 'gptSuccess',
        analysis: verifyAnalysis(parsed.data, sentProfile, sourceOpened.table),
        profile: sentProfile,
        settingsKey: sentKey,
      })
    } catch {
      if (controller.signal.aborted || requestId !== requestIdRef.current) return
      dispatch({ type: 'gptError', error: GPT_ERRORS.failed })
    }
  }

  async function askQuestion(question: string) {
    const sourceOpened = openedRef.current
    if (!sourceOpened) return
    const trimmed = question.trim()
    if (trimmed === '') return

    const sentProfile = buildProfile(sourceOpened.table, sourceOpened.metric, sourceOpened.excluded)
    abortAnswer()
    const controller = new AbortController()
    answerAbortRef.current = controller
    const requestId = answerRequestIdRef.current + 1
    answerRequestIdRef.current = requestId
    const sentKey = settingsKey(sourceOpened)
    dispatch({ type: 'answerStart', question: trimmed })

    try {
      const response = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question: trimmed, profile: sentProfile }),
        signal: controller.signal,
      })
      if (requestId !== answerRequestIdRef.current) return

      const payload = (await response.json()) as { result?: unknown; error?: string }
      if (requestId !== answerRequestIdRef.current) return

      if (!response.ok || !payload.result) {
        dispatch({ type: 'answerError', error: answerErrorMessage(payload.error) })
        return
      }

      const parsed = answerResultSchema.safeParse(payload.result)
      if (!parsed.success) {
        dispatch({ type: 'answerError', error: '답변을 만들지 못했어요. 잠시 뒤 다시 질문해 주세요.' })
        return
      }

      dispatch({
        type: 'answerSuccess',
        result: verifyAnswer(parsed.data, sentProfile),
        profile: sentProfile,
        settingsKey: sentKey,
      })
    } catch {
      if (controller.signal.aborted || requestId !== answerRequestIdRef.current) return
      dispatch({ type: 'answerError', error: '답변을 만들지 못했어요. 잠시 뒤 다시 질문해 주세요.' })
    }
  }

  function cancelGpt() {
    abortGpt()
    dispatch({ type: 'gptCancel' })
  }

  const settingsChanged = Boolean(
    opened && state.gpt.analysis && state.gpt.settingsKey && state.gpt.settingsKey !== settingsKey(opened),
  )

  return (
    <div className="min-h-svh max-w-full overflow-x-hidden bg-white text-slate-900">
      {state.loading ? (
        <p className="border-b border-blue-100 bg-blue-50 px-4 py-3 text-center text-blue-700" role="status" aria-live="polite">
          파일을 읽고 있어요
        </p>
      ) : null}

      {opened && profile ? (
        <div className="mx-auto flex w-full min-w-0 max-w-6xl flex-col gap-6 px-4 py-6">
          <header className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold text-blue-700">MyDataInsight</h1>
              <p className="break-all text-slate-600">현재 분석 중인 데이터: {opened.fileName}</p>
              <p className="text-sm text-slate-600">
                로컬 스토리지 사용량:{' '}
                {storageUsage
                  ? formatStorageSize(storageUsage.usage)
                  : storageUsageChecked
                    ? '확인할 수 없어요'
                    : '확인하고 있어요'}
              </p>
              <ClearStorageButton
                confirming={confirmClearStorage}
                clearing={clearingStorage}
                cleared={storageCleared}
                onAsk={() => {
                  setStorageCleared(false)
                  setConfirmClearStorage(true)
                }}
                onConfirm={() => void clearStorage()}
                onCancel={() => setConfirmClearStorage(false)}
              />
            </div>
            <div className="flex flex-col items-start gap-3 sm:items-end">
              <nav className="flex flex-wrap gap-2" aria-label="영역 바로 가기">
                <a
                  className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-blue-600"
                  href="#table"
                  onClick={() => dispatch({ type: 'setView', view: 'analysis' })}
                >
                  <TableNavIcon />
                  <span className="underline">테이블</span>
                </a>
                <a
                  className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-blue-600"
                  href="#summary"
                  onClick={() => dispatch({ type: 'setView', view: 'analysis' })}
                >
                  <SummaryNavIcon />
                  <span className="underline">요약</span>
                </a>
                <a
                  className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-blue-600"
                  href="#charts"
                  onClick={() => dispatch({ type: 'setView', view: 'analysis' })}
                >
                  <ChartNavIcon />
                  <span className="underline">차트</span>
                </a>
                <button
                  type="button"
                  className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-blue-600 ${state.view === 'questions' ? 'font-semibold' : ''}`}
                  aria-current={state.view === 'questions' ? 'page' : undefined}
                  onClick={() => dispatch({ type: 'setView', view: 'questions' })}
                >
                  <QuestionNavIcon />
                  <span className="underline">데이터 질문하기</span>
                </button>
              </nav>
              <input
                ref={replaceInputRef}
                className="sr-only"
                type="file"
                accept=".csv,text/csv,.xlsx,.xls"
                tabIndex={-1}
                aria-hidden="true"
                onChange={handleReplaceChange}
              />
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  className="rounded-md border border-blue-600 px-4 py-2 text-blue-600 hover:bg-blue-50"
                  onClick={showSavedWorks}
                >
                  지난 작업
                </button>
                <button
                  type="button"
                  className="rounded-md border border-blue-600 px-4 py-2 text-blue-600 hover:bg-blue-50"
                  onClick={() => replaceInputRef.current?.click()}
                >
                  다른 파일 열기
                </button>
              </div>
            </div>
          </header>

          {state.error ? (
            <p className="rounded-md border border-blue-200 bg-blue-50 px-4 py-3 text-blue-800" role="alert" aria-live="assertive">
              {state.error}
            </p>
          ) : null}

          {storageError ? (
            <p className="rounded-md border border-blue-200 bg-blue-50 px-4 py-3 text-blue-800" role="alert" aria-live="assertive">
              {storageError}
            </p>
          ) : null}

          <div className="flex flex-col gap-2 text-slate-700" aria-live="polite">
            <p>
              {opened.table.rows.length.toLocaleString('ko-KR')}행을 읽었어요. 글자가 깨져 보이면{' '}
              <button
                type="button"
                className="rounded-md border border-blue-600 px-2 py-1 text-blue-600 hover:bg-blue-50"
                onClick={() => void toggleEncoding()}
              >
                인코딩 바꾸기
              </button>
              를 눌러 주세요.
            </p>
            {opened.raw.skipped.length > 0 ? (
              <p>
                칸 수가 맞지 않는 {opened.raw.skipped.length.toLocaleString('ko-KR')}개 행을 빼고 읽었어요.{' '}
                <button
                  type="button"
                  className="rounded-md border border-blue-600 px-2 py-1 text-blue-600 hover:bg-blue-50"
                  onClick={() => dispatch({ type: 'toggleSkipped' })}
                >
                  제외한 행 보기
                </button>
              </p>
            ) : null}
            {state.showSkipped ? (
              <ul className="max-w-full overflow-x-auto rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
                {opened.raw.skipped.map((row, index) => (
                  <li key={`${row.join('|')}-${index}`}>{row.join(', ')}</li>
                ))}
              </ul>
            ) : null}
          </div>

          <div className={state.view === 'questions' ? '' : 'hidden'}>
            <QuestionPanel
              questions={state.gpt.analysis?.questions ?? []}
              gptStatus={state.gpt.status}
              gptError={state.gpt.error}
              answerStatus={state.answer.status}
              answerError={state.answer.error}
              askedQuestion={state.answer.question}
              answer={state.answer.result}
              answerProfile={state.answer.profile}
              answerStale={Boolean(
                opened && state.answer.settingsKey && state.answer.settingsKey !== settingsKey(opened),
              )}
              onAsk={(question) => void askQuestion(question)}
            />
          </div>
          <div className={state.view === 'questions' ? 'hidden' : 'flex flex-col gap-6'}>
            <div id="table" className="min-w-0">
              <DataTable
                key={`${opened.fileName}-${opened.encoding}-${opened.table.rows.length}`}
                raw={opened.raw}
                table={opened.table}
                onTypeChange={(columnName, type) => void changeType(columnName, type)}
                excluded={opened.excluded}
                metricColumn={opened.metric?.column ?? null}
                onToggleColumn={toggleColumn}
              />
            </div>
            <SummaryPanel
              fileName={opened.fileName}
              table={opened.table}
              metric={opened.metric}
              onMetricChange={changeMetric}
              profile={profile}
              excluded={opened.excluded}
              gptStatus={state.gpt.status}
              analysis={state.gpt.analysis}
              sentProfile={state.gpt.sentProfile}
              gptError={state.gpt.error}
              settingsChanged={settingsChanged}
              hideRetry={gptRefreshPending || state.gpt.status === 'loading'}
              onStart={() => void startGpt()}
              onCancel={cancelGpt}
              onRetry={() => void startGpt()}
            />
            <ChartPanel
              key={chartPanelKey}
              table={opened.table}
              metric={opened.metric}
              recommended={state.gpt.analysis?.charts ?? []}
              gptStatus={state.gpt.status}
              gptError={state.gpt.error}
              savedEdits={savedEditsRef.current}
              onEditsChange={handleChartEdits}
            />
          </div>
        </div>
      ) : (
        <main className="mx-auto flex min-h-svh w-full max-w-2xl flex-col items-center justify-center gap-8 px-4 py-12">
          <div className="text-center">
            <h1 className="text-3xl font-semibold text-blue-700">MyDataInsight</h1>
            <p className="mt-2 break-all text-slate-600">현재 분석 중인 데이터: 없음</p>
            <p className="text-sm text-slate-600">
              로컬 스토리지 사용량:{' '}
              {storageUsage
                ? formatStorageSize(storageUsage.usage)
                : storageUsageChecked
                  ? '확인할 수 없어요'
                  : '확인하고 있어요'}
            </p>
            <ClearStorageButton
              centered
              confirming={confirmClearStorage}
              clearing={clearingStorage}
              cleared={storageCleared}
              onAsk={() => {
                setStorageCleared(false)
                setConfirmClearStorage(true)
              }}
              onConfirm={() => void clearStorage()}
              onCancel={() => setConfirmClearStorage(false)}
            />
            <p className="mt-3 text-slate-700">CSV 파일을 올리면 표와 요약, 차트를 만들어 드려요</p>
          </div>

          {state.error ? (
            <p
              className="w-full rounded-md border border-blue-200 bg-blue-50 px-4 py-3 text-center text-blue-800"
              role="alert"
              aria-live="assertive"
            >
              {state.error}
            </p>
          ) : null}

          <UploadArea onFile={(file) => void openFile(file)} onSample={() => void openSample()} />

          <p className="text-center text-sm text-slate-500">
            파일은 이 브라우저 안에서 읽어요. GPT에는 열 이름, 예시 값, 앱이 계산한 통계만 보내요.
          </p>

          {storageError ? (
            <p
              className="w-full rounded-md border border-blue-200 bg-blue-50 px-4 py-3 text-center text-blue-800"
              role="alert"
              aria-live="assertive"
            >
              {storageError}
            </p>
          ) : null}

          <SavedWorks
            works={savedWorks}
            loading={savedWorksLoading}
            onOpen={(work) => void openSavedWork(work)}
            onDelete={(id) => void removeSavedWork(id)}
          />
        </main>
      )}
    </div>
  )
}
