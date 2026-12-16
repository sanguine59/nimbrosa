import { useState } from 'react'
import type { ReportRecord } from '../lib/pipeline'
import { REPORT_STATUSES, type ReportStatus } from '../types'

interface ReportListProps {
  reports: ReportRecord[]
  highlightId: string | null
  selectedId: string | null
  onSelect: (id: string | null) => void
  /** Absent when status changes cannot be saved (live, writes disabled). */
  onStatusChange?: (id: string, status: ReportStatus) => void
}

type Filter = ReportStatus | 'all'

const STATUS_LABELS: Record<ReportStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  resolved: 'Resolved',
}

export function ReportList({
  reports,
  highlightId,
  selectedId,
  onSelect,
  onStatusChange,
}: ReportListProps) {
  const [filter, setFilter] = useState<Filter>('all')

  const counts = Object.fromEntries(
    REPORT_STATUSES.map((status) => [status, reports.filter((r) => r.status === status).length]),
  ) as Record<ReportStatus, number>
  const visible = filter === 'all' ? reports : reports.filter((r) => r.status === filter)
  const filters: Array<{ value: Filter; label: string; count: number }> = [
    { value: 'all', label: 'All', count: reports.length },
    ...REPORT_STATUSES.map((status) => ({
      value: status,
      label: STATUS_LABELS[status],
      count: counts[status],
    })),
  ]

  return (
    <section className="panel reports">
      <header className="panel-head">
        <h2>Processed reports</h2>
        <p className="muted">
          One row per distinct issue. Duplicates increment <code>match_count</code>; a new
          match on a resolved report reopens it.
        </p>
      </header>

      <div className="filters" role="group" aria-label="Filter reports by status">
        {filters.map((option) => (
          <button
            key={option.value}
            type="button"
            className={`chip${filter === option.value ? ' is-active' : ''}`}
            aria-pressed={filter === option.value}
            onClick={() => setFilter(option.value)}
          >
            {option.label} <span className="chip-count">{option.count}</span>
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p className="empty">{reports.length === 0 ? 'No reports yet.' : 'No reports with this status.'}</p>
      ) : (
        <ul className="report-list">
          {visible.map((report) => {
            const { structured_report: structured } = report
            const isSelected = selectedId === report.id
            return (
              <li
                key={report.id}
                className={[
                  'report-card',
                  `report-${report.status}`,
                  highlightId === report.id ? 'is-fresh' : '',
                  isSelected ? 'is-selected' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <button
                  type="button"
                  className="report-body"
                  aria-pressed={isSelected}
                  onClick={() => onSelect(isSelected ? null : report.id)}
                >
                  <div className="report-top">
                    <h3>{structured.title}</h3>
                    <span className="count" title="Complaints linked to this report">
                      ×{report.match_count + 1}
                    </span>
                  </div>
                  <p className="report-desc">{structured.description}</p>
                  <div className="tags">
                    <span className="tag">{structured.category}</span>
                    <span className={`tag sentiment-${structured.sentiment}`}>
                      {structured.sentiment}
                    </span>
                    <span className="tag ghost">{report.id.slice(0, 8)}</span>
                  </div>
                  <p className="canonical">
                    <span className="canonical-label">canonical_summary</span>
                    {report.canonical_summary}
                  </p>
                </button>

                <div className="triage" role="group" aria-label={`Status of ${structured.title}`}>
                  {REPORT_STATUSES.map((status) => (
                    <button
                      key={status}
                      type="button"
                      className={`triage-option triage-${status}${report.status === status ? ' is-active' : ''}`}
                      aria-pressed={report.status === status}
                      disabled={!onStatusChange}
                      title={onStatusChange ? undefined : 'Enable UI_INGEST on the server to change status'}
                      onClick={() => onStatusChange?.(report.id, status)}
                    >
                      {STATUS_LABELS[status]}
                    </button>
                  ))}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
