// Projects on paired Orca servers. Each paired server is its own Orca runtime with its own
// repositories and worktrees, which `workspace.list` does not cover, so they are read through
// the CLI (`--environment`).
import type { OrcaProject, OrcaWorkspace } from '../protocol.ts'
import type { OrcaCli } from './cli.ts'

interface Environment {
  id: string
  name: string
}

function records(value: unknown, key: string): Record<string, unknown>[] {
  const list = (value as Record<string, unknown> | null)?.[key]
  return Array.isArray(list)
    ? list.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    : []
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null
}

/** `refs/heads/fix-login` as `fix-login`. */
function branchName(ref: unknown): string | null {
  return text(ref)?.replace(/^refs\/heads\//, '') ?? null
}

export async function listEnvironments(cli: OrcaCli): Promise<Environment[]> {
  const environments: Environment[] = []
  for (const item of records(await cli(['environment', 'list']), 'environments')) {
    const id = text(item.id)
    if (id) {
      environments.push({ id, name: text(item.name) ?? id })
    }
  }
  return environments
}

/** One paired server's workspaces as selectable projects (one entry per workspace). */
export async function listEnvironmentProjects(
  cli: OrcaCli,
  environment: Environment
): Promise<OrcaProject[]> {
  const flag = `--environment=${environment.id}`
  const [repos, worktrees] = await Promise.all([
    cli(['repo', 'list', flag]),
    cli(['worktree', 'list', flag])
  ])
  const repoNames = new Map<string, string>()
  for (const repo of records(repos, 'repos')) {
    const id = text(repo.id)
    const name = text(repo.displayName)
    if (id && name) {
      repoNames.set(id, name)
    }
  }
  const active: { name: string; repoName: string | null; workspace: OrcaWorkspace }[] = []
  const counts = new Map<string, number>()
  for (const worktree of records(worktrees, 'worktrees')) {
    const id = text(worktree.id)
    if (!id || worktree.isArchived === true) {
      continue
    }
    const repoName = repoNames.get(text(worktree.repoId) ?? '') ?? null
    const displayName = text(worktree.displayName) ?? repoName ?? id
    counts.set(displayName, (counts.get(displayName) ?? 0) + 1)
    active.push({
      name: displayName,
      repoName,
      workspace: {
        id,
        kind: 'worktree',
        name: displayName,
        branch: branchName(worktree.branch),
        environment
      }
    })
  }
  const projects = new Map<string, OrcaProject>()
  for (const item of active) {
    const label =
      (counts.get(item.name) ?? 0) > 1 && item.repoName && item.repoName !== item.name
        ? `${item.name} (${item.repoName})`
        : item.name
    const existing = projects.get(label)
    if (existing) {
      existing.workspaces.push(item.workspace)
    } else {
      projects.set(label, { name: label, workspaces: [item.workspace] })
    }
  }
  return [...projects.values()]
}

/**
 * The projects of every paired server. A server that cannot be reached (asleep, tunnel down) is
 * skipped and reported to `log`, so the others and the local projects still show.
 */
export async function listRemoteProjects(
  cli: OrcaCli,
  log: (message: string) => void
): Promise<OrcaProject[]> {
  let environments: Environment[]
  try {
    environments = await listEnvironments(cli)
  } catch (error) {
    log(`could not list paired Orca servers: ${error instanceof Error ? error.message : error}`)
    return []
  }
  const perEnvironment = await Promise.all(
    environments.map((environment) =>
      listEnvironmentProjects(cli, environment).catch((error: unknown) => {
        log(
          `could not list projects on ${environment.name}: ${error instanceof Error ? error.message : error}`
        )
        return [] as OrcaProject[]
      })
    )
  )
  return perEnvironment.flat()
}

/** Projects with the same name, here and on a server, are one project with all their workspaces. */
export function mergeProjects(...lists: readonly OrcaProject[][]): OrcaProject[] {
  const merged = new Map<string, OrcaProject>()
  for (const project of lists.flat()) {
    const existing = merged.get(project.name)
    if (existing) {
      existing.workspaces.push(...project.workspaces)
    } else {
      merged.set(project.name, { name: project.name, workspaces: [...project.workspaces] })
    }
  }
  return [...merged.values()].sort((a, b) => a.name.localeCompare(b.name))
}
