// Agents already running in a native chat or terminal, on this Orca and on every paired Orca
// server. The plugin host API lists only those of the focused workspace, so they are read through
// the CLI, which also covers every workspace here and this Orca's SSH hosts.
import { AGENT_STATES, type AgentState } from '../core/types.ts'
import type { AgentOption } from '../protocol.ts'
import type { OrcaCli } from './cli.ts'
import { listEnvironments } from './remote.ts'

const LIMIT = 200
export const CHAT_SESSION_PREFIX = 'orca_session_id:'

type Environment = { id: string; name: string }

function text(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null
}

export function isChatSession(id: string): boolean {
  return id.startsWith(CHAT_SESSION_PREFIX)
}

function normalizeState(value: unknown): AgentState | undefined {
  if (typeof value !== 'string') {
    return undefined
  }
  if (value === 'permission') {
    return 'blocked'
  }
  return (AGENT_STATES as readonly string[]).includes(value) ? (value as AgentState) : undefined
}

/** The agents Orca reports per pane (`worktree ps`), by `<tab id>:<pane id>`, plus workspace display names. */
function agentsByPane(ps: unknown): {
  byPane: Map<string, { kind: string | null; name: string | null; workspaceName: string | null }>
  workspaceNames: Map<string, string>
} {
  const byPane = new Map<string, { kind: string | null; name: string | null; workspaceName: string | null }>()
  const workspaceNames = new Map<string, string>()
  for (const worktree of ((ps as { worktrees?: unknown } | null)?.worktrees as unknown[] | undefined) ?? []) {
    const wt = (worktree ?? {}) as Record<string, unknown>
    const wsId = text(wt.worktreeId) ?? text(wt.id)
    const wsName = text(wt.displayName) ?? text(wt.name)
    if (wsId && wsName) {
      workspaceNames.set(wsId, wsName)
    }
    for (const agent of (wt.agents as unknown[] | undefined) ?? []) {
      const { paneKey, agentType, conversationName } = (agent ?? {}) as Record<string, unknown>
      if (typeof paneKey === 'string') {
        byPane.set(paneKey, { kind: text(agentType), name: text(conversationName), workspaceName: wsName })
      }
    }
  }
  return { byPane, workspaceNames }
}

/** Native chat sessions reported by `orca agent list`. */
function chatAgentsFrom(listed: unknown, environment?: Environment): AgentOption[] {
  const raw = (listed as { agents?: unknown } | null)?.agents
  const chats: AgentOption[] = []
  for (const item of Array.isArray(raw) ? raw : []) {
    if (!item || typeof item !== 'object') {
      continue
    }
    const { orcaSessionId, kind, agent, state, worktreeId, workspace, title, conversationName, updatedAt } =
      item as Record<string, unknown>
    const sessionId = text(orcaSessionId)
    if (!sessionId || kind !== 'chat') {
      continue
    }
    const agentKind = text(agent) ?? 'agent'
    const workspaceName = text(workspace)
    const normalized = normalizeState(state)
    chats.push({
      terminalId: `${CHAT_SESSION_PREFIX}${sessionId}`,
      kind: 'chat',
      title: text(title) ?? text(conversationName) ?? agentKind,
      agent: agentKind,
      workspaceId: text(worktreeId),
      ...(workspaceName ? { workspaceName } : {}),
      ...(normalized ? { state: normalized } : {}),
      ...(typeof updatedAt === 'number' ? { updatedAt } : {}),
      ...(environment ? { environment } : {})
    })
  }
  // Most recently active chats first.
  chats.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  return chats
}

async function listRuntimeAgents(cli: OrcaCli, environment?: Environment): Promise<AgentOption[]> {
  const flag = environment ? [`--environment=${environment.id}`] : []
  // Native chat agents come from `agent list`; terminal-based agents come from `terminal list`
  // joined with `worktree ps` so idle terminals are still recognized.
  const [chatListed, listed, ps] = await Promise.all([
    cli(['agent', 'list', ...flag]).catch(() => null),
    cli(['terminal', 'list', `--limit=${LIMIT}`, ...flag]),
    cli(['worktree', 'ps', ...flag]).catch(() => null)
  ])
  const chats = chatAgentsFrom(chatListed, environment)
  const { byPane, workspaceNames } = agentsByPane(ps)
  const terminals = (listed as { terminals?: unknown } | null)?.terminals
  const terminalAgents: AgentOption[] = []
  for (const terminal of Array.isArray(terminals) ? terminals : []) {
    if (!terminal || typeof terminal !== 'object') {
      continue
    }
    const { handle, title, agentIdentity, worktreeId, connected, writable, orphaned, tabId, leafId } =
      terminal as Record<string, unknown>
    const terminalId = text(handle)
    const pane = byPane.get(`${tabId}:${leafId}`)
    const agent = text(agentIdentity) ?? pane?.kind ?? (pane ? 'agent' : null)
    // A plain shell has no agent; a terminal Orca cannot write to cannot take a task.
    if (!terminalId || !agent || connected === false || writable === false || orphaned === true) {
      continue
    }
    const wsId = text(worktreeId)
    const workspaceName = pane?.workspaceName ?? (wsId ? workspaceNames.get(wsId) ?? null : null)
    terminalAgents.push({
      terminalId,
      kind: 'terminal',
      title: text(title) ?? pane?.name ?? agent,
      agent,
      workspaceId: wsId,
      ...(workspaceName ? { workspaceName } : {}),
      ...(environment ? { environment } : {})
    })
  }
  return [...chats, ...terminalAgents]
}

