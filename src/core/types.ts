// The data model, shared by the panel and the worker.

/** Most pressing first. `none` is a task without a flag. */
export const PRIORITIES = ['urgent', 'high', 'medium', 'low', 'none'] as const
export type Priority = (typeof PRIORITIES)[number]

/** Workflow status of a to-do. */
export const TODO_STATUSES = ['todo', 'doing', 'done'] as const
export type TodoStatus = (typeof TODO_STATUSES)[number]

/** What an agent a task was sent to is doing. `gone` means its terminal no longer exists. */
export const AGENT_STATES = ['working', 'blocked', 'waiting', 'done', 'gone'] as const
export type AgentState = (typeof AGENT_STATES)[number]

/** The agent a task is bound or sent to, so it can be jumped to and followed. */
export interface AgentLink {
  terminalId: string
  /** The paired Orca server that owns the agent; absent for this Orca. */
  environmentId?: string
  /** What to call the agent: its conversation/terminal title, or its kind for a new one. */
  title: string
  /** Agent kind, such as `antigravity`, `codex`, or `claude`. */
  agent?: string
  /** Workspace id where this agent lives, used for jumping back to it. */
  workspaceId?: string
  /** Display name of the workspace where this agent lives. */
  workspaceName?: string
  /** Timestamp when a prompt was sent; absent when only bound without dispatching. */
  sentAt?: number
  /** Unknown until the worker has looked. */
  state?: AgentState
  /** Whether the agent has been seen working since the task was sent. An agent that was idle
   *  when it got the task reads as `done` at first, which must not count as finishing it. */
  started?: boolean
}

/** Link back to the Feishu task a to-do was synced from. */
export interface FeishuLink {
  guid: string
  /** Applink URL to open the task in Feishu. */
  url?: string
  /** Last Feishu `updated_at` timestamp (ms) observed during sync. */
  updatedAt?: number
}

export interface Todo {
  id: string
  /** Combined Markdown representation (kept in sync with `title` and `body` for compatibility). */
  text: string
  /** Short one-line title shown prominently in the list. */
  title?: string
  /** Detailed Markdown body (context/instructions for agents and checklists). */
  body?: string
  /** Workflow status: `todo` (default), `doing`, or `done`. */
  status?: TodoStatus
  done: boolean
  createdAt: number
  /** The project this task is tagged with: an Orca project's name, or any name typed by hand. */
  project?: string
  /** Absent means `none`. */
  priority?: Priority
  /** Free labels, without the `#`. */
  tags?: string[]
  /** The day it is due, as `YYYY-MM-DD` in local time. */
  due?: string
  /** When it was marked done. */
  doneAt?: number
  /** When it was archived: out of the lists, still searchable under "Archived". */
  archivedAt?: number
  /** The list it belongs to; absent means the first list (`DEFAULT_LIST`). */
  list?: string
  agent?: AgentLink
  /** Set on a task synced from Feishu so updates merge and done/reopen writes back. */
  feishu?: FeishuLink
  /** Set on a task an agent added through the inbox file. */
  origin?: 'agent'
}

/** The id of the list every installation starts with. */
export const DEFAULT_LIST = 'default'

/** Default group name for tasks synced from Feishu. */
export const FEISHU_GROUP = '飞书任务'

/** The storage keys both sides read. */
export const TODOS_KEY = 'todos'
export const PREFS_KEY = 'prefs'
export const FEISHU_DISMISSED_KEY = 'feishuDismissed'
