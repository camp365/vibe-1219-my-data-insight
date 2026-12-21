import { useRef, useState, type DragEvent, type ChangeEvent } from 'react'

interface UploadAreaProps {
  onFile: (file: File) => void
  onSample: () => void
}

export function UploadArea({ onFile, onSample }: UploadAreaProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  function handleFiles(files: FileList | null) {
    const file = files?.[0]
    if (file) onFile(file)
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    handleFiles(event.dataTransfer.files)
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    handleFiles(event.target.files)
    event.target.value = ''
  }

  return (
    <div className="flex w-full flex-col items-center gap-6">
      <div
        className={`flex w-full flex-col items-center gap-4 rounded-lg border-2 border-dashed px-6 py-12 ${
          dragging ? 'border-blue-600 bg-blue-50' : 'border-slate-300 bg-white'
        }`}
        onDragEnter={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={(event) => {
          event.preventDefault()
          setDragging(false)
        }}
        onDrop={handleDrop}
      >
        <p className="text-center text-slate-700">CSV 파일을 여기에 끌어다 놓아 주세요</p>
        <input
          ref={inputRef}
          className="sr-only"
          type="file"
          accept=".csv,text/csv"
          tabIndex={-1}
          aria-hidden="true"
          onChange={handleChange}
        />
        <button
          type="button"
          className="rounded-md bg-blue-600 px-4 py-2 text-white hover:bg-blue-700"
          onClick={() => inputRef.current?.click()}
        >
          파일 선택
        </button>
        <p className="text-sm text-slate-500">최대 10MB · 10만 행</p>
      </div>

      <p className="text-slate-700">
        파일이 없다면{' '}
        <button
          type="button"
          className="rounded-md border border-blue-600 px-3 py-1 text-blue-600 hover:bg-blue-50"
          onClick={onSample}
        >
          예제 데이터로 보기
        </button>
      </p>
    </div>
  )
}
