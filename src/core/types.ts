import { z } from 'zod'

export type Encoding = 'utf-8' | 'euc-kr'
export type ColumnType = 'number' | 'date' | 'category' | 'text'
export type Cell = number | string | null

// CSV를 나누기만 한 상태. 열 종류를 바꿀 때 다시 변환하려면 원본 글자가 필요하다.
export interface RawTable {
  names: string[]
  rows: string[][]
  skipped: string[][] // 칸 수가 맞지 않아 제외한 행
}

export interface Column {
  name: string
  type: ColumnType
  missing: number // 빈 값 개수
  invalid: number // 형식 오류 개수
  unique: number // 서로 다른 값 개수
  sensitive: boolean // 개인정보로 보이는 열
  examples: string[] // 예시 값 최대 3개
}

// rows의 순서는 RawTable.rows와 같다.
export interface ParsedTable {
  fileName: string
  encoding: Encoding
  columns: Column[]
  rows: Record<string, Cell>[]
  skippedRows: number
}

// 핵심 지표: 분석의 중심이 되는 숫자 열 하나
export interface Metric {
  column: string
  agg: 'sum' | 'mean'
}

export interface Fact {
  id: string
  label: string
  value: number | string
}

// GPT에 보내는 내용
export interface DataProfile {
  rowCount: number
  columns: { name: string; type: ColumnType; missing: number; examples: string[] }[]
  facts: Fact[]
}

export const chartSpecSchema = z.object({
  title: z.string(),
  type: z.enum(['bar', 'line', 'scatter', 'histogram', 'pie', 'bubble', 'area']),
  x: z.string(), // 열 이름
  y: z.string().nullable(), // 열 이름. 행 수를 셀 때는 null
  r: z.string().nullable(), // 버블 크기 열. 버블이 아니면 null
  agg: z.enum(['sum', 'mean', 'count', 'none']),
  scale: z.enum(['linear', 'log']).nullable(), // 숫자 축 척도. 없으면 선형
  reason: z.string(), // 추천 이유 한 문장
})

// GPT가 돌려주는 내용
export const analysisResultSchema = z.object({
  overview: z.string(), // 데이터 소개 2~3문장
  insights: z.array(
    z.object({
      title: z.string(), // 결론 한 문장
      detail: z.string(), // 설명 1~2문장
      evidence: z.array(z.string()), // 근거가 된 Fact의 id
    }),
  ),
  charts: z.array(chartSpecSchema),
  questions: z.array(z.string()), // 데이터에 대해 물어볼 만한 질문
  cautions: z.array(z.string()), // 주의할 점
})

export type ChartSpec = z.infer<typeof chartSpecSchema>
export type AnalysisResult = z.infer<typeof analysisResultSchema>

// 데이터 질문하기에서 GPT가 돌려주는 답변.
// 수치는 문장에 넣지 않고, 앱이 evidence의 통계를 찾아 표시한다.
export const answerResultSchema = z.object({
  answer: z.string(),
  evidence: z.array(z.string()),
})

export type AnswerResult = z.infer<typeof answerResultSchema>

export const askRequestSchema = z.object({
  question: z.string().trim().min(1).max(500),
  profile: z.object({
    rowCount: z.number(),
    columns: z.array(
      z.object({
        name: z.string(),
        type: z.enum(['number', 'date', 'category', 'text']),
        missing: z.number(),
        examples: z.array(z.string()),
      }),
    ),
    facts: z.array(
      z.object({
        id: z.string(),
        label: z.string(),
        value: z.union([z.number(), z.string()]),
      }),
    ),
  }),
})
