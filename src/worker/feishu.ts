// Optional local `lark-cli` integration: pulls open Feishu tasks into the `飞书任务` group and
// writes done/reopen changes back for Feishu-linked to-dos. All remote calls go through an
// injectable `LarkCli` so sync logic is unit-tested in Node without touching Feishu.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { composeTodoText, dayOf, splitTodoContent, withStatus } from '../core/todos.ts'
import { FEISHU_GROUP, type Todo } from '../core/types.ts'

const TIMEOUT_MS = 25_000
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024

/** Runs `lark-cli <args>` and resolves with its parsed JSON output, or rejects on failure. */
export type LarkCli = (args: readonly string[]) => Promise<unknown>

/** Locates `lark-cli` even when Orca's GUI environment does not inherit the user's shell PATH. */
export function larkCliPath(home: string = homedir()): string {
  const candidates = [
    join(home, '.local', 'bin', 'lark-cli'),
    '/opt/homebrew/bin/lark-cli',
    '/usr/local/bin/lark-cli'
  ]
  return candidates.find((candidate) => existsSync(candidate)) ?? 'lark-cli'
}

export function isNotInstalledError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false
  }
  const code = (error as { code?: unknown }).code
  return code === 'ENOENT'
}

/** Parses JSON printed by `lark-cli` and surfaces structured API errors cleanly. */
export function parseLarkOutput(stdout: string): unknown {
  let parsed: unknown
  try {
    parsed = JSON.parse(stdout)
  } catch {
    throw new Error('lark-cli did not answer with JSON.')
  }
  if (parsed && typeof parsed === 'object' && 'ok' in parsed && (parsed as { ok?: unknown }).ok === false) {
    const err = (parsed as { error?: { message?: unknown; hint?: unknown } }).error
    const message = typeof err?.message === 'string' ? err.message : 'lark-cli reported a failure.'
    const hint = typeof err?.hint === 'string' && err.hint ? ` (${err.hint})` : ''
    throw new Error(`${message}${hint}`)
  }
  return parsed
}

export const runLarkCli: LarkCli = (args) =>
  new Promise((resolve, reject) => {
    execFile(
      larkCliPath(),
      [...args],
      { timeout: TIMEOUT_MS, maxBuffer: MAX_OUTPUT_BYTES },
      (error, stdout) => {
        if (error && isNotInstalledError(error)) {
          return reject(error)
        }
        if (stdout.trim()) {
          try {
            return resolve(parseLarkOutput(stdout))
          } catch (parseError) {
            return reject(parseError)
          }
        }
        reject(error ?? new Error('lark-cli returned no output.'))
      }
    )
  })

export interface FeishuAuthResult {
  available: boolean
  userName?: string
  reason?: 'not-installed' | 'not-logged-in' | 'missing-scope' | 'error'
  detail?: string
}

/** Checks whether `lark-cli` is installed, logged in as a user, and authorized for tasks. */
export async function checkFeishuAuth(lark: LarkCli): Promise<FeishuAuthResult> {
  try {
    const raw = (await lark(['auth', 'status'])) as {
      identities?: {
        user?: {
          available?: unknown
          tokenStatus?: unknown
          userName?: unknown
          message?: unknown
          scope?: unknown
        }
      }
    } | null
    const user = raw?.identities?.user
    if (!user || user.available !== true || user.tokenStatus !== 'valid') {
      return {
        available: false,
        reason: 'not-logged-in',
        detail: typeof user?.message === 'string' ? user.message : 'lark-cli user identity is not logged in.'
      }
    }
    if (typeof user.scope === 'string' && !user.scope.includes('task:task:read')) {
      return {
        available: false,
        reason: 'missing-scope',
        detail: 'Missing task:task:read scope. Run: lark-cli auth login --scope "task:task:read task:task:write"'
      }
    }
    return {
      available: true,
      ...(typeof user.userName === 'string' && user.userName ? { userName: user.userName } : {})
    }
  } catch (error) {
    if (isNotInstalledError(error)) {
      return { available: false, reason: 'not-installed' }
    }
    return {
      available: false,
      reason: 'error',
      detail: error instanceof Error ? error.message : String(error)
    }
  }
}

export interface RemoteFeishuTask {
  guid: string
  summary: string
  description: string
  done: boolean
  due?: string
  url?: string
  createdAt?: number
  updatedAt?: number
}

function parseMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.floor(value)
  }
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    const n = Number(value)
    return Number.isFinite(n) && n > 0 ? n : undefined
  }
  return undefined
}

