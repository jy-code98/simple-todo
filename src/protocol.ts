// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
// Only the worker may list and open workspaces, launch agents and type into terminals, so the
// panel asks it to. The task list itself is not part of the contract: both sides read it from
// the plugin's storage (see core/types.ts).

export interface OrcaWorkspace {
  id: string
  kind: 'worktree' | 'folder'
  name: string
  branch: string | null
  /** The paired Orca server that owns it; absent for a workspace of this Orca. */
  environment?: { id: string; name: string }
}

/** Names a workspace to the worker: its id, and its paired server when it has one. */
export interface WorkspaceRef {
  workspaceId: string
  environmentId?: string
}

/** An Orca project: one repository with all its worktrees, or one folder. */
export interface OrcaProject {
  name: string
  workspaces: OrcaWorkspace[]
}

/** An agent running in a native chat or terminal, here or on a paired Orca server. */
export interface AgentOption {
  /** Terminal handle (`term_...`) or native chat session (`orca_session_id:...`). */
  terminalId: string
  /** `chat` for native chat sessions, `terminal` for PTY terminal agents. */
  kind?: 'chat' | 'terminal'
  /** The conversation or terminal title, which Orca sets to what the agent is working on. */
  title: string
  /** The agent's kind, such as `antigravity`, `codex`, or `claude`. */
  agent: string
  /** The workspace it runs in, when Orca names one. */
  workspaceId: string | null
  /** Orca's display name for the workspace, if reported by `agent list`. */
  workspaceName?: string
  /** Current state reported by Orca (e.g. `working`, `waiting`, `done`). */
  state?: string
  /** Last activity timestamp (ms), used to put recent chats first. */
  updatedAt?: number
  /** The paired Orca server that owns it; absent for an agent of this Orca. */
  environment?: { id: string; name: string }
}

/** Availability and sync state of the optional local `lark-cli` Feishu task integration. */
export interface FeishuSyncStatus {
  available: boolean
  enabled: boolean
  syncing: boolean
  lastSyncAt?: number
  lastError?: string
  reason?: 'not-installed' | 'not-logged-in' | 'missing-scope' | 'disabled' | 'error'
}

/** A request either worked or failed with a message fit to show the person. */
export type Outcome<T = object> = ({ ok: true } & T) | { ok: false; error: string }

declare module 'orca' {
  interface PluginRequests {
    /** Every Orca project, here and on paired Orca servers, sorted by name. */
    'projects.list': { output: Outcome<{ projects: OrcaProject[] }> }
    /** Shows a workspace in Orca, as clicking it in the sidebar does. */
    'workspace.open': { input: WorkspaceRef; output: Outcome }
    /** Every agent running in a terminal, here and on paired Orca servers. */
    'agents.list': { output: Outcome<{ agents: AgentOption[] }> }
    /** Submits a prompt to an agent that is already running. */
    'agent.send': {
      input: { terminalId: string; environmentId?: string; prompt: string }
      output: Outcome
    }
    /** Starts a new agent in a workspace with a prompt; answers its terminal when Orca names one. */
    'agent.launch': {
      input: WorkspaceRef & { agent: string; prompt: string }
      output: Outcome<{ terminalId?: string }>
    }
    /** Jumps to a bound agent: focuses its terminal pane, or opens the workspace holding a native chat. */
    'agent.focus': {
      input: { terminalId: string; environmentId?: string; workspaceId?: string; workspaceName?: string }
      output: Outcome<{ how: 'focused' | 'workspace'; workspaceName?: string }>
    }
    /** Current availability and last sync state for the optional local `lark-cli` integration. */
    'feishu.status': { output: FeishuSyncStatus }
    /** Runs a pull sync from Feishu tasks into Orca right now. */
    'feishu.sync': {
      output: Outcome<{ added: number; updated: number; completed: number; status: FeishuSyncStatus }>
    }
    /** Writes a Feishu-synced to-do's done/reopen transition back to Feishu. */
    'feishu.setDone': {
      input: { guid: string; done: boolean }
      output: Outcome<{ updatedAt?: number }>
    }
    /** Records deleted Feishu task guids so future pulls do not resurrect them. */
    'feishu.dismiss': {
      input: { guids: string[] }
      output: Outcome
    }
    /** The file agents append to-dos to. */
    'inbox.path': { output: { path: string } }
    /** Whether the quick-add shortcut was pressed while no panel was open to hear it. Asking clears it. */
    'compose.take': { output: { pending: boolean } }
  }
  interface PluginPanelEvents {
    /** The quick-add shortcut was pressed: open the form for a new to-do. */
    compose: Record<string, never>
    /** The worker's Feishu sync status changed (availability, syncing, last sync or error). */
    'feishu.status': FeishuSyncStatus
  }
}
