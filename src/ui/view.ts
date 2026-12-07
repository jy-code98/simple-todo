// The panel's markup, as pure functions from state to HTML strings. Nothing here touches the
// DOM, so every region is unit-tested in Node. Whatever comes from a task or from Orca is
// escaped; controls say what they do with `data-act` (a click) or `data-input` (a value), which
// src/ui/main.ts turns into state changes.
import { escapeHtml, renderMarkdown } from '../core/markdownHtml.ts'
import type { SlashCommand } from '../core/slash.ts'
import {
  bodyOf,
  composeTodoText,
  dayOf,
  dueLabel,
  dueStatus,
  headingOf,
  PRIORITY_LABELS,
  priorityOf,
  splitTodoContent,
  statusOf,
  tagsOf,
  taskProgress,
  titleOf,
  TODO_STATUS_LABELS
} from '../core/todos.ts'
import { DEFAULT_LIST, PRIORITIES, TODO_STATUSES, type AgentState, type Priority, type Todo, type TodoStatus } from '../core/types.ts'
import type { AgentOption } from '../protocol.ts'
import {
  agentKey,
  agentPlace,
  canSend,
  countsOf,
  currentList,
  DEFAULT_TITLE,
  DUE_FILTER_LABELS,
  DUE_FILTERS,
  filterProjects,
  groupedVisibleTodos,
  inView,
  isFiltered,
  listTodos,
  MAX_TITLE_LENGTH,
  NEW_AGENT,
  NO_PROJECT,
  projectChoices,
  SORT_LABELS,
  SORTS,
  splitAgentsFor,
  visibleTodos,
  workspaceKey,
  workspaceLabel,
  workspaceOptions,
  type SendState,
  type Sort,
  type TaskForm,
  type TodoGroupView,
  type UiState,
  type View
} from './state.ts'

const e = escapeHtml

// Icons, drawn in the outline style of Orca's own (24px grid, 2px round strokes).
const ICONS = {
  plus: '<path d="M5 12h14M12 5v14"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  filter: '<path d="M3 6h18M7 12h10M10 18h4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  circleCheck: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/>',
  grip: '<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  folder:
    '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  flag: '<path d="M5 21V4M5 4h11l-1.5 4L16 12H5"/>',
  agent:
    '<rect x="4" y="8" width="16" height="11" rx="2.5"/><path d="M12 8V4.5M9 13v1.5M15 13v1.5M2 13v2M22 13v2"/>',
  edit: '<path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17v3ZM14 7l3 3"/>',
  trash:
    '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V4h6v3"/>',
  undo: '<path d="M4 9h10a5 5 0 0 1 0 10H9M4 9l4-4M4 9l4 4"/>',
  external: '<path d="M14 5h5v5M19 5l-8 8M11 6H6a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-5"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
  tag: '<path d="M4 4h7l9 9-7 7-9-9Z"/><circle cx="8.5" cy="8.5" r="1"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 16V5M7 10l5-5 5 5M5 20h14"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a1 1 0 0 1 1-1h9"/>',
  move: '<path d="M4 12h14M13 7l5 5-5 5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/>',
  sync: '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>',
  feishu: '<path d="M21 4 3 10.5l6.5 2.5L19 6l-7 8.5 2.5 5.5L21 4Z"/>',
  branch:
    '<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="8" r="2.5"/><path d="M6 8.5v7M18 10.5c0 4-7 2.5-11.5 5.5"/>'
} as const

export type IconName = keyof typeof ICONS

export function icon(name: IconName, className = ''): string {
  return `<svg class="icon ${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`
}

function iconButton(act: string, name: IconName, label: string, extra = ''): string {
  return `<button class="icon-button" type="button" data-act="${act}" title="${e(label)}" aria-label="${e(label)}" ${extra}>${icon(name)}</button>`
}

/** "5m", "3h", "2d", then a date: short, like the ages in Orca's own lists. */
export function ageOf(createdAt: number, now: number): string {
  const minutes = Math.floor((now - createdAt) / 60_000)
  if (minutes < 1) {
    return 'now'
  }
  if (minutes < 60) {
    return `${minutes}m ago`
  }
  const hours = Math.floor(minutes / 60)
  if (hours < 24) {
    return `${hours}h ago`
  }
  const days = Math.floor(hours / 24)
  return days < 30 ? `${days}d ago` : new Date(createdAt).toLocaleDateString()
}

// --- header --------------------------------------------------------------------------------

/** One ticked or unticked line of the filter, like the agent list of the session history. */
function checkItem(act: string, value: string, label: string, on: boolean, lead = ''): string {
  return `<button class="menu-item check-item" type="button" role="menuitemcheckbox" aria-checked="${on}" data-act="${act}" data-value="${e(value)}">
    <span class="tick">${on ? icon('check') : ''}</span>${lead}<span class="grow truncate">${e(label)}</span>
  </button>`
}

function priorityDot(priority: Priority): string {
  return `<span class="dot priority-${priority}"></span>`
}

