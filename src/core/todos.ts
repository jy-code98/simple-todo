// Pure functions over the task list, shared by the panel and the worker.
import {
  AGENT_STATES,
  DEFAULT_LIST,
  PRIORITIES,
  TODO_STATUSES,
  type AgentLink,
  type AgentState,
  type FeishuLink,
  type Priority,
  type Todo,
  type TodoStatus
} from './types.ts'

const MAX_TITLE_LENGTH = 60

export const TODO_STATUS_LABELS: Record<TodoStatus, string> = {
  todo: '待办',
  doing: '进行中',
  done: '已完成'
}

export const PRIORITY_LABELS: Record<Priority, string> = {
  urgent: 'Urgent',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  none: 'No priority'
}

export function priorityOf(todo: Todo): Priority {
  return todo.priority ?? 'none'
}

function isPriority(value: unknown): value is Priority {
  return typeof value === 'string' && (PRIORITIES as readonly string[]).includes(value)
}

function isTodoStatus(value: unknown): value is TodoStatus {
  return typeof value === 'string' && (TODO_STATUSES as readonly string[]).includes(value)
}

export function statusOf(todo: Pick<Todo, 'status' | 'done'>): TodoStatus {
  if (todo.status && isTodoStatus(todo.status)) {
    return todo.status
  }
  return todo.done ? 'done' : 'todo'
}

/** Joins title and optional Markdown body into the combined `text` field. */
export function composeTodoText(title: string, body?: string): string {
  const cleanTitle = title.trim()
  const cleanBody = (body ?? '').trim()
  return cleanBody ? `${cleanTitle}\n\n${cleanBody}` : cleanTitle
}

/** Splits a to-do into its title and body, falling back cleanly for legacy text-only items. */
export function splitTodoContent(todo: Pick<Todo, 'text' | 'title' | 'body'>): { title: string; body: string } {
  if (typeof todo.title === 'string' && todo.title.trim()) {
    return { title: todo.title.trim(), body: typeof todo.body === 'string' ? todo.body.trim() : '' }
  }
  const lines = todo.text.split('\n')
  const firstIndex = lines.findIndex((line) => line.trim().length > 0)
  if (firstIndex === -1) {
    return { title: '', body: '' }
  }
  const title = lines[firstIndex].trim()
  const body = lines.slice(firstIndex + 1).join('\n').trim()
  return { title, body }
}

export function headingOf(todo: Pick<Todo, 'text' | 'title' | 'body'>): string {
  return splitTodoContent(todo).title
}

export function bodyOf(todo: Pick<Todo, 'text' | 'title' | 'body'>): string {
  return splitTodoContent(todo).body
}

