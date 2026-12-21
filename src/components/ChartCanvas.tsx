import { useEffect, useRef } from 'react'
import {
  ArcElement,
  BarController,
  BarElement,
  BubbleController,
  CategoryScale,
  Chart,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  LogarithmicScale,
  PieController,
  PointElement,
  ScatterController,
  Tooltip,
  type ChartConfiguration,
} from 'chart.js'
import { canUseLogScale, chartData } from '../core/charts'
import type { ChartSpec, ParsedTable } from '../core/types'

Chart.register(
  BarController,
  LineController,
  PieController,
  ScatterController,
  BubbleController,
  CategoryScale,
  LinearScale,
  LogarithmicScale,
  BarElement,
  LineElement,
  PointElement,
  ArcElement,
  Filler,
  Tooltip,
  Legend,
)

const BLUE = '#2563eb'
const BLUE_FILL = 'rgba(37, 99, 235, 0.7)'
const BLUE_AREA = 'rgba(37, 99, 235, 0.25)'
const PIE_COLORS = ['#1e3a8a', '#1d4ed8', '#2563eb', '#3b82f6', '#60a5fa', '#93c5fd', '#1e40af', '#172554', '#bfdbfe', '#dbeafe', '#0f172a', '#64748b']
const compactFormat = new Intl.NumberFormat('ko-KR', { notation: 'compact' })
const fullFormat = new Intl.NumberFormat('ko-KR')

interface ChartCanvasProps {
  spec: ChartSpec
  table: ParsedTable
}

export function ChartCanvas({ spec, table }: ChartCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const chart = new Chart(canvas, buildChartConfig(spec, table))
    return () => {
      chart.destroy()
    }
  }, [spec, table])

  return <canvas ref={canvasRef} />
}

function buildChartConfig(spec: ChartSpec, table: ParsedTable): ChartConfiguration {
  const data = chartData(spec, table)
  const log = spec.scale === 'log' && canUseLogScale(spec, table)
  const label = seriesLabel(spec)

  if (spec.type === 'pie') {
    return {
      type: 'pie',
      data: {
        labels: data.map((point) => String(point.x)),
        datasets: [
          {
            label,
            data: data.map((point) => point.y),
            backgroundColor: data.map((_, index) => PIE_COLORS[index % PIE_COLORS.length]),
            borderColor: '#ffffff',
            borderWidth: 1,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        plugins: {
          legend: { display: true, position: 'bottom', labels: { color: '#334155', font: { family: 'sans-serif', size: 12 } } },
          tooltip: {
            callbacks: {
              label(context) {
                const value = typeof context.parsed === 'number' ? context.parsed : 0
                return `${context.label}: ${fullFormat.format(value)}`
              },
            },
          },
        },
      },
    }
  }

  if (spec.type === 'scatter' || spec.type === 'bubble') {
    const points =
      spec.type === 'bubble'
        ? data.map((point) => ({ x: Number(point.x), y: point.y, r: bubbleRadius(point.r ?? 0, data) }))
        : data.map((point) => ({ x: Number(point.x), y: point.y }))

    return {
      type: spec.type,
      data: {
        datasets: [
          {
            label,
            data: points,
            backgroundColor: BLUE_FILL,
            borderColor: BLUE,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label(context) {
                const raw = context.raw as { x: number; y: number; r?: number }
                const size = spec.type === 'bubble' && spec.r ? `, ${spec.r}` : ''
                return `${spec.x} ${fullFormat.format(raw.x)}, ${spec.y ?? ''} ${fullFormat.format(raw.y)}${size}`
              },
            },
          },
        },
        scales: {
          x: numberScale(log),
          y: numberScale(log),
        },
      },
    }
  }

  const horizontal = spec.type === 'bar' && data.some((point) => String(point.x).length > 6)
  const chartType = spec.type === 'line' || spec.type === 'area' ? 'line' : 'bar'

  return {
    type: chartType,
    data: {
      labels: data.map((point) => formatLabel(point.x, spec.type === 'histogram')),
      datasets: [
        {
          label,
          data: data.map((point) => point.y),
          backgroundColor: spec.type === 'area' ? BLUE_AREA : BLUE,
          borderColor: BLUE,
          fill: spec.type === 'area' ? 'origin' : false,
          tension: spec.type === 'line' || spec.type === 'area' ? 0.2 : 0,
          pointRadius: spec.type === 'line' || spec.type === 'area' ? 0 : undefined,
        },
      ],
    },
    options: {
      indexAxis: horizontal ? 'y' : 'x',
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label(context) {
              const value = horizontal ? context.parsed.x : context.parsed.y
              return typeof value === 'number' ? fullFormat.format(value) : ''
            },
          },
        },
      },
      scales: horizontal
        ? {
            x: numberScale(log),
            y: categoryScale(),
          }
        : {
            x: categoryScale(spec.type === 'histogram' || spec.type === 'line' || spec.type === 'area'),
            y: numberScale(log),
          },
    },
  }
}

function numberScale(log: boolean) {
  return {
    type: log ? ('logarithmic' as const) : ('linear' as const),
    ticks: {
      color: '#334155',
      font: { family: 'sans-serif', size: 12 },
      callback(value: string | number) {
        return typeof value === 'number' ? compactFormat.format(value) : value
      },
    },
    grid: { color: '#e2e8f0' },
    border: { color: '#64748b' },
  }
}

function categoryScale(rotate = false) {
  return {
    type: 'category' as const,
    ticks: {
      color: '#334155',
      font: { family: 'sans-serif', size: 11 },
      maxRotation: rotate ? 30 : 0,
      minRotation: 0,
      autoSkip: true,
    },
    grid: { color: '#e2e8f0' },
    border: { color: '#64748b' },
  }
}

function seriesLabel(spec: ChartSpec): string {
  if (spec.agg === 'count' || !spec.y) return '행 수'
  if (spec.agg === 'mean') return `${spec.y} 평균`
  if (spec.agg === 'none') return spec.y
  return `${spec.y} 합계`
}

function formatLabel(value: string | number, compact: boolean): string {
  if (typeof value === 'number' && compact) return compactFormat.format(value)
  return String(value)
}

function bubbleRadius(value: number, data: { r?: number }[]): number {
  const sizes = data.map((point) => point.r ?? 0)
  const min = Math.min(...sizes)
  const max = Math.max(...sizes)
  if (!Number.isFinite(min) || !Number.isFinite(max) || max === min) return 8
  return 4 + ((value - min) / (max - min)) * 16
}