function filterGroup(title: string, group: string, allOn: boolean, noneOn: boolean, items: string): string {
  return `<div class="menu-head">
      <span class="menu-title">${title}</span>
      <button class="text-button" type="button" data-act="filter-all" data-value="${group}" ${allOn ? 'disabled' : ''}>Select all</button>
      <button class="text-button" type="button" data-act="filter-none" data-value="${group}" ${noneOn ? 'disabled' : ''}>Clear</button>
    </div>${items}`
}

export function filterPopover(state: UiState): string {
  const { hiddenProjects, hiddenPriorities } = state.prefs
  const todos = listTodos(state)
  const projects = filterProjects(todos)
  const shownProjects = projects.filter((name) => !hiddenProjects.includes(name))
  const projectGroup =
    projects.length === 0
      ? ''
      : filterGroup(
          'Projects',
          'projects',
          shownProjects.length === projects.length,
          shownProjects.length === 0,
          projects
            .map((name) =>
              checkItem(
                'filter-project',
                name,
                name === NO_PROJECT ? 'No project' : name,
                !hiddenProjects.includes(name),
                icon('folder', 'lead')
              )
            )
            .join('')
        ) + '<div class="menu-rule"></div>'
  const priorityGroup = filterGroup(
    'Priority',
    'priorities',
    hiddenPriorities.length === 0,
    hiddenPriorities.length === PRIORITIES.length,
    PRIORITIES.map((priority) =>
      checkItem(
        'filter-priority',
        priority,
        PRIORITY_LABELS[priority],
        !hiddenPriorities.includes(priority),
        priorityDot(priority)
      )
    ).join('')
  )
  // Tags work the other way round: nothing ticked shows everything, a tick narrows to that tag.
  const tags = tagsOf(todos)
  const wanted = state.prefs.tags.map((tag) => tag.toLowerCase())
  const tagGroup =
    tags.length === 0
      ? ''
      : `<div class="menu-rule"></div><div class="menu-head"><span class="menu-title">Tags</span>
          <button class="text-button" type="button" data-act="filter-tags-clear" ${wanted.length === 0 ? 'disabled' : ''}>Clear</button></div>${tags
            .map((tag) =>
              checkItem('filter-tag', tag, `#${tag}`, wanted.includes(tag.toLowerCase()), icon('tag', 'lead'))
            )
            .join('')}`
  const dueGroup = `<div class="menu-rule"></div><div class="menu-head"><span class="menu-title">Due</span></div>${DUE_FILTERS.map(
    (due) =>
      `<button class="menu-item check-item" type="button" role="menuitemradio" aria-checked="${state.prefs.due === due}" data-act="filter-due" data-value="${due}"><span class="tick">${state.prefs.due === due ? icon('check') : ''}</span>${icon('calendar', 'lead')}<span class="grow">${DUE_FILTER_LABELS[due]}</span></button>`
  ).join('')}`
  return `<div class="popover filter-popover" role="menu">${projectGroup}${priorityGroup}${tagGroup}${dueGroup}</div>`
}

/** The tools menu behind the title: export, import and agent instructions. */
export function listsPopover(_state: UiState): string {
  const item = (act: string, name: IconName, label: string, className = '') =>
    `<button class="menu-item ${className}" type="button" role="menuitem" data-act="${act}">${icon(name, 'lead')}<span class="grow">${label}</span></button>`
  return `<div class="popover lists-popover" role="menu">
    ${item('export-markdown', 'download', 'Export as Markdown')}
    ${item('export-json', 'download', 'Export a backup (JSON)')}
    ${item('import', 'upload', 'Import a file…')}
    ${item('copy-inbox', 'copy', 'Copy instructions for agents')}
  </div>`
}

export function header(state: UiState, now: number): string {
  const counts = countsOf(listTodos(state), dayOf(now))
  const subtitle = [
    `${counts.open} open`,
    counts.urgent > 0 ? `${counts.urgent} urgent` : '',
    counts.overdue > 0 ? `<span class="overdue">${counts.overdue} overdue</span>` : ''
  ]
    .filter(Boolean)
    .join(' · ')
  const filtered = isFiltered(state)
  const filterOpen = state.popover === 'filter'
  const listsOpen = state.popover === 'lists'
  const feishu = state.feishu
  const feishuSyncBtn =
    feishu?.available && feishu.enabled
      ? (() => {
          const title = feishu.syncing
            ? '正在同步飞书任务…'
            : feishu.lastError
              ? `飞书同步出错：${feishu.lastError}（点击重试）`
              : feishu.lastSyncAt !== undefined
                ? `同步飞书任务（上次同步：${ageOf(feishu.lastSyncAt, now)}）`
                : '同步飞书任务'
          const classes = ['icon-button', 'feishu-sync-btn', feishu.syncing ? 'syncing' : '', feishu.lastError ? 'has-error' : '']
            .filter(Boolean)
            .join(' ')
          return `<button class="${classes}" type="button" data-act="feishu-sync" title="${e(title)}" aria-label="${e(title)}" ${feishu.syncing ? 'disabled' : ''}>${icon('sync')}</button>`
        })()
      : ''
  return `<div class="header">
    <div class="grow">
      <div class="title-row anchor">
        <button class="title" type="button" data-act="lists-toggle" aria-expanded="${listsOpen}" title="Export, import and agent instructions"><span class="truncate">${DEFAULT_TITLE}</span>${icon('chevron', 'title-caret')}</button>
        ${listsOpen ? listsPopover(state) : ''}
      </div>
      <div class="subtitle">${subtitle}</div>
    </div>
    ${feishuSyncBtn}
    ${iconButton('search-toggle', 'search', state.searching ? 'Close search' : 'Search', `aria-expanded="${state.searching}"`)}
    <div class="anchor">
      ${iconButton('filter-toggle', 'filter', filtered ? 'Filter (active)' : 'Filter', `aria-expanded="${filterOpen}" ${filtered ? 'data-on="true"' : ''}`)}
      ${filterOpen ? filterPopover(state) : ''}
    </div>
    ${iconButton('add-toggle', state.adding ? 'close' : 'plus', state.adding ? 'Close' : 'New to-do')}
  </div>`
}

// --- the summary line: which to-dos, how many, in what order --------------------------------

const VIEW_LABELS: Record<View, string> = { open: 'Open', done: 'Done', all: 'All', archived: 'Archived' }

export function summary(state: UiState, now: number): string {
  const today = dayOf(now)
  const shown = visibleTodos(state, today)
  const archived = state.prefs.view === 'archived'
  const doneShown = archived ? 0 : shown.filter((todo) => todo.done).length
  const sortOpen = state.popover === 'sort'
  const sortItem = (sort: Sort) =>
    `<button class="menu-item check-item" type="button" role="menuitemradio" aria-checked="${state.prefs.sort === sort}" data-act="sort" data-value="${sort}"><span class="tick">${state.prefs.sort === sort ? icon('check') : ''}</span><span class="grow">${SORT_LABELS[sort]}</span></button>`
  const clear = state.confirmClear
    ? `<span class="confirm">Delete ${doneShown} done?
        <button class="text-button" type="button" data-act="clear-no">Keep</button>
        <button class="text-button danger" type="button" data-act="clear-yes">Delete</button></span>`
    : doneShown > 0
      ? `<button class="text-button" type="button" data-act="archive-done" title="Put the done to-dos listed here away">Archive done</button><button class="text-button" type="button" data-act="clear-ask">Clear done</button>`
      : ''
  const counts = countsOf(listTodos(state), today)
  const viewOpen = state.popover === 'view'
  const viewItem = (view: View, count: number) =>
    `<button class="menu-item check-item" type="button" role="menuitemradio" aria-checked="${state.prefs.view === view}" data-act="tab" data-value="${view}"><span class="tick">${state.prefs.view === view ? icon('check') : ''}</span><span class="grow">${VIEW_LABELS[view]}</span><span class="count">${count}</span></button>`
  return `<div class="summary">
    <div class="anchor">
      <button class="view-button" type="button" data-act="view-toggle" aria-expanded="${viewOpen}" aria-label="Show ${VIEW_LABELS[state.prefs.view]} to-dos, ${shown.length} listed">${VIEW_LABELS[state.prefs.view]}<span class="count">${shown.length}</span>${icon('chevron')}</button>
      ${viewOpen ? `<div class="popover view-popover" role="menu">${viewItem('open', counts.open)}${viewItem('done', counts.done)}${viewItem('all', counts.open + counts.done)}<div class="menu-rule"></div>${viewItem('archived', counts.archived)}</div>` : ''}
    </div>
    <span class="grow"></span>
    ${clear}
    <div class="anchor">
      <button class="text-button sort-button" type="button" data-act="sort-toggle" aria-expanded="${sortOpen}">${SORT_LABELS[state.prefs.sort]}${icon('chevron')}</button>
      ${sortOpen ? `<div class="popover sort-popover" role="menu">${SORTS.map(sortItem).join('')}</div>` : ''}
    </div>
  </div>`
}

// --- the task form -------------------------------------------------------------------------

function option(value: string, label: string, selected: boolean): string {
  return `<option value="${e(value)}" ${selected ? 'selected' : ''}>${e(label)}</option>`
}

/** Values of the project select. Real names are prefixed so none can collide with a keyword. */
const OTHER = 'other'
const NO_CHOICE = 'none'
export const PROJECT_PREFIX = 'p:'

const TITLE_PLACEHOLDER = '标题（必填），例如：排查新架构结算逻辑'
const BODY_PLACEHOLDER = '正文 / 给 Agent 的执行说明（选填，支持 Markdown，输入 / 调出格式菜单）'

/** The inputs of a task, shared by the new-task form and the editor. `scope` keeps their controls apart. */
export function taskForm(state: UiState, form: TaskForm, scope: 'add' | 'edit'): string {
  const choices = projectChoices(state)
  // A stored project that no longer exists anywhere still shows, as itself.
  const names = form.project && !choices.includes(form.project) ? [...choices, form.project] : choices
  const ready = form.title.trim().length > 0 || form.text.trim().length > 0
  const previewSource = form.title.trim() ? composeTodoText(`# ${form.title.trim()}`, form.text) : form.text
  const hasExtraValues = Boolean(form.tags.trim()) || form.status !== 'todo'
  const showMore = form.showMore === true || hasExtraValues
  const body = form.preview
    ? `<div class="preview md">${previewSource.trim() ? renderMarkdown(previewSource, { readOnly: true }) : '<span class="muted">Nothing to preview.</span>'}</div>`
    : `<input class="field todo-title-input" data-input="todoTitle" data-scope="${scope}" placeholder="${TITLE_PLACEHOLDER}" aria-label="${scope === 'add' ? 'New to-do title' : 'Edit to-do title'}" autocomplete="off" value="${e(form.title)}">
       <textarea class="field textarea" rows="${scope === 'add' ? 4 : 3}" data-input="text" data-scope="${scope}" placeholder="${BODY_PLACEHOLDER}" aria-label="${scope === 'add' ? 'New to-do body' : 'Edit to-do body'}">${e(form.text)}</textarea>`
  const moreRow = showMore
    ? `<div class="form-row">
        <label class="select-wrap grow"><span class="status-dot status-${form.status}"></span>
          <select class="field select" data-input="status" data-scope="${scope}" aria-label="Status">
            ${TODO_STATUSES.map((s) => option(s, TODO_STATUS_LABELS[s], form.status === s)).join('')}
          </select>${icon('chevron', 'caret')}
        </label>
        <label class="input-wrap grow">${icon('tag', 'lead')}
          <input class="field" data-input="tags" data-scope="${scope}" placeholder="Tags, e.g. bug, idea" aria-label="Tags" autocomplete="off" spellcheck="false" value="${e(form.tags)}">
        </label>
      </div>`
    : ''
  const moreToggle = hasExtraValues
    ? ''
    : `<button class="text-button form-more-toggle" type="button" data-act="form-more" data-scope="${scope}">${showMore ? '收起更多属性' : '+ 更多属性（状态 / 标签）'}</button>`
  return `<div class="form" data-scope="${scope}">
    ${body}
    <div class="form-row">
      <label class="select-wrap grow">${icon('folder', 'lead')}
        <select class="field select" data-input="project" data-scope="${scope}" aria-label="Project">
          ${option(NO_CHOICE, 'No project', !form.custom && form.project === NO_PROJECT)}
          ${names.map((name) => option(PROJECT_PREFIX + name, name, !form.custom && form.project === name)).join('')}
          ${option(OTHER, 'Other name…', form.custom)}
        </select>${icon('chevron', 'caret')}
      </label>
      <label class="select-wrap grow">${priorityDot(form.priority)}
        <select class="field select" data-input="priority" data-scope="${scope}" aria-label="Priority">
          ${(['none', 'urgent', 'high', 'medium', 'low'] as Priority[]).map((p) => option(p, PRIORITY_LABELS[p], form.priority === p)).join('')}
        </select>${icon('chevron', 'caret')}
      </label>
      <label class="input-wrap date-wrap">${icon('calendar', 'lead')}
        <input class="field date${form.due ? '' : ' unset'}" type="date" data-input="due" data-scope="${scope}" aria-label="Due day" value="${e(form.due)}">
      </label>
    </div>
    ${form.custom ? `<input class="field" data-input="customProject" data-scope="${scope}" placeholder="New project name, e.g. website" maxlength="60" aria-label="Project name" value="${e(form.customProject)}">` : ''}
    ${moreRow}
    ${moreToggle}
    <div class="form-actions">
      <button class="text-button" type="button" data-act="form-preview" data-scope="${scope}">${form.preview ? 'Write' : 'Preview'}</button>
      <span class="grow"></span>
      <span class="hint">⌘↵</span>
      <button class="button ghost" type="button" data-act="form-cancel" data-scope="${scope}">Cancel</button>
      <button class="button primary" type="button" data-act="form-submit" data-scope="${scope}" ${ready ? '' : 'disabled'}>${scope === 'add' ? 'Add' : 'Save'}</button>
    </div>
  </div>`
}