export function parseRemoteTask(raw: unknown): RemoteFeishuTask | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const task = raw as Record<string, unknown>
  const guid = typeof task.guid === 'string' ? task.guid.trim() : ''
  const summary = typeof task.summary === 'string' ? task.summary.trim() : ''
  if (!guid || !summary) {
    return null
  }
  const description = typeof task.description === 'string' ? task.description.trim() : ''
  const completedAt = parseMs(task.completed_at)
  const done = task.status === 'done' || completedAt !== undefined
  const dueObj = task.due && typeof task.due === 'object' ? (task.due as Record<string, unknown>) : null
  const dueMs = parseMs(dueObj?.timestamp)
  const due = dueMs !== undefined ? dayOf(dueMs) : undefined
  const url = typeof task.url === 'string' && task.url.trim() ? task.url.trim() : undefined
  const createdAt = parseMs(task.created_at)
  const updatedAt = parseMs(task.updated_at)
  return {
    guid,
    summary,
    description,
    done,
    ...(due ? { due } : {}),
    ...(url ? { url } : {}),
    ...(createdAt !== undefined ? { createdAt } : {}),
    ...(updatedAt !== undefined ? { updatedAt } : {})
  }
}

/** Lists all incomplete tasks assigned to the logged-in Feishu user. */
export async function fetchOpenFeishuTasks(lark: LarkCli): Promise<RemoteFeishuTask[]> {
  const raw = (await lark([
    'task',
    'tasks',
    'list',
    '--as',
    'user',
    '--params',
    JSON.stringify({ completed: false, page_size: 100 }),
    '--page-all'
  ])) as { data?: { items?: unknown } } | null
  const items = Array.isArray(raw?.data?.items) ? raw.data.items : []
  const tasks: RemoteFeishuTask[] = []
  for (const item of items) {
    const parsed = parseRemoteTask(item)
    if (parsed) {
      tasks.push(parsed)
    }
  }
  return tasks
}

/** Fetches a single Feishu task by guid, returning null when unavailable or deleted. */
export async function fetchFeishuTask(lark: LarkCli, guid: string): Promise<RemoteFeishuTask | null> {
  const raw = (await lark(['task', 'tasks', 'get', '--as', 'user', '--task-guid', guid])) as {
    data?: { task?: unknown } & Record<string, unknown>
  } | null
  return parseRemoteTask(raw?.data?.task ?? raw?.data)
}

/** Writes a task's completion state back to Feishu via `+complete` / `+reopen`. */
export async function setFeishuTaskDone(
  lark: LarkCli,
  guid: string,
  done: boolean
): Promise<{ updatedAt?: number }> {
  const raw = (await lark(['task', done ? '+complete' : '+reopen', '--as', 'user', '--task-id', guid])) as {
    data?: { task?: { updated_at?: unknown }; updated_at?: unknown }
  } | null
  const updatedAt = parseMs(raw?.data?.task?.updated_at ?? raw?.data?.updated_at)
  return updatedAt !== undefined ? { updatedAt } : {}
}

export function parseDismissedGuids(stored: unknown): string[] {
  if (!Array.isArray(stored)) {
    return []
  }
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of stored) {
    if (typeof item === 'string' && item && !seen.has(item)) {
      seen.add(item)
      result.push(item)
    }
  }
  return result
}

/** Feishu-linked open local to-dos that were not returned in the latest open-task pull. */
export function missingOpenFeishuGuids(
  todos: readonly Todo[],
  remoteOpen: readonly RemoteFeishuTask[]
): string[] {
  const openSet = new Set(remoteOpen.map((task) => task.guid))
  const guids: string[] = []
  for (const todo of todos) {
    if (todo.feishu?.guid && !todo.done && todo.archivedAt === undefined && !openSet.has(todo.feishu.guid)) {
      guids.push(todo.feishu.guid)
    }
  }
  return guids
}

export interface MergeFeishuResult {
  todos: readonly Todo[]
  added: number
  updated: number
  completed: number
  changed: boolean
  dismissed: string[]
}

