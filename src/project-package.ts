export type WorkflowNodeTemplate =
  | 'generate-image'
  | 'collect-image'
  | 'generate-video'
  | 'collect-video'
  | 'generate-music-audio'
  | 'collect-sfx-audio'
  | 'review-select'
  | 'publish-export'

export type WorkflowNodeStatus = 'draft' | 'active' | 'ready' | 'blocked'

export type WorkflowLane = 'image' | 'video' | 'audio' | 'review' | 'publish'

export type WorkflowNode = {
  id: string
  template: WorkflowNodeTemplate
  title: string
  instructions: string
  outputs: string[]
  x: number
  y: number
  status: WorkflowNodeStatus
  lane: WorkflowLane
  notes: string
  tags: string[]
}

export type WorkflowConnection = {
  id: string
  from: string
  to: string
}

export type WorkflowAssetRequirement = {
  id: string
  label: string
  type: string
  source: string
  status: string
  notes: string
}

export type WorkflowDeliverable = {
  id: string
  label: string
  status: string
  target: string
  format: string
  notes: string
}

export type WorkflowInputs = {
  brief: string
  channels: string[]
  sourceTools: string[]
  qualityBar: string
  automationNotes: string[]
}

export type WorkflowPackage = {
  formatVersion: 'creative-project-package-v1'
  projectType: 'creative-canvas-workflow'
  title: string
  slug: string
  summary: string
  status: string
  createdAt: string
  updatedAt: string
  inputs: WorkflowInputs
  scenes: WorkflowNode[]
  assets: WorkflowAssetRequirement[]
  prompts: unknown[]
  outputs: WorkflowDeliverable[]
  metrics: Record<string, unknown>
  notes: string[]
  connections: WorkflowConnection[]
}

export const templateDefinitions: Record<
  WorkflowNodeTemplate,
  { title: string; lane: WorkflowLane; caption: string }
> = {
  'generate-image': {
    title: 'Generate Image',
    lane: 'image',
    caption: 'Create key art, boards, and still concepts.',
  },
  'collect-image': {
    title: 'Collect Image',
    lane: 'image',
    caption: 'Pull reference stills, selects, and approved frames.',
  },
  'generate-video': {
    title: 'Generate Video',
    lane: 'video',
    caption: 'Create clips, camera passes, and motion tests.',
  },
  'collect-video': {
    title: 'Collect Video',
    lane: 'video',
    caption: 'Gather approved clips, coverage, and cutdowns.',
  },
  'generate-music-audio': {
    title: 'Generate Music/Audio',
    lane: 'audio',
    caption: 'Create score, stems, temp cues, or voice passes.',
  },
  'collect-sfx-audio': {
    title: 'Collect SFX/Audio',
    lane: 'audio',
    caption: 'Gather SFX, atmospheres, and licensed elements.',
  },
  'review-select': {
    title: 'Review / Select',
    lane: 'review',
    caption: 'Shortlist the strongest options and note why.',
  },
  'publish-export': {
    title: 'Publish / Export',
    lane: 'publish',
    caption: 'Prepare deliverables, exports, and handoff packages.',
  },
}

export const starterTemplates = Object.entries(templateDefinitions).map(([id, definition]) => ({
  id: id as WorkflowNodeTemplate,
  title: definition.title,
  caption: definition.caption,
  lane: definition.lane,
}))

export function createWorkflowProject(title: string, partial?: Partial<WorkflowPackage>): WorkflowPackage {
  const now = new Date().toISOString()
  return {
    formatVersion: 'creative-project-package-v1',
    projectType: 'creative-canvas-workflow',
    title,
    slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''),
    summary: '',
    status: 'draft',
    createdAt: now,
    updatedAt: now,
    inputs: {
      brief: '',
      channels: [],
      sourceTools: [],
      qualityBar: '',
      automationNotes: [],
    },
    scenes: [],
    assets: [],
    prompts: [],
    outputs: [],
    metrics: {},
    notes: [],
    connections: [],
    ...partial,
  }
}