/** The "/" menu of the task editor: the commands the typed query finds, one of them current. */
export function slashMenu(commands: readonly SlashCommand[], active: number): string {
  if (commands.length === 0) {
    return `<div class="slash-empty">No match</div>`
  }
  return commands
    .map(
      (command, index) =>
        `<button class="menu-item slash-item" type="button" role="option" aria-selected="${index === active}" data-slash="${index}"><span class="glyph">${e(command.glyph)}</span><span class="grow">${e(command.label)}</span><span class="slash-hint">${e(command.hint)}</span></button>`
    )
    .join('')
}

/** The value the project select reports for "Other name…". */
export const OTHER_PROJECT = OTHER

export function composer(state: UiState): string {
  if (!state.adding) {
    return ''
  }
  const sheetTitle = state.draft.project ? `新建待办 · ${e(state.draft.project)}` : '新建待办'
  return `<div class="composer-backdrop" data-act="form-cancel" data-scope="add" aria-hidden="true"></div>
    <div class="composer composer-sheet" role="dialog" aria-label="新建待办">
      <div class="composer-sheet-head">
        <span class="composer-sheet-title truncate">${sheetTitle}</span>
        ${iconButton('form-cancel', 'close', 'Close', 'data-scope="add"')}
      </div>
      ${taskForm(state, state.draft, 'add')}
    </div>`
}

