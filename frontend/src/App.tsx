import { Component, type ErrorInfo, type ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { addInvestigationEntity, createInvestigation, executeDnsTransform, getInvestigation, listInvestigations, updateInvestigation, uploadInvestigationImage, type Entity, type ImageUploadInput, type Investigation, type InvestigationUpdate, type ManualEntityInput, type TransformResult, type TransformStatus } from './api'
import { AddEntityDialog } from './components/AddEntityDialog'
import { AddImageDialog } from './components/AddImageDialog'
import { CaseEditor } from './components/CaseEditor'
import { GraphWorkspace } from './components/GraphWorkspace'
import { GraphWorkspace3D } from './components/GraphWorkspace3D'
import { HeaderControls } from './components/HeaderControls'
import { InvestigationHistory } from './components/InvestigationHistory'
import { NavigationRail } from './components/NavigationRail'
import { NodeInspector } from './components/NodeInspector'
import { MapWorkspace, type WorkspaceView } from './components/MapWorkspace'
import { ApplicationShell } from './components/ApplicationShell'
import { executeEntityTransform } from './transforms/workflow'
import type { TransformId } from './transforms/registry'

interface AppErrorBoundaryProps {
  children: ReactNode
}

interface AppErrorBoundaryState {
  hasError: boolean
}

class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('SpecterLoom dashboard render failure', error, errorInfo)
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="app-shell error-fallback" role="alert">
          <p className="eyebrow">SYSTEM RENDER FAULT</p>
          <h1>SpecterLoom interface unavailable</h1>
          <button type="button" onClick={() => window.location.reload()}>Reload interface</button>
        </main>
      )
    }

    return this.props.children
  }
}

