import { buildTable, decodeCsv, splitCsv } from './parse'
import type { ColumnType, Encoding, RawTable } from './types'

export type ParseWorkerRequest =
  | { id: number; op: 'parse'; bytes: Uint8Array; fileName: string; encoding?: Encoding }
  | {
      id: number
      op: 'rebuild'
      raw: RawTable
      fileName: string
      encoding: Encoding
      overrides: Record<string, ColumnType>
    }

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<ParseWorkerRequest>) => void) | null
  postMessage: (message: unknown) => void
}

workerScope.onmessage = (event) => {
  const message = event.data
  try {
    if (message.op === 'parse') {
      const decoded = decodeCsv(message.bytes, message.encoding)
      const raw = splitCsv(decoded.text)
      const table =
        raw.names.length === 0 || raw.rows.length === 0
          ? null
          : buildTable(raw, message.fileName, decoded.encoding)
      workerScope.postMessage({ id: message.id, encoding: decoded.encoding, raw, table })
      return
    }

    const table = buildTable(message.raw, message.fileName, message.encoding, message.overrides)
    workerScope.postMessage({ id: message.id, table })
  } catch (error) {
    workerScope.postMessage({
      id: message.id,
      error: error instanceof Error ? error.message : 'parse_failed',
    })
  }
}