// --- task rows -----------------------------------------------------------------------------

function menu(state: UiState, todo: Todo): string {
  const jumpable = state.projects.some((project) => project.name === todo.project)
  const item = (act: string, name: IconName, label: string, className = '') =>
    `<button class="menu-item ${className}" type="button" role="menuitem" data-act="${act}" data-id="${e(todo.id)}">${icon(name, 'lead')}<span class="grow">${label}</span></button>`
  if (todo.archivedAt !== undefined) {
    return `<div class="popover row-popover" role="menu">
      ${item('restore', 'undo', 'Restore')}
      <div class="menu-rule"></div>
      ${item('delete', 'trash', 'Delete', 'danger')}
    </div>`
  }
  return `<div class="popover row-popover" role="menu">
    ${item('send', 'agent', todo.agent ? '更换 Agent' : '关联 / 执行 Agent')}
    ${todo.agent ? item('unbind-agent', 'close', '解除绑定 Agent') : ''}
    ${item('edit', 'edit', 'Edit')}
    ${jumpable ? item('jump', 'external', 'Open project') : ''}
    <div class="menu-rule"></div>
    ${item('move-up', 'up', 'Move up')}
    ${item('move-down', 'down', 'Move down')}
    <div class="menu-rule"></div>
    ${item('archive', 'archive', 'Archive')}
    ${item('delete', 'trash', 'Delete', 'danger')}
  </div>`
}

