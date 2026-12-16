import { useMemo } from 'react'
import type { PipelineState } from '../lib/pipeline'
import {
  BUCKET_COUNT,
  computeTrends,
  formatBucketTime,
  type CategoryTrend,
  type TimeWindow,
} from '../lib/trends'

interface TrendsProps {
  state: PipelineState
  onSelectReport: (id: string) => void
}

const SPARK_WIDTH = 120
const SPARK_HEIGHT = 28

/**
 * Volume over the shared time window, one per category row. All rows use one
 * y-scale (the busiest bucket anywhere), so heights compare across rows.
 */
function Sparkline({
  trend,
  window,
  peak,
}: {
  trend: CategoryTrend
  window: TimeWindow
  peak: number
}) {
  const x = (index: number) => ((index + 0.5) / BUCKET_COUNT) * SPARK_WIDTH
  const y = (value: number) => SPARK_HEIGHT - 2 - (value / peak) * (SPARK_HEIGHT - 4)
  const points = trend.buckets.map((value, index) => `${x(index)},${y(value)}`).join(' ')
  const slot = SPARK_WIDTH / BUCKET_COUNT

  return (
    <svg
      className="spark"
      width={SPARK_WIDTH}
      height={SPARK_HEIGHT}
      viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`}
      role="img"
      aria-label={`${trend.label} over time: ${trend.buckets.join(', ')}`}
    >
      <line className="spark-base" x1={0} x2={SPARK_WIDTH} y1={SPARK_HEIGHT - 2} y2={SPARK_HEIGHT - 2} />
      <polyline className="spark-line" points={points} />
      {trend.buckets.map((value, index) => (
        // Hit targets span the whole bucket slot, wider than the line itself.
        <rect key={index} className="spark-hit" x={index * slot} y={0} width={slot} height={SPARK_HEIGHT}>
          <title>
            {`${formatBucketTime(window.start + index * window.step, window)} · ${value} complaint${value === 1 ? '' : 's'}`}
          </title>
        </rect>
      ))}
    </svg>
  )
}

export function Trends({ state, onSelectReport }: TrendsProps) {
  const { categories, window, topReports } = useMemo(() => computeTrends(state), [state])
  const maxTotal = Math.max(1, ...categories.map((trend) => trend.total))
  const peak = Math.max(1, ...categories.flatMap((trend) => trend.buckets))
  const maxLinked = Math.max(1, ...topReports.map((report) => report.match_count + 1))

  return (
    <section className="panel trends">
      <div className="trends-col">
        <header className="panel-head">
          <h2>Complaints by category</h2>
          <p className="muted">
            {window === null
              ? 'Volume per category over time.'
              : window.step === 0
                ? 'All complaints share one timestamp, so there is no trend yet.'
                : `${formatBucketTime(window.start, window)} – ${formatBucketTime(window.end, window)}, ${BUCKET_COUNT} buckets.`}
          </p>
        </header>

        {categories.length === 0 ? (
          <p className="empty">No categorised complaints yet.</p>
        ) : (
          <table className="meter-table">
            <thead className="sr-only">
              <tr>
                <th>Category</th>
                <th>Complaints</th>
                <th>Over time</th>
              </tr>
            </thead>
            <tbody>
              {categories.map((trend) => (
                <tr key={trend.label}>
                  <th scope="row" className="meter-name">
                    {trend.label}
                  </th>
                  <td className="meter-cell">
                    <span className="meter-track">
                      <span className="meter-bar" style={{ width: `${(trend.total / maxTotal) * 100}%` }} />
                    </span>
                    <span className="meter-value">{trend.total}</span>
                  </td>
                  <td className="spark-cell">
                    {window && window.step > 0 && <Sparkline trend={trend} window={window} peak={peak} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="trends-col">
        <header className="panel-head">
          <h2>Most recurring reports</h2>
          <p className="muted">Ranked by linked complaints. Select one to filter the feed.</p>
        </header>

        {topReports.length === 0 ? (
          <p className="empty">No reports yet.</p>
        ) : (
          <ol className="recurring">
            {topReports.map((report) => {
              const linked = report.match_count + 1
              return (
                <li key={report.id}>
                  <button type="button" className="recurring-row" onClick={() => onSelectReport(report.id)}>
                    <span className="recurring-name">{report.structured_report.title}</span>
                    <span className="recurring-meta">
                      {report.structured_report.category} · {report.status.replace('_', ' ')}
                    </span>
                    <span className="meter-cell">
                      <span className="meter-track">
                        <span className="meter-bar" style={{ width: `${(linked / maxLinked) * 100}%` }} />
                      </span>
                      <span className="meter-value">{linked}</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>
        )}
      </div>
    </section>
  )
}
