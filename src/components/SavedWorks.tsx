import { useState } from 'react'
import type { SavedWork } from '../core/storage'

interface SavedWorksProps {
  works: SavedWork[]
  loading: boolean
  onOpen: (work: SavedWork) => void
  onDelete: (id: string) => void
}

function formatSavedAt(value: number): string {
  return new Intl.DateTimeFormat('ko-KR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

export function SavedWorks({ works, loading, onOpen, onDelete }: SavedWorksProps) {
  const [confirmId, setConfirmId] = useState<string | null>(null)

  return (
    <section className="flex w-full flex-col gap-3" aria-labelledby="saved-works-title">
      <h2 id="saved-works-title" className="text-xl font-semibold text-slate-900">
        지난 작업
      </h2>
      <p className="text-sm text-slate-600">
        올린 CSV 파일과 분석 결과를 이 브라우저에 저장해요. 브라우저를 다시 시작해도 여기서 이어서 볼 수 있어요.
      </p>

      {loading ? (
        <p className="text-slate-700" role="status" aria-live="polite">
          지난 작업을 불러오고 있어요.
        </p>
      ) : works.length === 0 ? (
        <p className="text-slate-700">저장된 작업이 없어요.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {works.map((work) => (
            <li key={work.id} className="flex flex-col gap-3 rounded-lg border border-slate-200 p-4">
              <div className="min-w-0">
                <p className="break-all font-semibold text-slate-900">{work.fileName}</p>
                <p className="text-sm text-slate-600">
                  저장 {formatSavedAt(work.savedAt)} · {work.rowCount.toLocaleString('ko-KR')}행 ·{' '}
                  {work.gpt.analysis ? 'GPT 요약 있음' : 'GPT 요약 없음'}
                </p>
              </div>
              {confirmId === work.id ? (
                <div className="flex flex-wrap items-center gap-3">
                  <p>이 작업을 삭제할까요?</p>
                  <button
                    type="button"
                    className="rounded-md border border-red-600 px-3 py-2 text-red-600 hover:bg-red-50"
                    onClick={() => {
                      setConfirmId(null)
                      onDelete(work.id)
                    }}
                  >
                    삭제
                  </button>
                  <button
                    type="button"
                    className="rounded-md border border-blue-600 px-3 py-2 text-blue-600 hover:bg-blue-50"
                    onClick={() => setConfirmId(null)}
                  >
                    취소
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    className="rounded-md bg-blue-600 px-4 py-2 text-white hover:bg-blue-700"
                    onClick={() => onOpen(work)}
                    aria-label={`${work.fileName} 열기`}
                  >
                    열기
                  </button>
                  <button
                    type="button"
                    className="rounded-md border border-blue-600 px-3 py-2 text-blue-600 hover:bg-blue-50"
                    onClick={() => setConfirmId(work.id)}
                    aria-label={`${work.fileName} 삭제`}
                  >
                    삭제
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