/** Where a task can go: every list but its own. */
function moveSection(state: UiState, todo: Todo): string {
  const own = todo.list ?? DEFAULT_LIST
  return `<div class="section">
    <div class="section-title">Move to list</div>
    <div class="choices">${state.prefs.lists
      .filter((list) => list.id !== own)
      .map(
        (list) =>
          `<button class="choice" type="button" data-act="move-to" data-id="${e(todo.id)}" data-value="${e(list.id)}">${icon('list', 'lead')}<span class="grow truncate">${e(list.title)}</span></button>`
      )
      .join('')}</div>
  </div>`
}

function sessionBindRow(state: UiState, todo: Todo, agent: AgentOption, boundKey: string | null): string {
  const key = agentKey(agent)
  const isBound = boundKey === key
  return `<button class="session-row${isBound ? ' is-bound' : ''}" type="button" data-act="bind-session" data-id="${e(todo.id)}" data-value="${e(key)}">
    <span class="grow"><span class="choice-title truncate">${e(agent.title)}</span><span class="choice-detail truncate">${e(agentPlace(state.projects, agent))}</span></span>
    <span class="hover-cue">${isBound ? '当前已绑定' : '点击绑定'}</span>
  </button>`
}

function sendSection(state: UiState, todo: Todo, send: SendState, agentKinds: readonly { value: string; label: string }[]): string {
  if (send.agents === null) {
    return `<div class="section"><div class="muted loading">Looking for agents…</div></div>`
  }
  const boundKey = todo.agent ? `${todo.agent.environmentId ?? ''}|${todo.agent.terminalId}` : null
  const workspaces = workspaceOptions(state.projects)

  // Mode 1 (default): one-click bind to an existing session, or enter the launch sub-view.
  if (send.mode === 'pick') {
    const { matched, others } = splitAgentsFor(state.projects, send.agents, todo)
    const scoped = Boolean(todo.project) && matched.length > 0 && others.length > 0
    const visibleAgents = scoped && !send.showAll ? matched : send.agents
    const toggleOthers = scoped
      ? `<button class="text-button" type="button" data-act="send-toggle-all">${
          send.showAll ? `仅看 ${e(todo.project ?? '')}` : `其他工作区 (${others.length})`
        }</button>`
      : ''
    const unbindBtn = todo.agent
      ? `<button class="text-button danger" type="button" data-act="unbind-agent" data-id="${e(todo.id)}">解除绑定</button>`
      : ''
    const headTitle =
      scoped && !send.showAll
        ? `点选已有会话绑定（${e(todo.project ?? '')}）`
        : '点选已有会话直接绑定'
    const selectedWsLabel = workspaces.find((w) => w.value === send.workspace)?.label ?? todo.project ?? '选定工作区'
    const listHtml =
      visibleAgents.length > 0
        ? `<div class="choices">${visibleAgents.map((agent) => sessionBindRow(state, todo, agent, boundKey)).join('')}</div>`
        : `<div class="muted">当前没有在运行的会话，可以直接新开一个 Agent 执行。</div>`
    return `<div class="section">
      <div class="section-head">
        <div class="section-title">${headTitle}</div>
        <div class="section-head-actions">${toggleOthers}${unbindBtn}</div>
      </div>
      ${listHtml}
      <div class="picker-divider"></div>
      <button class="launch-entry" type="button" data-act="enter-launch">
        ${icon('agent', 'lead')}
        <span class="grow">
          <span class="choice-title">新开 Agent 执行</span>
          <span class="choice-detail truncate">带着这条待办内容在「${e(selectedWsLabel)}」起新会话</span>
        </span>
        <span class="launch-arrow">→</span>
      </button>
    </div>`
  }

  // Mode 2: launch a new agent with the to-do's title + body.
  const heading = headingOf(todo)
  const missingBody = bodyOf(todo).trim().length === 0
  const draftBody = (send.bodyDraft ?? '').trim()
  const targetReady = canSend(state.projects, send)
  const canLaunch = targetReady && (!missingBody || draftBody.length > 0)
  const launchFields =
    workspaces.length === 0
      ? `<div class="muted">Orca listed no workspace to start an agent in.</div>`
      : `<div class="form-row">
          <label class="select-wrap grow">${icon('agent', 'lead')}
            <select class="field select" data-input="send-agent" aria-label="Agent">
              ${agentKinds.map((kind) => option(kind.value, kind.label, state.prefs.agentKind === kind.value)).join('')}
            </select>${icon('chevron', 'caret')}
          </label>
          <label class="select-wrap grow">${icon('folder', 'lead')}
            <select class="field select" data-input="send-workspace" aria-label="Workspace">
              ${workspaces.map((w) => option(w.value, w.label, send.workspace === w.value)).join('')}
            </select>${icon('chevron', 'caret')}
          </label>
        </div>`
  const promptBlock = missingBody
    ? `<div class="missing-body-box">
        <div class="missing-body-notice">正文为空，建议补充背景或执行要求后再启动新 Agent。</div>
        <textarea class="field textarea send-body-input" rows="3" data-input="send-body" placeholder="补充正文说明（启动时会自动保存到这条待办）" aria-label="Supplement to-do body">${e(send.bodyDraft ?? '')}</textarea>
      </div>`
    : `<div class="prompt-preview">将发送：# ${e(heading)} + 正文内容</div>`
  const launchTitleOnlyBtn =
    missingBody && !draftBody
      ? `<button class="button ghost" type="button" data-act="send-title-only" data-id="${e(todo.id)}" ${targetReady ? '' : 'disabled'}>仍按标题启动</button>`
      : ''
  const primaryLabel = send.busy ? 'Starting…' : missingBody && draftBody ? '保存并启动' : '启动执行'
  return `<div class="section">
    <div class="section-head">
      <button class="text-button" type="button" data-act="back-pick">← 返回选已有会话</button>
      <div class="section-title">新开 Agent 执行</div>
    </div>
    ${launchFields}
    ${promptBlock}
    <div class="form-actions">
      <button class="button ghost" type="button" data-act="row-close">Cancel</button>
      <span class="grow"></span>
      ${launchTitleOnlyBtn}
      <button class="button primary" type="button" data-act="send-submit" data-id="${e(todo.id)}" ${canLaunch ? '' : 'disabled'}>${primaryLabel}</button>
    </div>
  </div>`
}