/** Every running agent. A paired server that cannot be reached is skipped and reported to `log`. */
export async function listAgents(
  cli: OrcaCli,
  log: (message: string) => void
): Promise<AgentOption[]> {
  const failure = (where: string) => (error: unknown) => {
    log(`could not list agents ${where}: ${error instanceof Error ? error.message : error}`)
    return [] as AgentOption[]
  }
  const environments = await listEnvironments(cli).catch((error: unknown) => {
    log(`could not list paired Orca servers: ${error instanceof Error ? error.message : error}`)
    return [] as Environment[]
  })
  const lists = await Promise.all([
    listRuntimeAgents(cli).catch(failure('on this Orca')),
    ...environments.map((environment) =>
      listRuntimeAgents(cli, environment).catch(failure(`on ${environment.name}`))
    )
  ])
  return lists.flat()
}

/** Submits `prompt` to a running native chat or terminal agent. */
export async function sendToAgent(
  cli: OrcaCli,
  target: { terminalId: string; environmentId?: string },
  prompt: string
): Promise<void> {
  if (isChatSession(target.terminalId)) {
    const args = ['agent', 'send', `--id=${target.terminalId}`, `--text=${prompt}`]
    if (target.environmentId) {
      args.push(`--environment=${target.environmentId}`)
    }
    await cli(args)
    return
  }
  const args = ['terminal', 'send', `--terminal=${target.terminalId}`]
  if (target.environmentId) {
    args.push(`--environment=${target.environmentId}`)
  }
  // One argument with `=`: a task that starts with `-` is still the text, not a flag.
  await cli([...args, `--text=${prompt}`, '--enter'])
}

/**
 * What the agents of one runtime are doing, by terminal handle or chat session id.
 */
async function runtimeAgentStates(cli: OrcaCli, environmentId?: string): Promise<Map<string, AgentState>> {
  const flag = environmentId ? [`--environment=${environmentId}`] : []
  const [chatListed, ps, terminals] = await Promise.all([
    cli(['agent', 'list', ...flag]).catch(() => null),
    cli(['worktree', 'ps', ...flag]),
    cli(['terminal', 'list', `--limit=${LIMIT}`, ...flag])
  ])
  const states = new Map<string, AgentState>()
  const rawChats = (chatListed as { agents?: unknown } | null)?.agents
  for (const item of Array.isArray(rawChats) ? rawChats : []) {
    if (!item || typeof item !== 'object') {
      continue
    }
    const { orcaSessionId, kind, state } = item as Record<string, unknown>
    const sessionId = text(orcaSessionId)
    const mapped = normalizeState(state)
    if (sessionId && kind === 'chat' && mapped) {
      states.set(`${environmentId ?? ''}|${CHAT_SESSION_PREFIX}${sessionId}`, mapped)
    }
  }
  const byPane = new Map<string, AgentState>()
  for (const worktree of ((ps as { worktrees?: unknown } | null)?.worktrees as unknown[] | undefined) ?? []) {
    for (const agent of ((worktree as { agents?: unknown } | null)?.agents as unknown[] | undefined) ?? []) {
      const { paneKey, state } = (agent ?? {}) as Record<string, unknown>
      const mapped = normalizeState(state)
      if (typeof paneKey === 'string' && mapped) {
        byPane.set(paneKey, mapped)
      }
    }
  }
  for (const terminal of ((terminals as { terminals?: unknown } | null)?.terminals as unknown[] | undefined) ?? []) {
    const { handle, tabId, leafId, agentIdentity } = (terminal ?? {}) as Record<string, unknown>
    if (typeof handle !== 'string') {
      continue
    }
    const state = byPane.get(`${tabId}:${leafId}`)
    // A terminal that still runs an agent Orca reports no state for is there, doing nothing new.
    if (state ?? (typeof agentIdentity === 'string' && agentIdentity)) {
      states.set(`${environmentId ?? ''}|${handle}`, state ?? 'waiting')
    }
  }
  return states
}

/**
 * The states of agents on the runtimes named ('' is this Orca), and which of those runtimes
 * answered. One that did not is left out of `reachable`, so its agents are not taken for gone.
 */
export async function agentStates(
  cli: OrcaCli,
  environmentIds: readonly string[],
  log: (message: string) => void
): Promise<{ states: Map<string, AgentState>; reachable: Set<string> }> {
  const states = new Map<string, AgentState>()
  const reachable = new Set<string>()
  await Promise.all(
    environmentIds.map(async (id) => {
      try {
        for (const [key, state] of await runtimeAgentStates(cli, id || undefined)) {
          states.set(key, state)
        }
        reachable.add(id)
      } catch (error) {
        log(`could not read agent states${id ? ` on ${id}` : ''}: ${error instanceof Error ? error.message : error}`)
      }
    })
  )
  return { states, reachable }
}

/** Finds a chat session id (`orca_session_id:...`) in a CLI launch response. */
export function sessionIn(answer: unknown): string | undefined {
  if (!answer || typeof answer !== 'object') {
    return undefined
  }
  for (const [key, value] of Object.entries(answer as Record<string, unknown>)) {
    if (key === 'orcaSessionId' && typeof value === 'string' && value) {
      return value.startsWith(CHAT_SESSION_PREFIX) ? value : `${CHAT_SESSION_PREFIX}${value}`
    }
    const nested = sessionIn(value)
    if (nested) {
      return nested
    }
  }
  return undefined
}

/** The terminal a CLI answer names, wherever in the answer it sits: a handle starts with `term_`. */
export function terminalIn(answer: unknown): string | undefined {
  if (typeof answer === 'string') {
    return /^term_[\w-]+$/.test(answer) ? answer : undefined
  }
  if (answer && typeof answer === 'object') {
    for (const value of Object.values(answer)) {
      const found = terminalIn(value)
      if (found) {
        return found
      }
    }
  }
  return undefined
}