export function createWorkflowNode(templateId: WorkflowNodeTemplate, index = 0): WorkflowNode {
  const definition = templateDefinitions[templateId]

  return {
    id: crypto.randomUUID(),
    template: templateId,
    title: definition.title,
    instructions: `Configure the ${definition.title.toLowerCase()} step.`,
    outputs: [],
    x: 80 + index * 30,
    y: 80 + index * 24,
    status: 'draft',
    lane: definition.lane,
    notes: '',
    tags: [],
  }
}

const nodeFootprint = { width: 300, height: 220 }
const nodeSlot = { x: 330, y: 250 }

export function findOpenNodePosition(scenes: Array<{ x: number; y: number }>) {
  const collides = (x: number, y: number) =>
    scenes.some(
      (scene) =>
        x < scene.x + nodeFootprint.width &&
        x + nodeFootprint.width > scene.x &&
        y < scene.y + nodeFootprint.height &&
        y + nodeFootprint.height > scene.y,
    )

  for (let row = 0; row < 16; row += 1) {
    for (let col = 0; col < 6; col += 1) {
      const x = 70 + col * nodeSlot.x
      const y = 110 + row * nodeSlot.y
      if (!collides(x, y)) {
        return { x, y }
      }
    }
  }

  const maxX = scenes.reduce((max, scene) => Math.max(max, scene.x), 0)
  return { x: maxX + nodeSlot.x, y: 110 }
}

export function addNodeFromTemplate(project: WorkflowPackage, templateId: WorkflowNodeTemplate) {
  const node = createWorkflowNode(templateId, project.scenes.length)
  const spot = findOpenNodePosition(project.scenes)

  return {
    ...project,
    scenes: [...project.scenes, { ...node, x: spot.x, y: spot.y }],
  }
}

export function cloneWorkflowNode(node: WorkflowNode, scenes: Array<{ x: number; y: number }>): WorkflowNode {
  const spot = findOpenNodePosition(scenes)
  return {
    ...node,
    id: crypto.randomUUID(),
    title: `${node.title} Copy`,
    x: spot.x,
    y: spot.y,
  }
}

export function createAssetRequirement(overrides?: Partial<WorkflowAssetRequirement>): WorkflowAssetRequirement {
  return {
    id: crypto.randomUUID(),
    label: 'New asset requirement',
    type: 'Reference',
    source: '',
    status: 'planned',
    notes: '',
    ...overrides,
  }
}