function InvestigationWorkspace() {
  const [graphView, setGraphView] = useState<WorkspaceView>('2D')
  const [transformStatus, setTransformStatus] = useState<TransformStatus>('READY')
  const [result, setResult] = useState<TransformResult | null>(null)
  const [selectedEntity, setSelectedEntity] = useState<Entity | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [investigationId, setInvestigationId] = useState<number | null>(null)
  const [activeInvestigation, setActiveInvestigation] = useState<Investigation | null>(null)
  const [caseEditorOpen, setCaseEditorOpen] = useState(false)
  const [caseSubmitting, setCaseSubmitting] = useState(false)
  const [caseError, setCaseError] = useState<string | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [investigations, setInvestigations] = useState<Investigation[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [openingId, setOpeningId] = useState<number | null>(null)
  const [addEntityOpen, setAddEntityOpen] = useState(false)
  const [addEntitySubmitting, setAddEntitySubmitting] = useState(false)
  const [addEntityError, setAddEntityError] = useState<string | null>(null)
  const [addImageOpen, setAddImageOpen] = useState(false)
  const [addImageSubmitting, setAddImageSubmitting] = useState(false)
  const [addImageError, setAddImageError] = useState<string | null>(null)
  const [addImageResult, setAddImageResult] = useState<string | null>(null)
  const pivotRunning = useRef(false)

  const detailAsResult = (detail: Awaited<ReturnType<typeof getInvestigation>>): TransformResult => ({
    investigation_id: detail.investigation.id,
    transform: 'PERSISTED',
    target: detail.investigation.target,
    entities: detail.entities,
    relationships: detail.relationships,
    evidence: detail.evidence,
  })

  const runTransform = async (domain: string) => {
    setTransformStatus('RUNNING'); setError(null); setSelectedEntity(null)
    try {
      const investigation = await createInvestigation(domain)
      setInvestigationId(investigation.id)
      setActiveInvestigation(investigation)
      const transformResult = await executeDnsTransform(investigation.id, domain)
      setResult(transformResult); setTransformStatus('SUCCESS')
    } catch (failure) {
      setResult(null); setTransformStatus('ERROR')
      setError(failure instanceof Error ? failure.message : 'DNS lookup failed')
    }
  }

  const openHistory = async () => {
    setHistoryOpen(true); setHistoryLoading(true); setHistoryError(null)
    try { setInvestigations(await listInvestigations()) }
    catch (failure) { setHistoryError(failure instanceof Error ? failure.message : 'Investigation history unavailable') }
    finally { setHistoryLoading(false) }
  }

  const reopenInvestigation = async (investigation: Investigation) => {
    setOpeningId(investigation.id); setHistoryError(null)
    try {
      const detail = await getInvestigation(investigation.id)
      setResult(detailAsResult(detail))
      setInvestigationId(detail.investigation.id); setActiveInvestigation(detail.investigation); setSelectedEntity(null); setTransformStatus('SUCCESS'); setError(null); setHistoryOpen(false)
    } catch (failure) { setHistoryError(failure instanceof Error ? failure.message : 'Investigation could not be reopened') }
    finally { setOpeningId(null) }
  }

  useEffect(() => {
    let active = true
    let request = 0
    const openRouteCase = () => {
      const caseId = Number(new URLSearchParams(location.search).get('case'))
      if (!Number.isInteger(caseId) || caseId < 1) return
      const currentRequest = ++request
      setOpeningId(caseId)
      getInvestigation(caseId).then((detail) => {
        if (!active || currentRequest !== request) return
        setResult(detailAsResult(detail)); setInvestigationId(detail.investigation.id); setActiveInvestigation(detail.investigation)
        setSelectedEntity(detail.entities.find((entity) => entity.normalized_value.startsWith('monitor:')) ?? null)
        setTransformStatus('SUCCESS'); setError(null)
      }).catch((failure) => { if (active && currentRequest === request) { setTransformStatus('ERROR'); setError(failure instanceof Error ? failure.message : 'Investigation could not be opened') } }).finally(() => { if (active && currentRequest === request) setOpeningId(null) })
    }
    openRouteCase()
    addEventListener('popstate', openRouteCase)
    return () => { active = false; removeEventListener('popstate', openRouteCase) }
  }, [])

  const runEntityTransform = async (transformId: TransformId) => {
    if (pivotRunning.current) return
    pivotRunning.current = true
    setTransformStatus('RUNNING'); setError(null)
    try {
      const originatingEntityId = selectedEntity?.id
      const detail = await executeEntityTransform(investigationId, selectedEntity, transformId)
      const completeResult = detailAsResult(detail)
      setResult(completeResult)
      setSelectedEntity(completeResult.entities.find((entity) => entity.id === originatingEntityId) ?? null)
      setTransformStatus('SUCCESS')
    } catch (failure) {
      setTransformStatus('ERROR')
      setError(failure instanceof Error ? failure.message : 'Transform failed')
    } finally {
      pivotRunning.current = false
    }
  }

  const uploadImage = async (input: ImageUploadInput) => {
    if (!investigationId) { setAddImageError('No active investigation'); return }
    if (pivotRunning.current) return
    pivotRunning.current = true; setAddImageSubmitting(true); setAddImageError(null); setAddImageResult(null); setTransformStatus('RUNNING'); setError(null)
    try {
      const uploaded = await uploadInvestigationImage(investigationId, input)
      const detail = await getInvestigation(investigationId)
      const completeResult = detailAsResult(detail)
      setResult(completeResult)
      setSelectedEntity(completeResult.entities.find((entity) => entity.id === uploaded.entity.id) ?? null)
      setTransformStatus('SUCCESS')
      if (uploaded.reused) setAddImageResult('Image already exists in this case. The existing IMAGE node was selected.')
      else setAddImageOpen(false)
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'Image upload failed'
      setTransformStatus('ERROR'); setError(message); setAddImageError(message)
    } finally { pivotRunning.current = false; setAddImageSubmitting(false) }
  }

  const addEntity = async (input: ManualEntityInput) => {
    if (!investigationId) { setAddEntityError('No active investigation'); return }
    setAddEntitySubmitting(true); setAddEntityError(null)
    try {
      const activeId = investigationId
      const created = await addInvestigationEntity(activeId, input)
      const detail = await getInvestigation(activeId)
      if (detail.investigation.id !== activeId) throw new Error('Persistence returned a different investigation')
      const completeResult = detailAsResult(detail)
      setResult(completeResult)
      setSelectedEntity(completeResult.entities.find((entity) => entity.id === created.entity.id) ?? null)
      setTransformStatus('SUCCESS'); setError(null); setAddEntityOpen(false)
    } catch (failure) {
      setAddEntityError(failure instanceof Error ? failure.message : 'Persistence failure')
    } finally { setAddEntitySubmitting(false) }
  }

  const saveCase = async (metadata: InvestigationUpdate) => {
    if (!activeInvestigation) { setCaseError('No active investigation'); return }
    setCaseSubmitting(true); setCaseError(null)
    try {
      const updated = await updateInvestigation(activeInvestigation.id, metadata)
      if (updated.id !== activeInvestigation.id) throw new Error('Persistence returned a different investigation')
      setActiveInvestigation(updated)
      setInvestigations((current) => current.map((item) => item.id === updated.id ? updated : item))
      setCaseEditorOpen(false)
    } catch (failure) {
      setCaseError(failure instanceof Error ? failure.message : 'Case persistence failed')
    } finally { setCaseSubmitting(false) }
  }

  return (
    <main className="app-shell min-h-screen w-full relative overflow-hidden bg-gradient-to-br from-[#040609] via-[#080d14] to-[#020406] text-slate-200">
      <div className="radar-backdrop" aria-hidden="true">
        <svg viewBox="0 0 1200 900" preserveAspectRatio="xMidYMid slice">
          <defs>
            <radialGradient id="radarCore" cx="50%" cy="46%" r="52%">
              <stop offset="0%" stopColor="#7f1d1d" stopOpacity="0.14" />
              <stop offset="46%" stopColor="#0e7490" stopOpacity="0.055" />
              <stop offset="100%" stopColor="#020617" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="radarSweep" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#67e8f9" stopOpacity="0" />
              <stop offset="50%" stopColor="#67e8f9" stopOpacity="0.08" />
              <stop offset="100%" stopColor="#67e8f9" stopOpacity="0" />
            </linearGradient>
          </defs>
          <rect width="1200" height="900" fill="url(#radarCore)" />
          <g className="radar-rings" fill="none" stroke="currentColor">
            {[110, 210, 320, 440, 570].map((radius) => (
              <circle key={radius} cx="600" cy="414" r={radius} />
            ))}
            <path d="M0 414H1200M600 0V900M176 0L1024 900M1024 0L176 900" />
            <path d="M600 414L1120 175A570 570 0 0 1 1168 314Z" fill="url(#radarSweep)" stroke="none" />
          </g>
          <g className="radar-ticks" stroke="currentColor">
            <path d="M600 28v18M600 782v18M214 414h18M968 414h18" />
            <path d="M326 140l13 13M861 675l13 13M326 688l13-13M861 153l13-13" />
          </g>
        </svg>
      </div>
      <div className="ambient-glow ambient-glow-radar" aria-hidden="true" />
      <div className="ambient-glow ambient-glow-counterbalance" aria-hidden="true" />
      <div className="shell-vignette" aria-hidden="true" />
      <HeaderControls status={transformStatus} error={error} investigation={activeInvestigation} onEditCase={() => { setCaseError(null); setCaseEditorOpen(true) }} onEngage={runTransform} onAddImage={() => { setAddImageError(null); setAddImageResult(null); setAddImageOpen(true) }} onAddEntity={() => { setAddEntityError(null); setAddEntityOpen(true) }} />
      <div className="workspace-grid grid gap-2 lg:grid-cols-[116px_minmax(0,1fr)_280px] xl:grid-cols-[190px_minmax(0,1fr)_400px]">
        <NavigationRail onOpenHistory={() => { void openHistory() }} />
        {graphView === '2D' ? (
          <GraphWorkspace result={result} status={transformStatus} selectedEntity={selectedEntity} onSelectEntity={setSelectedEntity} view={graphView} onChangeView={setGraphView} />
        ) : graphView === '3D' ? (
          <GraphWorkspace3D result={result} status={transformStatus} selectedEntity={selectedEntity} onSelectEntity={setSelectedEntity} view={graphView} onChangeView={setGraphView} />
        ) : (
          <MapWorkspace result={result} status={transformStatus} selectedEntity={selectedEntity} onSelectEntity={setSelectedEntity} view={graphView} onChangeView={setGraphView} />
        )}
        <NodeInspector selectedEntity={selectedEntity} result={result} transformStatus={transformStatus} transformError={error} onRunTransform={(transformId) => { void runEntityTransform(transformId) }} />
      </div>
      {historyOpen && <InvestigationHistory investigations={investigations} loading={historyLoading} openingId={openingId} error={historyError} onClose={() => setHistoryOpen(false)} onSelect={(investigation) => { void reopenInvestigation(investigation) }} />}
      <AddEntityDialog open={addEntityOpen} investigationId={investigationId} submitting={addEntitySubmitting} error={addEntityError} onClose={() => { setAddEntityOpen(false); setAddEntityError(null) }} onSubmit={addEntity} />
      <AddImageDialog open={addImageOpen} investigationId={investigationId} submitting={addImageSubmitting} error={addImageError} resultMessage={addImageResult} onClose={() => { setAddImageOpen(false); setAddImageError(null); setAddImageResult(null) }} onSubmit={uploadImage} />
      <CaseEditor investigation={activeInvestigation} open={caseEditorOpen} submitting={caseSubmitting} error={caseError} onClose={() => { if (!caseSubmitting) { setCaseEditorOpen(false); setCaseError(null) } }} onSubmit={saveCase} />
    </main>
  )
}

export default function App() {
  return (
    <AppErrorBoundary>
      <ApplicationShell investigation={<InvestigationWorkspace />} />
    </AppErrorBoundary>
  )
}
