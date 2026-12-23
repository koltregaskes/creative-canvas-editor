import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  addNodeFromTemplate,
  cloneWorkflowNode,
  createAssetRequirement,
  createDeliverable,
  exportProjectPackage,
  parseProjectPackage,
  starterTemplates,
  templateDefinitions,
  type WorkflowAssetRequirement,
  type WorkflowDeliverable,
  type WorkflowLane,
  type WorkflowNode,
  type WorkflowNodeStatus,
  type WorkflowNodeTemplate,
  type WorkflowPackage,
} from './project-package'
import { downloadExecutionHandoff, planExecutionHandoff } from './execution-handoff'
import { sampleWorkflowProject } from './sample-project'

const STORAGE_KEY = 'creative-canvas-editor.project'

type DragState = {
  id: string
  offsetX: number
  offsetY: number
} | null

type AuditFindingTone = 'green' | 'amber' | 'red'

type AuditFinding = {
  tone: AuditFindingTone
  title: string
  detail: string
}

const workflowStatuses: WorkflowNodeStatus[] = ['draft', 'active', 'ready', 'blocked']
const workflowLanes: WorkflowLane[] = ['image', 'video', 'audio', 'review', 'publish']

function loadInitialProject() {
  const saved = window.localStorage.getItem(STORAGE_KEY)
  if (!saved) {
    return sampleWorkflowProject
  }

  try {
    return parseProjectPackage(saved)
  } catch {
    return sampleWorkflowProject
  }
}