function jumpSection(state: UiState, todo: Todo): string {
  const project = state.projects.find((candidate) => candidate.name === todo.project)
  if (!project) {
    return ''
  }
  return `<div class="section">
    <div class="section-title">Open a workspace of ${e(project.name)}</div>
    <div class="choices">${project.workspaces
      .map(
        (workspace) =>
          `<button class="choice" type="button" data-act="open-workspace" data-value="${e(workspaceKey(workspace))}">${icon(workspace.kind === 'worktree' ? 'branch' : 'folder', 'lead')}<span class="grow truncate">${e(workspaceLabel(workspace))}</span></button>`
      )
      .join('')}</div>
  </div>`
}

function deleteSection(todo: Todo): string {
  return `<div class="section confirm-row">
    <span class="grow">Delete this to-do?</span>
    <button class="button ghost" type="button" data-act="row-close">Keep</button>
    <button class="button danger" type="button" data-act="delete-yes" data-id="${e(todo.id)}">Delete</button>
  </div>`
}

const AGENT_STATE_LABELS: Record<AgentState, string> = {
  working: 'working',
  blocked: 'needs you',
  waiting: 'waiting',
  done: 'finished',
  gone: 'closed'
}

/** A to-do body longer than two preview lines is folded until opened. */
const FOLD_LINES = 2
const FOLD_CHARS = 90

export function isLong(text: string): boolean {
  return text.split('\n').length > FOLD_LINES || text.length > FOLD_CHARS
}

function statusPopover(todo: Todo, current: TodoStatus): string {
  return `<div class="popover status-popover" role="menu">${TODO_STATUSES.map(
    (s) =>
      `<button class="menu-item check-item" type="button" role="menuitemradio" aria-checked="${current === s}" data-act="set-status" data-id="${e(todo.id)}" data-value="${s}"><span class="tick">${current === s ? icon('check') : ''}</span><span class="status-dot status-${s}"></span><span class="grow">${TODO_STATUS_LABELS[s]}</span></button>`
  ).join('')}</div>`
}

