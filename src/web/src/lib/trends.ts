/**
 * Derives the trends panel from pipeline state: complaint volume per report
 * category over time, and the reports that recur most. Pure, so it works the
 * same on live rows and on the simulation.
 */

import type { ComplaintRecord, PipelineState, ReportRecord } from './pipeline'

/** Categories past this many fold into "Other" rather than growing the list. */
const MAX_CATEGORIES = 8
export const BUCKET_COUNT = 12

export interface CategoryTrend {
  label: string
  total: number
  /** Complaints per time bucket, oldest first; BUCKET_COUNT long. */
  buckets: number[]
}

export interface TimeWindow {
  start: number
  end: number
  /** Bucket width in ms; 0 when every complaint shares one instant. */
  step: number
}

export interface Trends {
  categories: CategoryTrend[]
  window: TimeWindow | null
  topReports: ReportRecord[]
}

function time(complaint: ComplaintRecord): number {
  return new Date(complaint.received_at).getTime()
}

export function computeTrends(state: PipelineState, topCount = 5): Trends {
  const reportsById = new Map(state.reports.map((report) => [report.id, report]))
  const linked = state.complaints.filter(
    (complaint) =>
      complaint.processed_report_id !== null &&
      reportsById.has(complaint.processed_report_id) &&
      Number.isFinite(time(complaint)),
  )

  const topReports = [...state.reports]
    .sort((a, b) => b.match_count - a.match_count)
    .slice(0, topCount)

  if (linked.length === 0) return { categories: [], window: null, topReports }

  const times = linked.map(time)
  const start = Math.min(...times)
  const end = Math.max(...times)
  const step = (end - start) / BUCKET_COUNT
  const bucketOf = (at: number) =>
    step === 0 ? BUCKET_COUNT - 1 : Math.min(BUCKET_COUNT - 1, Math.floor((at - start) / step))

  // LLM category labels drift in case and spacing; group on a normalised key
  // and show the first spelling seen.
  const groups = new Map<string, CategoryTrend>()
  for (const complaint of linked) {
    const category = reportsById.get(complaint.processed_report_id!)!.structured_report.category
    const key = category.trim().toLowerCase() || 'uncategorised'
    let group = groups.get(key)
    if (!group) {
      group = { label: category.trim() || 'Uncategorised', total: 0, buckets: Array(BUCKET_COUNT).fill(0) }
      groups.set(key, group)
    }
    group.total += 1
    group.buckets[bucketOf(time(complaint))] += 1
  }

  const ranked = [...groups.values()].sort((a, b) => b.total - a.total || a.label.localeCompare(b.label))
  if (ranked.length > MAX_CATEGORIES) {
    const tail = ranked.splice(MAX_CATEGORIES - 1)
    ranked.push({
      label: `Other (${tail.length})`,
      total: tail.reduce((sum, group) => sum + group.total, 0),
      buckets: tail.reduce(
        (sum, group) => sum.map((value, index) => value + group.buckets[index]),
        Array(BUCKET_COUNT).fill(0) as number[],
      ),
    })
  }

  return { categories: ranked, window: { start, end, step }, topReports }
}

/** A bucket boundary formatted at the precision the window needs. */
export function formatBucketTime(at: number, window: TimeWindow): string {
  const span = window.end - window.start
  const date = new Date(at)
  if (span < 60 * 60 * 1000) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  }
  if (span < 2 * 24 * 60 * 60 * 1000) {
    return date.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' })
}