function splitLines(value: string) {
  return value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

function splitCommaList(value: string) {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

function App() {
  const initialProject = useMemo(loadInitialProject, [])
  const [project, setProject] = useState<WorkflowPackage>(initialProject)
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(initialProject.scenes[0]?.id ?? null)
  const [dragState, setDragState] = useState<DragState>(null)
  const [importMessage, setImportMessage] = useState('Ready')
  const [importTone, setImportTone] = useState<'info' | 'success' | 'error'>('info')
  const [linkTargetId, setLinkTargetId] = useState('')
  const canvasRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const persist = (nextProject: WorkflowPackage) => {
    // Save first: if storage is full this throws and the current workflow stays on screen.
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextProject, null, 2))
    setProject(nextProject)
  }

  const updateProject = (updater: (current: WorkflowPackage) => WorkflowPackage) => {
    setProject((current) => {
      const nextProject = updater(current)
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextProject, null, 2))
      return nextProject
    })
  }

  const selectedNode = project.scenes.find((node) => node.id === selectedNodeId) ?? null

  useEffect(() => {
    if (!selectedNodeId && project.scenes[0]?.id) {
      setSelectedNodeId(project.scenes[0].id)
      return
    }

    if (selectedNodeId && !project.scenes.some((node) => node.id === selectedNodeId)) {
      setSelectedNodeId(project.scenes[0]?.id ?? null)
    }
  }, [project.scenes, selectedNodeId])

  useEffect(() => {
    if (!dragState) {
      return
    }

    const handlePointerMove = (event: PointerEvent) => {
      const canvas = canvasRef.current
      const canvasBounds = canvas?.getBoundingClientRect()
      if (!canvas || !canvasBounds) {
        return
      }

      updateProject((current) => ({
        ...current,
        scenes: current.scenes.map((node) =>
          node.id === dragState.id
            ? {
                ...node,
                x: event.clientX - canvasBounds.left + canvas.scrollLeft - dragState.offsetX,
                y: event.clientY - canvasBounds.top + canvas.scrollTop - dragState.offsetY,
              }
            : node,
        ),
        updatedAt: new Date().toISOString(),
      }))
    }

    const handlePointerUp = () => {
      setDragState(null)
    }

    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', handlePointerUp)

    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', handlePointerUp)
    }
  }, [dragState])

  const nodeLookup = useMemo(
    () => Object.fromEntries(project.scenes.map((node) => [node.id, node])),
    [project.scenes],
  )

  const handoff = useMemo(
    () => planExecutionHandoff(project, project.updatedAt),
    [project],
  )

  const metrics = useMemo(() => {
    const outgoing = new Set(project.connections.map((connection) => connection.from))
    const incoming = new Set(project.connections.map((connection) => connection.to))
    const blockedNodes = project.scenes.filter((node) => node.status === 'blocked').length
    const activeNodes = project.scenes.filter((node) => node.status === 'active').length
    const isolatedNodes = project.scenes.filter(
      (node) => !incoming.has(node.id) && !outgoing.has(node.id),
    ).length

    return {
      nodes: project.scenes.length,
      edges: project.connections.length,
      activeNodes,
      blockedNodes,
      isolatedNodes,
      deliverables: project.outputs.length,
      selected: selectedNode?.template ?? 'none',
      laneCounts: workflowLanes.map((lane) => ({
        lane,
        count: project.scenes.filter((node) => node.lane === lane).length,
      })),
      terminalNodes: project.scenes.filter((node) => !outgoing.has(node.id)),
    }
  }, [project.connections, project.outputs.length, project.scenes, selectedNode])

  const audit = useMemo(() => {
    const findings: AuditFinding[] = []

    if (metrics.blockedNodes > 0) {
      findings.push({
        tone: 'red',
        title: `${metrics.blockedNodes} blocked node${metrics.blockedNodes === 1 ? '' : 's'}`,
        detail: 'Resolve blockers before handing this workflow to another session.',
      })
    }

    if (metrics.isolatedNodes > 0) {
      findings.push({
        tone: 'amber',
        title: `${metrics.isolatedNodes} isolated node${metrics.isolatedNodes === 1 ? '' : 's'}`,
        detail: 'Connect or remove standalone nodes so the workflow has a clear path.',
      })
    }

    if (!project.scenes.some((node) => node.lane === 'review')) {
      findings.push({
        tone: 'amber',
        title: 'No review lane',
        detail: 'Add a review/select node before calling the workflow complete.',
      })
    }

    if (!project.scenes.some((node) => node.lane === 'publish')) {
      findings.push({
        tone: 'amber',
        title: 'No publish lane',
        detail: 'Add a publish/export node so the handoff path is explicit.',
      })
    }

    if (project.assets.length === 0) {
      findings.push({
        tone: 'amber',
        title: 'No required materials',
        detail: 'List the references, source assets, or inputs the workflow depends on.',
      })
    }

    if (project.outputs.length === 0) {
      findings.push({
        tone: 'amber',
        title: 'No deliverables yet',
        detail: 'Add at least one target output so review has a concrete finish line.',
      })
    }

    const cycleBlocker = handoff.blockers.find((blocker) => blocker.startsWith('Cycle:'))
    if (cycleBlocker) {
      findings.push({
        tone: 'red',
        title: 'Execution cycle',
        detail: cycleBlocker,
      })
    }

    const selfLoopBlocker = handoff.blockers.find((blocker) => blocker.startsWith('Self-loop:'))
    if (selfLoopBlocker) {
      findings.push({
        tone: 'red',
        title: 'Self-loop',
        detail: selfLoopBlocker,
      })
    }

    if (findings.length === 0) {
      findings.push({
        tone: 'green',
        title: 'Workflow shape looks healthy',
        detail: 'The canvas already has clear flow, enough context, and delivery targets.',
      })
    }

    const reviewTarget =
      project.scenes.find((node) => node.status === 'blocked') ??
      project.scenes.find((node) => node.status === 'draft') ??
      metrics.terminalNodes[0] ??
      project.scenes[0] ??
      null

    return {
      findings,
      reviewTarget,
    }
  }, [
    handoff.blockers,
    metrics.blockedNodes,
    metrics.isolatedNodes,
    metrics.terminalNodes,
    project.assets.length,
    project.outputs.length,
    project.scenes,
  ])

  const canvasWidth = useMemo(
    () => Math.max(1280, ...project.scenes.map((node) => node.x + 320)),
    [project.scenes],
  )
  const canvasHeight = useMemo(
    () => Math.max(680, ...project.scenes.map((node) => node.y + 280)),
    [project.scenes],
  )

  const handleImportClick = () => fileInputRef.current?.click()

  const handleExportHandoff = () => {
    const artifact = planExecutionHandoff(project, new Date().toISOString())
    downloadExecutionHandoff(artifact)
    setImportTone(artifact.ready ? 'success' : 'info')
    setImportMessage(
      artifact.ready
        ? `Exported handoff for ${artifact.steps.length} step${artifact.steps.length === 1 ? '' : 's'}`
        : 'Exported handoff with blockers still listed',
    )
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(project, null, 2))
      setImportTone('success')
      setImportMessage('Copied workflow JSON')
    } catch (error) {
      setImportTone('error')
      setImportMessage(
        error instanceof Error ? error.message : 'Copy failed. Check browser clipboard permissions.',
      )
    }
  }

  const handleImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) {
      return
    }

    try {
      const text = await file.text()
      const nextProject = parseProjectPackage(text)
      persist(nextProject)
      setSelectedNodeId(nextProject.scenes[0]?.id ?? null)
      setImportTone('success')
      setImportMessage(`Imported ${file.name}`)
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Import failed. Check the workflow JSON.'
      setImportTone('error')
      setImportMessage(`${detail} No changes were applied to your current workflow.`)
    } finally {
      event.target.value = ''
    }
  }

  const startDrag = (event: ReactPointerEvent<HTMLButtonElement>, id: string) => {
    const bounds = event.currentTarget.getBoundingClientRect()
    setDragState({
      id,
      offsetX: event.clientX - bounds.left,
      offsetY: event.clientY - bounds.top,
    })
  }

  const updateSelectedNode = (updater: (node: WorkflowNode) => WorkflowNode) => {
    if (!selectedNode) {
      return
    }

    updateProject((current) => ({
      ...current,
      scenes: current.scenes.map((node) => (node.id === selectedNode.id ? updater(node) : node)),
      updatedAt: new Date().toISOString(),
    }))
  }

  const connectSelectedNode = () => {
    if (!selectedNode || !linkTargetId || selectedNode.id === linkTargetId) {
      return
    }

    updateProject((current) => {
      const duplicate = current.connections.some(
        (connection) => connection.from === selectedNode.id && connection.to === linkTargetId,
      )
      if (duplicate) {
        return current
      }

      return {
        ...current,
        connections: [
          ...current.connections,
          { id: crypto.randomUUID(), from: selectedNode.id, to: linkTargetId },
        ],
        updatedAt: new Date().toISOString(),
      }
    })
    setLinkTargetId('')
  }

  const removeConnection = (connectionId: string) => {
    updateProject((current) => ({
      ...current,
      connections: current.connections.filter((connection) => connection.id !== connectionId),
      updatedAt: new Date().toISOString(),
    }))
  }

  const duplicateSelectedNode = () => {
    if (!selectedNode) {
      return
    }

    updateProject((current) => {
      const duplicate = cloneWorkflowNode(selectedNode, current.scenes)
      return {
        ...current,
        scenes: [...current.scenes, duplicate],
        updatedAt: new Date().toISOString(),
      }
    })
  }

  const deleteSelectedNode = () => {
    if (!selectedNode) {
      return
    }

    updateProject((current) => ({
      ...current,
      scenes: current.scenes.filter((node) => node.id !== selectedNode.id),
      connections: current.connections.filter(
        (connection) => connection.from !== selectedNode.id && connection.to !== selectedNode.id,
      ),
      updatedAt: new Date().toISOString(),
    }))
    setSelectedNodeId(null)
    setLinkTargetId('')
  }

  const updateAsset = (
    assetId: string,
    updater: (asset: WorkflowAssetRequirement) => WorkflowAssetRequirement,
  ) => {
    updateProject((current) => ({
      ...current,
      assets: current.assets.map((asset) => (asset.id === assetId ? updater(asset) : asset)),
      updatedAt: new Date().toISOString(),
    }))
  }

  const removeAsset = (assetId: string) => {
    updateProject((current) => ({
      ...current,
      assets: current.assets.filter((asset) => asset.id !== assetId),
      updatedAt: new Date().toISOString(),
    }))
  }

  const updateDeliverable = (
    deliverableId: string,
    updater: (deliverable: WorkflowDeliverable) => WorkflowDeliverable,
  ) => {
    updateProject((current) => ({
      ...current,
      outputs: current.outputs.map((output) =>
        output.id === deliverableId ? updater(output) : output,
      ),
      updatedAt: new Date().toISOString(),
    }))
  }

  const removeDeliverable = (deliverableId: string) => {
    updateProject((current) => ({
      ...current,
      outputs: current.outputs.filter((output) => output.id !== deliverableId),
      updatedAt: new Date().toISOString(),
    }))
  }

  return (
    <div className="app-shell">
      <header className="hero">
        <div className="hero-copy">
          <span className="eyebrow">Creative Orchestration</span>
          <h1>Creative Canvas Editor</h1>
          <p>
            Map the real generation pipeline for images, video, and audio. This editor now tracks
            workflow health, asset requirements, delivery targets, and the exact creative steps you
            want other tools and sessions to follow.
          </p>
          <div className="hero-actions">
            <button onClick={() => exportProjectPackage(project)}>Export Workflow</button>
            <button className="secondary" onClick={handleExportHandoff}>
              Export Handoff
            </button>
            <button className="secondary" onClick={handleCopy}>
              Copy JSON
            </button>
            <button className="secondary" onClick={handleImportClick}>
              Import Workflow
            </button>
            <button
              className="ghost"
              onClick={() => {
                persist(sampleWorkflowProject)
                setSelectedNodeId(sampleWorkflowProject.scenes[0]?.id ?? null)
                setImportTone('success')
                setImportMessage('Sample workflow loaded')
              }}
            >
              Load Sample
            </button>
          </div>
          <p
            className={`helper-text helper-text--${importTone}`}
            role={importTone === 'error' ? 'alert' : 'status'}
          >
            {importMessage}
          </p>
          <div className="lane-strip">
            {metrics.laneCounts.map((lane) => (
              <div key={lane.lane} className="lane-chip">
                <span>{lane.lane}</span>
                <strong>{lane.count}</strong>
              </div>
            ))}
          </div>
        </div>
        <div className="metric-grid">
          <MetricCard label="Nodes" value={String(metrics.nodes)} />
          <MetricCard label="Active" value={String(metrics.activeNodes)} />
          <MetricCard label="Blocked" value={String(metrics.blockedNodes)} />
          <MetricCard label="Deliverables" value={String(metrics.deliverables)} />
        </div>
      </header>

      <main className="workspace-grid">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">Direction</span>
              <h2>Workflow brief</h2>
            </div>
          </div>
          <label className="field">
            <span>Workflow title</span>
            <input
              value={project.title}
              onChange={(event) =>
                updateProject((current) => ({
                  ...current,
                  title: event.target.value,
                  slug: event.target.value
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, '-')
                    .replace(/^-+|-+$/g, ''),
                  updatedAt: new Date().toISOString(),
                }))
              }
            />
          </label>
          <label className="field field-textarea">
            <span>Summary</span>
            <textarea
              rows={4}
              value={project.summary}
              onChange={(event) =>
                updateProject((current) => ({
                  ...current,
                  summary: event.target.value,
                  updatedAt: new Date().toISOString(),
                }))
              }
            />
          </label>
          <label className="field field-textarea">
            <span>Brief</span>
            <textarea
              rows={6}
              value={project.inputs.brief}
              onChange={(event) =>
                updateProject((current) => ({
                  ...current,
                  inputs: { ...current.inputs, brief: event.target.value },
                  updatedAt: new Date().toISOString(),
                }))
              }
            />
          </label>
          <label className="field field-textarea">
            <span>Quality bar</span>
            <textarea
              rows={4}
              value={project.inputs.qualityBar}
              onChange={(event) =>
                updateProject((current) => ({
                  ...current,
                  inputs: { ...current.inputs, qualityBar: event.target.value },
                  updatedAt: new Date().toISOString(),
                }))
              }
            />
          </label>
          <label className="field">
            <span>Channels</span>
            <input
              value={project.inputs.channels.join(', ')}
              onChange={(event) =>
                updateProject((current) => ({
                  ...current,
                  inputs: { ...current.inputs, channels: splitCommaList(event.target.value) },
                  updatedAt: new Date().toISOString(),
                }))
              }
            />
          </label>
          <label className="field">
            <span>Linked tools</span>
            <input
              value={project.inputs.sourceTools.join(', ')}
              onChange={(event) =>
                updateProject((current) => ({
                  ...current,
                  inputs: { ...current.inputs, sourceTools: splitCommaList(event.target.value) },
                  updatedAt: new Date().toISOString(),
                }))
              }
            />
          </label>
          <label className="field field-textarea">
            <span>Automation notes</span>
            <textarea
              rows={5}
              value={project.inputs.automationNotes.join('\n')}
              onChange={(event) =>
                updateProject((current) => ({
                  ...current,
                  inputs: { ...current.inputs, automationNotes: splitLines(event.target.value) },
                  updatedAt: new Date().toISOString(),
                }))
              }
            />
          </label>
        </section>

        <section className="panel panel-wide">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">Canvas</span>
              <h2>Workflow map</h2>
            </div>
          </div>
          <div className="template-grid">
            {starterTemplates.map((template) => (
              <button
                key={template.id}
                className="template-button"
                onClick={() =>
                  updateProject((current) => ({
                    ...addNodeFromTemplate(current, template.id),
                    updatedAt: new Date().toISOString(),
                  }))
                }
              >
                <strong>{template.title}</strong>
                <span>{template.caption}</span>
              </button>
            ))}
          </div>
          <div className="canvas-surface" ref={canvasRef}>
            <div className="canvas-stage" style={{ width: canvasWidth, height: canvasHeight }}>
              <svg
                className="canvas-links"
                viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
                preserveAspectRatio="none"
              >
                {project.connections.map((connection) => {
                  const from = nodeLookup[connection.from]
                  const to = nodeLookup[connection.to]
                  if (!from || !to) {
                    return null
                  }

                  return (
                    <line
                      key={connection.id}
                      x1={from.x + 140}
                      y1={from.y + 42}
                      x2={to.x + 140}
                      y2={to.y + 42}
                      stroke="rgba(126, 249, 174, 0.45)"
                      strokeWidth="4"
                      strokeLinecap="round"
                    />
                  )
                })}
              </svg>
              {project.scenes.map((node) => (
                <button
                  key={node.id}
                  className={`canvas-node node-${node.status} ${selectedNodeId === node.id ? 'is-selected' : ''}`}
                  style={{ left: node.x, top: node.y }}
                  onPointerDown={(event) => startDrag(event, node.id)}
                  onClick={() => setSelectedNodeId(node.id)}
                >
                  <span className="node-meta">
                    {node.lane} · {node.status}
                  </span>
                  <strong>{node.title}</strong>
                  <small>{templateDefinitions[node.template].caption}</small>
                  {node.outputs.length > 0 ? <small>Outputs: {node.outputs.join(', ')}</small> : null}
                  {node.tags.length > 0 ? <small>Tags: {node.tags.join(', ')}</small> : null}
                  {node.notes ? <small>{node.notes}</small> : null}
                </button>
              ))}
            </div>
          </div>
          <div className="connection-list">
            {project.connections.map((connection) => (
              <div key={connection.id} className="connection-row">
                <span>
                  {nodeLookup[connection.from]?.title ?? 'Unknown'} →{' '}
                  {nodeLookup[connection.to]?.title ?? 'Unknown'}
                </span>
                <button className="ghost tiny" onClick={() => removeConnection(connection.id)}>
                  Remove
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">Inspector</span>
              <h2>Selected node</h2>
            </div>
          </div>
          {selectedNode ? (
            <>
              <div className="hero-actions compact-actions">
                <button className="secondary" onClick={duplicateSelectedNode}>
                  Duplicate Node
                </button>
                <button className="secondary" onClick={connectSelectedNode} disabled={!linkTargetId}>
                  Link To Node
                </button>
                <button className="ghost" onClick={deleteSelectedNode}>
                  Delete Node
                </button>
              </div>
              <label className="field">
                <span>Node title</span>
                <input
                  value={selectedNode.title}
                  onChange={(event) =>
                    updateSelectedNode((node) => ({ ...node, title: event.target.value }))
                  }
                />
              </label>
              <div className="field-grid">
                <label className="field">
                  <span>Template</span>
                  <select
                    value={selectedNode.template}
                    onChange={(event) => {
                      const template = event.target.value as WorkflowNodeTemplate
                      updateSelectedNode((node) => ({
                        ...node,
                        template,
                        lane: templateDefinitions[template].lane,
                      }))
                    }}
                  >
                    {starterTemplates.map((template) => (
                      <option key={template.id} value={template.id}>
                        {template.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Status</span>
                  <select
                    value={selectedNode.status}
                    onChange={(event) =>
                      updateSelectedNode((node) => ({
                        ...node,
                        status: event.target.value as WorkflowNodeStatus,
                      }))
                    }
                  >
                    {workflowStatuses.map((status) => (
                      <option key={status} value={status}>
                        {status}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="field-grid">
                <label className="field">
                  <span>Lane</span>
                  <select
                    value={selectedNode.lane}
                    onChange={(event) =>
                      updateSelectedNode((node) => ({
                        ...node,
                        lane: event.target.value as WorkflowLane,
                      }))
                    }
                  >
                    {workflowLanes.map((lane) => (
                      <option key={lane} value={lane}>
                        {lane}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Connect to</span>
                  <select value={linkTargetId} onChange={(event) => setLinkTargetId(event.target.value)}>
                    <option value="">Choose node</option>
                    {project.scenes
                      .filter((node) => node.id !== selectedNode.id)
                      .map((node) => (
                        <option key={node.id} value={node.id}>
                          {node.title}
                        </option>
                      ))}
                  </select>
                </label>
              </div>
              <label className="field field-textarea">
                <span>Instructions</span>
                <textarea
                  rows={6}
                  value={selectedNode.instructions}
                  onChange={(event) =>
                    updateSelectedNode((node) => ({ ...node, instructions: event.target.value }))
                  }
                />
              </label>
              <label className="field">
                <span>Outputs</span>
                <input
                  value={selectedNode.outputs.join(', ')}
                  onChange={(event) =>
                    updateSelectedNode((node) => ({
                      ...node,
                      outputs: splitCommaList(event.target.value),
                    }))
                  }
                />
              </label>
              <label className="field">
                <span>Tags</span>
                <input
                  value={selectedNode.tags.join(', ')}
                  onChange={(event) =>
                    updateSelectedNode((node) => ({ ...node, tags: splitCommaList(event.target.value) }))
                  }
                />
              </label>
              <label className="field field-textarea">
                <span>Node notes</span>
                <textarea
                  rows={4}
                  value={selectedNode.notes}
                  onChange={(event) =>
                    updateSelectedNode((node) => ({ ...node, notes: event.target.value }))
                  }
                />
              </label>
            </>
          ) : (
            <p className="helper-text">Select a node to edit its details.</p>
          )}
        </section>
        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">Assets</span>
              <h2>Required materials</h2>
            </div>
            <button
              className="secondary tiny"
              onClick={() =>
                updateProject((current) => ({
                  ...current,
                  assets: [...current.assets, createAssetRequirement()],
                  updatedAt: new Date().toISOString(),
                }))
              }
            >
              Add Asset
            </button>
          </div>
          <div className="stack-list">
            {project.assets.map((asset) => (
              <div key={asset.id} className="stack-card">
                <div className="stack-card-toolbar">
                  <span className="node-meta">Material</span>
                  <button
                    className="ghost tiny"
                    aria-label={`Remove material ${asset.label}`}
                    onClick={() => removeAsset(asset.id)}
                  >
                    Remove
                  </button>
                </div>
                <div className="field-grid">
                  <label className="field">
                    <span>Label</span>
                    <input
                      value={asset.label}
                      onChange={(event) =>
                        updateAsset(asset.id, (current) => ({ ...current, label: event.target.value }))
                      }
                    />
                  </label>
                  <label className="field">
                    <span>Type</span>
                    <input
                      value={asset.type}
                      onChange={(event) =>
                        updateAsset(asset.id, (current) => ({ ...current, type: event.target.value }))
                      }
                    />
                  </label>
                </div>
                <div className="field-grid">
                  <label className="field">
                    <span>Source</span>
                    <input
                      value={asset.source}
                      onChange={(event) =>
                        updateAsset(asset.id, (current) => ({ ...current, source: event.target.value }))
                      }
                    />
                  </label>
                  <label className="field">
                    <span>Status</span>
                    <input
                      value={asset.status}
                      onChange={(event) =>
                        updateAsset(asset.id, (current) => ({ ...current, status: event.target.value }))
                      }
                    />
                  </label>
                </div>
                <label className="field field-textarea">
                  <span>Notes</span>
                  <textarea
                    rows={3}
                    value={asset.notes}
                    onChange={(event) =>
                      updateAsset(asset.id, (current) => ({ ...current, notes: event.target.value }))
                    }
                  />
                </label>
              </div>
            ))}
          </div>
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">Deliverables</span>
              <h2>Release targets</h2>
            </div>
            <button
              className="secondary tiny"
              onClick={() =>
                updateProject((current) => ({
                  ...current,
                  outputs: [...current.outputs, createDeliverable()],
                  updatedAt: new Date().toISOString(),
                }))
              }
            >
              Add Deliverable
            </button>
          </div>
          <div className="stack-list">
            {project.outputs.map((output) => (
              <div key={output.id} className="stack-card">
                <div className="stack-card-toolbar">
                  <span className="node-meta">Deliverable</span>
                  <button
                    className="ghost tiny"
                    aria-label={`Remove deliverable ${output.label}`}
                    onClick={() => removeDeliverable(output.id)}
                  >
                    Remove
                  </button>
                </div>
                <div className="field-grid">
                  <label className="field">
                    <span>Label</span>
                    <input
                      value={output.label}
                      onChange={(event) =>
                        updateDeliverable(output.id, (current) => ({
                          ...current,
                          label: event.target.value,
                        }))
                      }
                    />
                  </label>
                  <label className="field">
                    <span>Status</span>
                    <input
                      value={output.status}
                      onChange={(event) =>
                        updateDeliverable(output.id, (current) => ({
                          ...current,
                          status: event.target.value,
                        }))
                      }
                    />
                  </label>
                </div>
                <div className="field-grid">
                  <label className="field">
                    <span>Target</span>
                    <input
                      value={output.target}
                      onChange={(event) =>
                        updateDeliverable(output.id, (current) => ({
                          ...current,
                          target: event.target.value,
                        }))
                      }
                    />
                  </label>
                  <label className="field">
                    <span>Format</span>
                    <input
                      value={output.format}
                      onChange={(event) =>
                        updateDeliverable(output.id, (current) => ({
                          ...current,
                          format: event.target.value,
                        }))
                      }
                    />
                  </label>
                </div>
                <label className="field field-textarea">
                  <span>Notes</span>
                  <textarea
                    rows={3}
                    value={output.notes}
                    onChange={(event) =>
                      updateDeliverable(output.id, (current) => ({
                        ...current,
                        notes: event.target.value,
                      }))
                    }
                  />
                </label>
              </div>
            ))}
          </div>
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">Audit</span>
              <h2>Workflow health</h2>
            </div>
          </div>
          <div className="audit-grid">
            <MetricCard label="Connections" value={String(metrics.edges)} compact />
            <MetricCard label="Isolated" value={String(metrics.isolatedNodes)} compact />
            <MetricCard label="Terminal nodes" value={String(metrics.terminalNodes.length)} compact />
            <MetricCard label="Selected" value={metrics.selected} compact />
          </div>
          <div className="audit-actions">
            <button
              className="secondary tiny"
              onClick={() => {
                if (audit.reviewTarget) {
                  setSelectedNodeId(audit.reviewTarget.id)
                }
              }}
              disabled={!audit.reviewTarget}
            >
              Jump to next review target
            </button>
            <span className="helper-text">
              {audit.reviewTarget
                ? `Focuses ${audit.reviewTarget.title} first.`
                : 'No review target available yet.'}
            </span>
          </div>
          <div className="audit-findings">
            {audit.findings.map((finding) => (
              <article key={`${finding.title}-${finding.detail}`} className={`audit-finding audit-finding--${finding.tone}`}>
                <strong>{finding.title}</strong>
                <p>{finding.detail}</p>
              </article>
            ))}
          </div>
          <div className="terminal-list">
            {metrics.terminalNodes.map((node) => (
              <span key={node.id} className="terminal-chip">
                {node.title}
              </span>
            ))}
          </div>
        </section>

        <section className="panel panel-full">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">Handoff</span>
              <h2>Execution order</h2>
            </div>
            <button className="secondary tiny" onClick={handleExportHandoff}>
              Export Handoff
            </button>
          </div>
          <p className="helper-text">
            {handoff.disclaimer} Steps that can start together keep canvas order. Nothing on this
            list calls another tool.
          </p>
          <div className="handoff-status">
            <span className={`terminal-chip ${handoff.ready ? 'is-ready' : 'is-held'}`}>
              {handoff.ready ? 'Ready to hand off' : 'Needs attention'}
            </span>
            <span className="helper-text">
              {handoff.steps.length} step{handoff.steps.length === 1 ? '' : 's'} · file handoff
            </span>
          </div>
          {handoff.blockers.length > 0 ? (
            <div className="audit-findings">
              {handoff.blockers.map((blocker) => (
                <article key={blocker} className="audit-finding audit-finding--amber">
                  <strong>Blocker</strong>
                  <p>{blocker}</p>
                </article>
              ))}
            </div>
          ) : null}
          <div className="handoff-list">
            {handoff.steps.map((step) => (
              <article
                key={step.nodeId}
                className={`handoff-step ${step.blocked ? 'is-blocked' : ''}`}
              >
                <div className="handoff-step-top">
                  <div>
                    <span className="node-meta">
                      {step.order}. {step.lane} · {step.status}
                      {step.blocked ? ' · held' : ''}
                    </span>
                    <strong>{step.title}</strong>
                  </div>
                  <button className="ghost tiny" onClick={() => setSelectedNodeId(step.nodeId)}>
                    Focus
                  </button>
                </div>
                <p className="handoff-meta">
                  {step.targetTool} · {step.targetSession}
                </p>
                <p>{step.action}</p>
                <p>
                  {step.inputsFrom.length > 0
                    ? `Inputs from ${step.inputsFrom
                        .map((input) =>
                          input.outputs.length > 0
                            ? `${input.title} (${input.outputs.join(', ')})`
                            : input.title,
                        )
                        .join('; ')}.`
                    : 'No upstream inputs.'}
                </p>
                <p>
                  {step.expectedOutputs.length > 0
                    ? `Expected outputs: ${step.expectedOutputs.join(', ')}.`
                    : 'No outputs listed.'}
                </p>
                {step.tags.length > 0 ? <p>Tags: {step.tags.join(', ')}.</p> : null}
                {step.notes ? <p>{step.notes}</p> : null}
              </article>
            ))}
          </div>
          {handoff.steps.length === 0 ? (
            <p className="helper-text">Add a node to build an execution handoff.</p>
          ) : null}
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">Notes</span>
              <h2>Workflow notes</h2>
            </div>
          </div>
          <label className="field field-textarea">
            <span>Workflow notes</span>
            <textarea
              rows={6}
              value={project.notes.join('\n')}
              onChange={(event) =>
                updateProject((current) => ({
                  ...current,
                  notes: splitLines(event.target.value),
                  updatedAt: new Date().toISOString(),
                }))
              }
            />
          </label>
        </section>
      </main>

      <input
        ref={fileInputRef}
        className="hidden-file-input"
        type="file"
        accept="application/json"
        onChange={handleImport}
      />
    </div>
  )
}

type MetricCardProps = {
  label: string
  value: string
  compact?: boolean
}

function MetricCard({ label, value, compact = false }: MetricCardProps) {
  return (
    <div className={`metric-card ${compact ? 'compact' : ''}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

export default App