export function row(
  state: UiState,
  todo: Todo,
  now: number,
  agentKinds: readonly { value: string; label: string }[]
): string {
  const action = state.row?.id === todo.id ? state.row : null
  if (action?.kind === 'edit') {
    return `<li class="row editing priority-${priorityOf(todo)}" data-id="${e(todo.id)}">${taskForm(state, action.form, 'edit')}</li>`
  }
  const today = dayOf(now)
  const title = titleOf(todo)
  const { title: heading, body } = splitTodoContent(todo)
  const status = statusOf(todo)
  const priority = priorityOf(todo)
  const archived = todo.archivedAt !== undefined
  const progress = taskProgress(todo.text)
  const due = todo.due && !todo.done ? dueStatus(todo.due, today) : null
  const agent = todo.agent
  // While an agent is still on it, say what the agent is doing; once it is gone, only that it was sent.
  const agentState = agent?.state && !(agent.state === 'done' && !agent.started) ? agent.state : null
  const metaLeft = [
    agent
      ? `<button class="agent-jump-pill${agentState ? ` agent-${agentState}` : ''}" type="button" data-act="agent-jump" data-id="${e(todo.id)}" title="${e(agent.workspaceName ? `点击跳转到 ${agent.workspaceName} · ${agent.title}` : `点击跳转到 ${agent.title}`)}">${icon('agent')}<span class="truncate">${e(agent.title)}</span>${agentState ? `<span class="agent-state">${AGENT_STATE_LABELS[agentState]}</span>` : ''}${icon('external', 'jump-arrow')}</button>`
      : archived || todo.done
        ? ''
        : `<button class="agent-slot-btn${action?.kind === 'send' ? ' open' : ''}" type="button" data-act="send" data-id="${e(todo.id)}" title="关联已有 Agent 或新开 Agent 执行">${icon('agent')}<span>+ Agent</span></button>`,
    priority === 'none'
      ? ''
      : `<span class="meta-item priority-text priority-${priority}">${icon('flag')}${PRIORITY_LABELS[priority]}</span>`,
    todo.due
      ? `<span class="meta-item due${due ? ` due-${due}` : ''}">${icon('calendar')}${todo.done ? e(todo.due) : dueLabel(todo.due, today)}</span>`
      : '',
    progress.total > 0
      ? `<span class="meta-item progress" title="${progress.done} of ${progress.total} done"><span class="bar"><span style="width:${Math.round((progress.done / progress.total) * 100)}%"></span></span>${progress.done}/${progress.total}</span>`
      : '',
    ...(todo.tags ?? []).map((tag) => `<button class="chip" type="button" data-act="tag" data-value="${e(tag)}" title="Show only #${e(tag)}">#${e(tag)}</button>`),
    todo.origin === 'agent' ? `<span class="meta-item" title="Added through the agent inbox">${icon('agent')}from an agent</span>` : ''
  ].join('')
  const metaRight = todo.feishu
    ? todo.feishu.url
      ? `<button class="feishu-link-btn" type="button" data-act="link" data-href="${e(todo.feishu.url)}" title="在飞书中打开原任务">${icon('feishu')}<span>飞书</span>${icon('external', 'jump-arrow')}</button>`
      : `<span class="feishu-link-btn static" title="同步自飞书任务">${icon('feishu')}<span>飞书</span></span>`
    : ''
  const metaHtml =
    metaLeft || metaRight
      ? `<div class="meta">${metaLeft ? `<div class="meta-left">${metaLeft}</div>` : ''}${metaRight ? `<div class="meta-right">${metaRight}</div>` : ''}</div>`
      : ''
  const below =
    action?.kind === 'send'
      ? sendSection(state, todo, action.send, agentKinds)
      : action?.kind === 'jump'
        ? jumpSection(state, todo)
        : action?.kind === 'move'
          ? moveSection(state, todo)
          : action?.kind === 'delete'
            ? deleteSection(todo)
            : ''
  const hasBody = body.length > 0
  const long = hasBody && isLong(body)
  const folded = long && !state.expanded.includes(todo.id)
  const statusBadge = archived
    ? `<span class="status-pill status-archived"><span class="status-dot"></span>已归档</span>`
    : `<span class="anchor status-anchor"><button class="status-pill status-${status}" type="button" data-act="status-menu" data-id="${e(todo.id)}" aria-expanded="${action?.kind === 'status'}" title="点击切换状态"><span class="status-dot status-${status}"></span>${TODO_STATUS_LABELS[status]}</button>${action?.kind === 'status' ? statusPopover(todo, status) : ''}</span>`
  const headingHtml = heading ? renderMarkdown(heading, { readOnly: true }) : ''
  const bodyHtml = hasBody
    ? `<div class="md body-preview${folded ? ' folded' : ''}">${renderMarkdown(body, { boxId: todo.id, readOnly: archived })}</div>${long ? `<button class="text-button fold-toggle" type="button" data-act="fold" data-id="${e(todo.id)}">${folded ? 'Show more' : 'Show less'}</button>` : ''}`
    : ''
  const classes = ['row', `priority-${priority}`, `status-${status}`, todo.done ? 'done' : '', archived ? 'archived' : '', action ? 'active' : '']
    .filter(Boolean)
    .join(' ')
  return `<li class="${classes}" data-id="${e(todo.id)}" title="${e(`创建于 ${ageOf(todo.createdAt, now)}`)}">
    ${archived ? '<span class="grip-space"></span>' : `<span class="grip" draggable="true" role="button" tabindex="0" data-drag="${e(todo.id)}" title="Drag to re-order (or focus and press ↑ ↓)" aria-label="Re-order &quot;${e(title)}&quot;: drag, or press the up and down arrow keys">${icon('grip')}</span>`}
    <div class="row-main">
      <div class="row-head">
        ${statusBadge}
        <div class="todo-title md">${headingHtml}</div>
      </div>
      ${bodyHtml}
    </div>
    <div class="row-actions anchor">
      ${archived ? '' : iconButton('done', todo.done ? 'undo' : 'check', `${todo.done ? 'Reopen' : 'Mark done'} "${title}"`, `data-id="${e(todo.id)}"`)}
      ${iconButton('menu', 'more', `Actions for "${title}"`, `data-id="${e(todo.id)}" aria-expanded="${action?.kind === 'menu'}"`)}
      ${action?.kind === 'menu' ? menu(state, todo) : ''}
    </div>
    ${metaHtml}
    ${below}
  </li>`
}

