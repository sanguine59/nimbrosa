/**
 * Client for the backend in src/serve.ts. When that server is running the
 * dashboard hydrates from real rows; otherwise the app stays in simulation
 * mode. Submitting a complaint goes to the server only when /api/health says
 * dashboard ingest is enabled (UI_INGEST=true); otherwise it runs locally.
 */

import type { PipelineResult, ProcessedReport, RawComplaint, ReportStatus } from '../types'
import type { ComplaintRecord, PipelineState, ReportRecord } from './pipeline'
import { embed } from './embedding'

/**
 * Same-origin by default: src/serve.ts serves this app and the API together on
 * one port, so no CORS and no hardcoded host. In `vite dev` the /api prefix is
 * proxied to that server (see vite.config.ts).
 */
export const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api'

const TIMEOUT_MS = 2500
/** A live submit waits on an embedding call and possibly an LLM call. */
const SUBMIT_TIMEOUT_MS = 90_000

async function requestJson<T>(path: string, init: RequestInit = {}, timeoutMs = TIMEOUT_MS): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(`${API_BASE_URL}${path}`, { ...init, signal: controller.signal })
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: string } | null
      throw new Error(body?.error ?? `${path} responded ${response.status}`)
    }
    return (await response.json()) as T
  } finally {
    clearTimeout(timer)
  }
}

const getJson = <T,>(path: string) => requestJson<T>(path)

export interface Health {
  ok: boolean
  database: boolean
  webhook: boolean
  /** True when POST /complaints runs the real pipeline. */
  ingest: boolean
  /** The server's SIMILARITY_THRESHOLD; null when ingest is off. */
  similarityThreshold: number | null
}

export function fetchHealth(): Promise<Health> {
  return getJson<Health>('/health')
}

export interface LiveSubmitResult extends PipelineResult {
  similarityThreshold: number
}

/** Runs the server pipeline on one complaint and returns its outcome. */
export function submitComplaint(text: string): Promise<LiveSubmitResult> {
  return requestJson<LiveSubmitResult>(
    '/complaints',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    },
    SUBMIT_TIMEOUT_MS,
  )
}

/**
 * Vectors are not exposed by the API, so re-derive them locally from the stored
 * text. That keeps similarity search working against live rows, with the caveat
 * that these are stand-in vectors, not the ones the server computed.
 */
export async function fetchLiveState(): Promise<PipelineState> {
  const [raw, processed] = await Promise.all([
    getJson<RawComplaint[]>('/raw'),
    getJson<ProcessedReport[]>('/processed'),
  ])

  const reports: ReportRecord[] = processed.map((report) => ({
    ...report,
    match_count: Number(report.match_count ?? 0),
    // Absent until migrations/002_report_status.sql has been applied.
    status: report.status ?? 'open',
    summary_vector: embed(report.canonical_summary),
  }))

  const complaints: ComplaintRecord[] = raw.map((complaint) => ({
    ...complaint,
    processed_report_id: complaint.processed_report_id ?? null,
    input_vector: embed(complaint.raw_text),
    nearest_similarity: null,
  }))

  const byNewest = (a: { at: string }, b: { at: string }) => (a.at < b.at ? 1 : -1)
  complaints.sort((a, b) => byNewest({ at: a.received_at }, { at: b.received_at }))
  reports.sort((a, b) => byNewest({ at: a.created_at }, { at: b.created_at }))

  return { complaints, reports }
}

/** Sets a report's triage status on the server. */
export async function updateReportStatus(id: string, status: ReportStatus): Promise<void> {
  await requestJson(`/reports/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  })
}