export function createDeliverable(overrides?: Partial<WorkflowDeliverable>): WorkflowDeliverable {
  return {
    id: crypto.randomUUID(),
    label: 'New deliverable',
    status: 'planned',
    target: '',
    format: 'json',
    notes: '',
    ...overrides,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isWorkflowNodeTemplate(value: unknown): value is WorkflowNodeTemplate {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(templateDefinitions, value)
}

// Anything shown on screen must be a string: an object there crashes the app,
// and because the import is saved, it would crash again on every reload.
function textOr(value: unknown, fallback: string): string {
  if (typeof value === 'string') return value
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : fallback
}

function withTextFields<T extends object>(fallback: T, source: Record<string, unknown>): T {
  const merged: Record<string, unknown> = { ...fallback, ...source }
  for (const [key, value] of Object.entries(fallback)) {
    if (typeof value === 'string') merged[key] = textOr(source[key], value)
  }
  return merged as T
}

function textList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

const nodeStatuses: WorkflowNodeStatus[] = ['draft', 'active', 'ready', 'blocked']
const nodeLanes: WorkflowLane[] = ['image', 'video', 'audio', 'review', 'publish']

export function parseProjectPackage(raw: string): WorkflowPackage {
  const parsedRaw = JSON.parse(raw) as unknown
  if (!isRecord(parsedRaw)) {
    throw new Error('Expected a JSON object for a creative-canvas-workflow package.')
  }

  const parsed = parsedRaw as Partial<WorkflowPackage>
  if (
    parsed.formatVersion !== 'creative-project-package-v1' ||
    parsed.projectType !== 'creative-canvas-workflow'
  ) {
    throw new Error('Expected a creative-canvas-workflow creative-project-package-v1 file.')
  }

  const inputs: Record<string, unknown> = isRecord(parsed.inputs) ? parsed.inputs : {}

  const scenes: WorkflowNode[] = Array.isArray(parsed.scenes)
    ? parsed.scenes.map((rawNode, index) => {
        if (!isRecord(rawNode)) {
          throw new Error(`Scene at index ${index} must be an object.`)
        }
        const rawTemplate = rawNode.template
        if (rawTemplate !== undefined && !isWorkflowNodeTemplate(rawTemplate)) {
          throw new Error(`Scene at index ${index} has unknown template "${String(rawTemplate)}".`)
        }
        const fallback = createWorkflowNode(rawTemplate ?? 'review-select', index)
        const node = withTextFields(fallback, rawNode)
        return {
          ...node,
          template: fallback.template,
          status: nodeStatuses.includes(node.status) ? node.status : fallback.status,
          lane: nodeLanes.includes(node.lane) ? node.lane : fallback.lane,
          x: Number.isFinite(node.x) ? node.x : fallback.x,
          y: Number.isFinite(node.y) ? node.y : fallback.y,
          notes: textOr(rawNode.notes, ''),
          tags: textList(rawNode.tags),
          outputs: textList(rawNode.outputs),
        }
      })
    : []

  const assets: WorkflowAssetRequirement[] = Array.isArray(parsed.assets)
    ? parsed.assets.map((rawAsset, index) => {
        if (!isRecord(rawAsset)) {
          throw new Error(`Asset at index ${index} must be an object.`)
        }
        return withTextFields(createAssetRequirement(), rawAsset)
      })
    : []

  const outputs: WorkflowDeliverable[] = Array.isArray(parsed.outputs)
    ? parsed.outputs.map((rawOutput, index) => {
        if (!isRecord(rawOutput)) {
          throw new Error(`Deliverable at index ${index} must be an object.`)
        }
        return withTextFields(createDeliverable(), rawOutput)
      })
    : []

  const connections: WorkflowConnection[] = Array.isArray(parsed.connections)
    ? parsed.connections.map((rawConnection, index) => {
        if (
          !isRecord(rawConnection) ||
          typeof rawConnection.id !== 'string' ||
          !rawConnection.id.trim() ||
          typeof rawConnection.from !== 'string' ||
          !rawConnection.from.trim() ||
          typeof rawConnection.to !== 'string' ||
          !rawConnection.to.trim()
        ) {
          throw new Error(`Connection at index ${index} must include string id, from, and to fields.`)
        }
        return rawConnection as WorkflowConnection
      })
    : []

  const title = textOr(parsed.title, 'Imported Workflow')
  const defaults = createWorkflowProject(title)

  return createWorkflowProject(title, {
    ...withTextFields(defaults, parsedRaw),
    // Set after the spread so a malformed imported title cannot overwrite it.
    title,
    slug: textOr(parsed.slug, defaults.slug),
    inputs: {
      brief: textOr(inputs.brief, ''),
      channels: textList(inputs.channels),
      sourceTools: textList(inputs.sourceTools),
      qualityBar: textOr(inputs.qualityBar, ''),
      automationNotes: textList(inputs.automationNotes),
    },
    scenes,
    assets,
    prompts: Array.isArray(parsed.prompts) ? parsed.prompts : [],
    outputs,
    metrics: isRecord(parsed.metrics) ? parsed.metrics : {},
    notes: textList(parsed.notes),
    connections,
  })
}

export function exportProjectPackage(project: WorkflowPackage) {
  const file = new Blob([JSON.stringify(project, null, 2)], {
    type: 'application/json;charset=utf-8',
  })
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = `${project.slug || 'creative-canvas-workflow'}.json`
  link.click()
  URL.revokeObjectURL(url)
}