const EMPTY: Record<View, { title: string; detail: string }> = {
  open: { title: 'All done', detail: 'Nothing is open.' },
  done: { title: 'Nothing done yet', detail: 'To-dos you finish are listed here.' },
  all: { title: 'No to-dos', detail: 'Press + to add one.' },
  archived: { title: 'Nothing archived', detail: 'Done to-dos you put away are kept here.' }
}

function groupStats(group: TodoGroupView, view: View): string {
  if (view === 'all') {
    return `${group.doneCount}/${group.todos.length} 已完成`
  }
  if (view === 'open') {
    return [
      group.doingCount > 0 ? `${group.doingCount} 进行中` : '',
      group.todoCount > 0 ? `${group.todoCount} 待办` : ''
    ]
      .filter(Boolean)
      .join(' · ')
  }
  return `${group.todos.length}`
}

function renderGroup(
  state: UiState,
  group: TodoGroupView,
  now: number,
  agentKinds: readonly { value: string; label: string }[]
): string {
  const collapsed = state.prefs.collapsedGroups.includes(group.key)
  const orcaProject = group.isUngrouped ? undefined : state.projects.find((p) => p.name === group.key)
  const firstWorkspace = orcaProject?.workspaces[0]
  const openBtn = firstWorkspace
    ? iconButton('group-open', 'external', `Open workspace "${group.name}"`, `data-value="${e(workspaceKey(firstWorkspace))}"`)
    : ''
  const addBtn =
    state.prefs.view === 'archived'
      ? ''
      : iconButton('group-add', 'plus', `New to-do in "${group.name}"`, `data-value="${e(group.key)}"`)
  const stats = groupStats(group, state.prefs.view)
  return `<section class="todo-group${collapsed ? ' collapsed' : ''}" data-group="${e(group.key)}">
    <div class="group-header">
      <button class="group-toggle" type="button" data-act="group-toggle" data-value="${e(group.key)}" aria-expanded="${!collapsed}">
        ${icon('chevron', 'group-caret')}
        ${icon(group.isUngrouped ? 'list' : 'folder', 'group-icon')}
        <span class="group-name truncate">${e(group.name)}</span>
        <span class="group-stats">${e(stats)}</span>
      </button>
      <div class="group-actions">
        ${addBtn}
        ${openBtn}
      </div>
    </div>
    ${collapsed ? '' : `<ul class="rows">${group.todos.map((todo) => row(state, todo, now, agentKinds)).join('')}</ul>`}
  </section>`
}

export function list(
  state: UiState,
  now: number,
  agentKinds: readonly { value: string; label: string }[]
): string {
  const groups = groupedVisibleTodos(state, dayOf(now))
  if (groups.length > 0) {
    return `<div class="todo-groups">${groups.map((group) => renderGroup(state, group, now, agentKinds)).join('')}</div>`
  }
  const narrowed = inView(state).length > 0
  const nothing = listTodos(state).filter((todo) => todo.archivedAt === undefined).length === 0
  const empty = narrowed ? null : nothing && state.prefs.view !== 'archived' ? EMPTY.all : EMPTY[state.prefs.view]
  return `<div class="empty">
    ${icon(empty ? 'circleCheck' : 'search', 'empty-icon')}
    <div class="empty-title">${empty ? empty.title : 'No match'}</div>
    <div class="empty-detail">${empty ? empty.detail : 'No to-do matches the search and filters.'}</div>
  </div>`
}

export function toast(state: UiState): string {
  if (!state.toast) {
    return ''
  }
  const undo = state.toast.undo ? `<button class="text-button toast-undo" type="button" data-act="undo">Undo</button>` : ''
  return `<div class="toast ${state.toast.tone}" role="status"><span class="grow">${e(state.toast.text)}</span>${undo}${iconButton('toast-close', 'close', 'Dismiss')}</div>`
}
