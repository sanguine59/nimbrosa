import { useEffect, useRef, useState } from 'react'
import { Composer } from './components/Composer'
import { RawFeed } from './components/RawFeed'
import { ReportList } from './components/ReportList'
import { Stats } from './components/Stats'
import { TraceView } from './components/TraceView'
import { Trends } from './components/Trends'
import {
  API_BASE_URL,
  fetchHealth,
  fetchLiveState,
  submitComplaint,
  updateReportStatus,
} from './lib/api'
import {
  initialSteps,
  runPipeline,
  stepsFromServerResult,
  type PipelineState,
} from './lib/pipeline'
import { buildSeedState, DEFAULT_THRESHOLD } from './lib/seed'
import type { PipelineResult, ReportStatus, TraceStep } from './types'
import './App.css'

type Source = 'loading' | 'live' | 'simulated'

const EMPTY_STATE: PipelineState = { complaints: [], reports: [] }

function App() {
  const [state, setState] = useState<PipelineState>(EMPTY_STATE)
  const [source, setSource] = useState<Source>('loading')
  const [threshold, setThreshold] = useState(DEFAULT_THRESHOLD)
  const [steps, setSteps] = useState<TraceStep[]>([])
  const [result, setResult] = useState<PipelineResult | null>(null)
  const [running, setRunning] = useState(false)
  const [freshReportId, setFreshReportId] = useState<string | null>(null)
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** The server's threshold when it accepts submissions; null otherwise. */
  const [serverThreshold, setServerThreshold] = useState<number | null>(null)

  const liveIngest = source === 'live' && serverThreshold !== null

  // StrictMode double-mounts in dev; seeding twice would duplicate the corpus.
  const bootstrapped = useRef(false)

  useEffect(() => {
    if (bootstrapped.current) return
    bootstrapped.current = true

    let cancelled = false
    const bootstrap = async () => {
      try {
        const [live, health] = await Promise.all([
          fetchLiveState(),
          fetchHealth().catch(() => null),
        ])
        if (cancelled) return
        const ingest = health?.ingest && health.similarityThreshold !== null
        // An empty database is less useful to look at than the seed corpus,
        // unless the server can fill it from here.
        if (ingest || live.complaints.length > 0 || live.reports.length > 0) {
          setState(live)
          setSource('live')
          if (ingest) setServerThreshold(health.similarityThreshold)
          return
        }
      } catch {
        // API is down or CORS-blocked — simulation mode is the fallback.
      }

      const seeded = await buildSeedState()
      if (cancelled) return
      setState(seeded)
      setSource('simulated')
    }

    void bootstrap()
    return () => {
      cancelled = true
    }
  }, [])

  const handleSubmit = async (text: string) => {
    setRunning(true)
    setResult(null)
    setSteps([])
    setFreshReportId(null)
    setError(null)

    if (liveIngest) {
      const pending = initialSteps()
      pending[0].state = 'running'
      setSteps(pending)
      try {
        const live = await submitComplaint(text)
        setState(await fetchLiveState())
        setResult(live)
        setSteps(stepsFromServerResult(live, live.similarityThreshold))
        setFreshReportId(live.reportId)
      } catch (err) {
        setSteps([])
        setError(
          `Server pipeline failed: ${err instanceof Error ? err.message : String(err)}. ` +
            'Nothing was linked; check the server logs.',
        )
      } finally {
        setRunning(false)
      }
      return
    }

    const run = await runPipeline(text, state, {
      similarityThreshold: threshold,
      onStep: setSteps,
    })

    setState(run.state)
    setResult(run.result)
    setSteps(run.steps)
    setFreshReportId(run.result.reportId)
    setRunning(false)
  }

  const setReportStatus = (id: string, status: ReportStatus) =>
    setState((current) => ({
      ...current,
      reports: current.reports.map((report) => (report.id === id ? { ...report, status } : report)),
    }))

  // Optimistic: the card changes at once and reverts if the server refuses.
  const handleStatusChange = async (id: string, status: ReportStatus) => {
    const previous = state.reports.find((report) => report.id === id)?.status
    if (!previous || previous === status) return
    setReportStatus(id, status)
    if (!liveIngest) return

    try {
      await updateReportStatus(id, status)
    } catch (err) {
      setReportStatus(id, previous)
      setError(`Status not saved: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  const handleReset = async () => {
    setRunning(true)
    setSteps([])
    setResult(null)
    setSelectedReportId(null)
    setFreshReportId(null)
    setError(null)
    const seeded = await buildSeedState()
    setState(seeded)
    setSource('simulated')
    setRunning(false)
  }

  return (
    <div className="app">
      <header className="topbar">
        <div>
          <h1>Nimbrosa</h1>
          <p className="muted">
            Complaint deduplication pipeline — embed, search, then match or structure.
          </p>
        </div>
        <div className="topbar-right">
          <span className={`badge badge-${source}`}>
            {source === 'live'
              ? `live · ${API_BASE_URL}`
              : source === 'loading'
                ? 'connecting…'
                : 'simulation'}
          </span>
          <button type="button" className="chip" onClick={handleReset} disabled={running}>
            Reset corpus
          </button>
        </div>
      </header>

      {source === 'simulated' && (
        <p className="notice">
          Running against a local stand-in: hashed bag-of-words vectors and a rule-based
          structurer, no API key or database required. Start the server with{' '}
          <code>npm run serve</code> and a reachable database, then reload to hydrate from
          real rows.
        </p>
      )}

      <Stats complaintCount={state.complaints.length} reportCount={state.reports.length} />

      <div className="grid">
        <div className="col">
          <Composer
            disabled={running || source === 'loading'}
            threshold={liveIngest ? serverThreshold : threshold}
            live={liveIngest}
            onThresholdChange={setThreshold}
            onSubmit={handleSubmit}
          />
          <TraceView steps={steps} result={result} running={running} error={error} />
        </div>
        <ReportList
          reports={state.reports}
          highlightId={freshReportId}
          selectedId={selectedReportId}
          onSelect={setSelectedReportId}
          // Live without write access shows status but cannot change it.
          onStatusChange={source === 'live' && !liveIngest ? undefined : handleStatusChange}
        />
      </div>

      <Trends state={state} onSelectReport={setSelectedReportId} />

      <RawFeed
        complaints={state.complaints}
        filterReportId={selectedReportId}
        onClearFilter={() => setSelectedReportId(null)}
      />
    </div>
  )
}

export default App