function applyRemoteFields(todo: Todo, remote: RemoteFeishuTask, now: number): { todo: Todo; changed: boolean; reopened: boolean } {
  const existingContent = splitTodoContent(todo)
  const remoteUpdated = remote.updatedAt
  const prevUpdated = todo.feishu?.updatedAt
  const isNewer = remoteUpdated !== undefined && (prevUpdated === undefined || remoteUpdated > prevUpdated)
  const needsContentSync =
    isNewer ||
    prevUpdated === undefined ||
    (remoteUpdated === undefined &&
      (existingContent.title !== remote.summary ||
        existingContent.body !== remote.description ||
        todo.due !== remote.due))

  const nextUrl = remote.url ?? todo.feishu?.url
  const nextUpdatedAt = remoteUpdated ?? prevUpdated
  const nextTitle = needsContentSync ? remote.summary : existingContent.title
  const nextBody = needsContentSync ? remote.description : existingContent.body
  const nextText = composeTodoText(nextTitle, nextBody)
  const nextDue = needsContentSync ? remote.due : todo.due
  const shouldReopen = todo.done && !remote.done && isNewer

  const sameFields =
    todo.title === nextTitle &&
    (todo.body ?? '') === nextBody &&
    todo.text === nextText &&
    todo.due === nextDue &&
    todo.feishu?.url === nextUrl &&
    todo.feishu?.updatedAt === nextUpdatedAt &&
    !shouldReopen

  if (sameFields) {
    return { todo, changed: false, reopened: false }
  }

  const { body: _body, due: _due, ...rest } = todo
  let next: Todo = {
    ...rest,
    title: nextTitle,
    ...(nextBody ? { body: nextBody } : {}),
    text: nextText,
    ...(nextDue ? { due: nextDue } : {}),
    feishu: {
      guid: remote.guid,
      ...(nextUrl ? { url: nextUrl } : {}),
      ...(nextUpdatedAt !== undefined ? { updatedAt: nextUpdatedAt } : {})
    }
  }
  if (shouldReopen) {
    next = withStatus(next, 'todo', now)
  }
  return { todo: next, changed: true, reopened: shouldReopen }
}

/**
 * Merges pulled Feishu tasks into the local list:
 * - New remote tasks go into `FEISHU_GROUP` unless their guid was dismissed locally.
 * - Existing tasks refresh title/body/due/url from Feishu while preserving local project,
 *   priority, tags, `doing` status, and bound agent.
 * - Previously open Feishu tasks confirmed done remotely are marked done locally.
 */
export function mergeFeishuTasks(
  todos: readonly Todo[],
  remoteOpen: readonly RemoteFeishuTask[],
  remoteChecked: ReadonlyMap<string, RemoteFeishuTask>,
  dismissed: readonly string[],
  newId: () => string,
  now: number
): MergeFeishuResult {
  const indexByGuid = new Map<string, number>()
  todos.forEach((todo, index) => {
    if (todo.feishu?.guid) {
      indexByGuid.set(todo.feishu.guid, index)
    }
  })

  // If a previously dismissed task was restored locally (e.g. via Undo), stop ignoring it.
  const nextDismissed = dismissed.filter((guid) => !indexByGuid.has(guid))
  const dismissedSet = new Set(nextDismissed)

  const next = [...todos]
  let changed = false
  let added = 0
  let updated = 0
  let completed = 0

  for (const remote of remoteOpen) {
    const existingIndex = indexByGuid.get(remote.guid)
    if (existingIndex === undefined) {
      if (dismissedSet.has(remote.guid)) {
        continue
      }
      next.push({
        id: newId(),
        title: remote.summary,
        ...(remote.description ? { body: remote.description } : {}),
        text: composeTodoText(remote.summary, remote.description),
        done: false,
        createdAt: remote.createdAt ?? now,
        project: FEISHU_GROUP,
        ...(remote.due ? { due: remote.due } : {}),
        feishu: {
          guid: remote.guid,
          ...(remote.url ? { url: remote.url } : {}),
          ...(remote.updatedAt !== undefined ? { updatedAt: remote.updatedAt } : {})
        }
      })
      indexByGuid.set(remote.guid, next.length - 1)
      added++
      changed = true
      continue
    }

    const applied = applyRemoteFields(next[existingIndex], remote, now)
    if (applied.changed) {
      next[existingIndex] = applied.todo
      updated++
      changed = true
    }
  }

  for (const [guid, checked] of remoteChecked) {
    const existingIndex = indexByGuid.get(guid)
    if (existingIndex === undefined || !checked.done) {
      continue
    }
    const existing = next[existingIndex]
    if (existing.done || existing.archivedAt !== undefined) {
      continue
    }
    const applied = applyRemoteFields(existing, checked, now)
    next[existingIndex] = withStatus(applied.todo, 'done', now)
    completed++
    changed = true
  }

  return {
    todos: changed ? next : todos,
    added,
    updated,
    completed,
    changed,
    dismissed: nextDismissed
  }
}