/** Builds the prompt sent to an agent from title and body. */
export function agentPromptOf(todo: Pick<Todo, 'text' | 'title' | 'body'>, overrideBody?: string): string {
  const title = headingOf(todo)
  const body = (overrideBody !== undefined ? overrideBody : bodyOf(todo)).trim()
  return body ? `# ${title}\n\n${body}` : title
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

function parseAgent(value: unknown): AgentLink | undefined {
  if (!value || typeof value !== 'object') {
    return undefined
  }
  const { terminalId, environmentId, title, agent, workspaceId, workspaceName, sentAt, state, started } =
    value as Record<string, unknown>
  if (typeof terminalId !== 'string' || !terminalId) {
    return undefined
  }
  return {
    terminalId,
    ...(typeof environmentId === 'string' && environmentId ? { environmentId } : {}),
    title: typeof title === 'string' && title ? title : 'Agent',
    ...(typeof agent === 'string' && agent ? { agent } : {}),
    ...(typeof workspaceId === 'string' && workspaceId ? { workspaceId } : {}),
    ...(typeof workspaceName === 'string' && workspaceName ? { workspaceName } : {}),
    ...(typeof sentAt === 'number' ? { sentAt } : {}),
    ...((AGENT_STATES as readonly string[]).includes(state as string) ? { state: state as AgentState } : {}),
    ...(started === true ? { started: true } : {})
  }
}

function parseFeishu(value: unknown): FeishuLink | undefined {
  if (!value || typeof value !== 'object') {
    return undefined
  }
  const { guid, url, updatedAt } = value as Record<string, unknown>
  if (typeof guid !== 'string' || !guid) {
    return undefined
  }
  return {
    guid,
    ...(typeof url === 'string' && url ? { url } : {}),
    ...(typeof updatedAt === 'number' && Number.isFinite(updatedAt) ? { updatedAt } : {})
  }
}

/** Tags as stored: no `#`, no blanks, no repeats, in the order given. */
export function cleanTags(tags: readonly unknown[]): string[] {
  const seen = new Set<string>()
  const clean: string[] = []
  for (const tag of tags) {
    const name = typeof tag === 'string' ? tag.trim().replace(/^#+/, '').replace(/[\s,]+/g, '-') : ''
    if (name && !seen.has(name.toLowerCase())) {
      seen.add(name.toLowerCase())
      clean.push(name)
    }
  }
  return clean
}

/** What storage holds, as a task list: anything malformed is dropped rather than trusted. */
export function parseTodos(stored: unknown): Todo[] {
  if (!Array.isArray(stored)) {
    return []
  }
  const todos: Todo[] = []
  for (const item of stored) {
    if (!item || typeof item !== 'object') {
      continue
    }
    const raw = item as Record<string, unknown>
    if (typeof raw.id !== 'string' || typeof raw.text !== 'string') {
      continue
    }
    const tags = Array.isArray(raw.tags) ? cleanTags(raw.tags) : []
    const agent = parseAgent(raw.agent)
    const feishu = parseFeishu(raw.feishu)
    const status = isTodoStatus(raw.status) ? raw.status : undefined
    const done = status ? status === 'done' : raw.done === true
    todos.push({
      id: raw.id,
      // An "@" mention feature, since removed, wrote `[@Title](agent:...)` into to-dos: read as `@Title`.
      text: raw.text.replace(/\[@([^\]\n]+)\]\(agent:[^)\s]*\)/g, '@$1'),
      ...(typeof raw.title === 'string' && raw.title.trim() ? { title: raw.title.trim() } : {}),
      ...(typeof raw.body === 'string' && raw.body.trim() ? { body: raw.body.trim() } : {}),
      ...(status ? { status } : {}),
      done,
      createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
      ...(typeof raw.project === 'string' && raw.project ? { project: raw.project } : {}),
      ...(isPriority(raw.priority) && raw.priority !== 'none' ? { priority: raw.priority } : {}),
      ...(tags.length > 0 ? { tags } : {}),
      ...(typeof raw.due === 'string' && DAY.test(raw.due) ? { due: raw.due } : {}),
      ...(typeof raw.doneAt === 'number' ? { doneAt: raw.doneAt } : {}),
      ...(typeof raw.archivedAt === 'number' ? { archivedAt: raw.archivedAt } : {}),
      ...(typeof raw.list === 'string' && raw.list && raw.list !== DEFAULT_LIST ? { list: raw.list } : {}),
      ...(agent ? { agent } : {}),
      ...(feishu ? { feishu } : {}),
      ...(raw.origin === 'agent' ? { origin: 'agent' as const } : {})
    })
  }
  return todos
}

export function listOf(todo: Todo): string {
  return todo.list ?? DEFAULT_LIST
}

/** Updates a task's workflow status while keeping `done` and `doneAt` in sync. */
export function withStatus(todo: Todo, status: TodoStatus, now: number): Todo {
  const { doneAt: _doneAt, status: _status, ...rest } = todo
  if (status === 'done') {
    return { ...rest, status: 'done', done: true, doneAt: todo.doneAt ?? now }
  }
  return { ...rest, ...(status === 'doing' ? { status: 'doing' } : {}), done: false }
}

/** Marks a task done or open again, keeping when it was finished. */
export function withDone(todo: Todo, done: boolean, now: number): Todo {
  const { doneAt: _doneAt, status: _status, ...rest } = todo
  return done ? { ...rest, done: true, doneAt: now } : { ...rest, done: false }
}

// --- days ----------------------------------------------------------------------------------

/** The local day of a moment, as `YYYY-MM-DD`. */
export function dayOf(time: number): string {
  const date = new Date(time)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Whole days from `from` to `to` (both `YYYY-MM-DD`); negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  const at = (day: string) => {
    const [year, month, date] = day.split('-').map(Number)
    return Date.UTC(year, month - 1, date)
  }
  return Math.round((at(to) - at(from)) / 86_400_000)
}

export type DueStatus = 'overdue' | 'today' | 'soon' | 'later'

/** How pressing a due day is, seen from `today`. `soon` is within a week. */
export function dueStatus(due: string, today: string): DueStatus {
  const days = daysBetween(today, due)
  return days < 0 ? 'overdue' : days === 0 ? 'today' : days <= 7 ? 'soon' : 'later'
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** A due day as people say it: "Today", "Tomorrow", "Fri", "Mar 3", "2d overdue". */
export function dueLabel(due: string, today: string): string {
  const days = daysBetween(today, due)
  if (days < 0) {
    return `${-days}d overdue`
  }
  if (days === 0) {
    return 'Today'
  }
  if (days === 1) {
    return 'Tomorrow'
  }
  const [year, month, date] = due.split('-').map(Number)
  if (days <= 6) {
    return WEEKDAYS[new Date(year, month - 1, date).getDay()]
  }
  const sameYear = due.slice(0, 4) === today.slice(0, 4)
  return `${MONTHS[month - 1]} ${date}${sameYear ? '' : `, ${year}`}`
}

// --- task boxes ----------------------------------------------------------------------------

/** How many of a task's `- [ ]` boxes are ticked. Boxes inside a code block do not count. */
export function taskProgress(text: string): { done: number; total: number } {
  let done = 0
  let total = 0
  let fenced = false
  for (const line of text.split('\n')) {
    if (/^\s*```/.test(line)) {
      fenced = !fenced
      continue
    }
    const box = fenced ? null : /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]/.exec(line)
    if (box) {
      total++
      if (box[1] !== ' ') {
        done++
      }
    }
  }
  return { done, total }
}

/** Every tag in use, sorted. */
export function tagsOf(todos: readonly Todo[]): string[] {
  const names = new Map<string, string>()
  for (const todo of todos) {
    for (const tag of todo.tags ?? []) {
      if (!names.has(tag.toLowerCase())) {
        names.set(tag.toLowerCase(), tag)
      }
    }
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b))
}

/** Most pressing first, then oldest first. */
export function sortByPriority(todos: readonly Todo[]): Todo[] {
  const rank = (todo: Todo) => PRIORITIES.indexOf(priorityOf(todo))
  return [...todos].sort((a, b) => rank(a) - rank(b) || a.createdAt - b.createdAt)
}

/** The names tasks are tagged with, sorted. */
export function projectsOf(todos: readonly Todo[]): string[] {
  const names = new Set<string>()
  for (const todo of todos) {
    if (todo.project) {
      names.add(todo.project)
    }
  }
  return [...names].sort((a, b) => a.localeCompare(b))
}

/** A one-line plain name for a task: its title without Markdown markers. */
export function titleOf(todo: Todo): string {
  const firstLine = headingOf(todo)
  const plain = firstLine
    .replace(/^(#{1,6}\s+|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+|>\s+)/, '')
    .replace(/[*_`~]/g, '')
    .trim()
  return plain.length > MAX_TITLE_LENGTH ? `${plain.slice(0, MAX_TITLE_LENGTH - 3)}...` : plain
}

export interface StatusBarState {
  visible: boolean
  text: string
  tone: 'neutral' | 'danger'
  tooltip: string
}

/** What the status bar item shows. Always visible so the panel can be opened at any time. Archived tasks never count. */
export function statusBarOf(todos: readonly Todo[], today?: string): StatusBarState {
  const open = todos.filter((todo) => !todo.done && todo.archivedAt === undefined)
  const urgent = open.filter((todo) => priorityOf(todo) === 'urgent').length
  const overdue = today ? open.filter((todo) => todo.due && todo.due < today).length : 0
  if (open.length === 0) {
    return { visible: true, text: 'To-dos', tone: 'neutral', tooltip: 'Open DevTodo' }
  }
  const parts = [`${open.length} ${open.length === 1 ? 'to-do' : 'to-dos'}`]
  if (urgent > 0) {
    parts.push(`${urgent} urgent`)
  }
  if (overdue > 0) {
    parts.push(`${overdue} overdue`)
  }
  return {
    visible: true,
    text: parts.join(', '),
    tone: urgent > 0 || overdue > 0 ? 'danger' : 'neutral',
    tooltip: `Next: ${titleOf(sortByPriority(open)[0])}`
  }
}

const SUMMARY_LIMIT = 10

/** The open tasks as plain text, most pressing first, for the palette command. */
export function summaryOf(todos: readonly Todo[]): string {
  const open = sortByPriority(todos.filter((todo) => !todo.done && todo.archivedAt === undefined))
  if (open.length === 0) {
    return 'No open to-dos.'
  }
  const lines = open.slice(0, SUMMARY_LIMIT).map((todo) => {
    const priority = priorityOf(todo)
    const flag = priority === 'none' ? '' : `[${PRIORITY_LABELS[priority]}] `
    const project = todo.project ? ` (${todo.project})` : ''
    return `- ${flag}${titleOf(todo)}${project}`
  })
  if (open.length > SUMMARY_LIMIT) {
    lines.push(`...and ${open.length - SUMMARY_LIMIT} more`)
  }
  return lines.join('\n')
}
