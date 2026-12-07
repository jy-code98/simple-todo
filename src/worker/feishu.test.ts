import { assert, test } from 'orca/testing'
import { FEISHU_GROUP, type Todo } from '../core/types.ts'
import {
  checkFeishuAuth,
  fetchOpenFeishuTasks,
  mergeFeishuTasks,
  missingOpenFeishuGuids,
  parseLarkOutput,
  parseRemoteTask,
  setFeishuTaskDone,
  type LarkCli,
  type RemoteFeishuTask
} from './feishu.ts'

const NOW = Date.UTC(2026, 11, 7, 8, 0, 0)

test('parseLarkOutput returns valid JSON and turns ok:false into readable errors', () => {
  assert.deepEqual(parseLarkOutput('{"ok":true,"data":{"items":[]}}'), { ok: true, data: { items: [] } })
  assert.throws(
    () => parseLarkOutput('{"ok":false,"error":{"message":"permission denied","hint":"run login"}}'),
    /permission denied \(run login\)/
  )
  assert.throws(() => parseLarkOutput('not json'), /did not answer with JSON/)
})

test('checkFeishuAuth distinguishes installed, logged out, missing scope, and ready states', async () => {
  const enoent: LarkCli = async () => {
    const err = new Error('spawn lark-cli ENOENT') as NodeJS.ErrnoException
    err.code = 'ENOENT'
    throw err
  }
  assert.deepEqual(await checkFeishuAuth(enoent), { available: false, reason: 'not-installed' })

  const loggedOut: LarkCli = async () => ({
    identities: { user: { available: false, tokenStatus: 'missing', message: 'not logged in' } }
  })
  assert.deepEqual(await checkFeishuAuth(loggedOut), {
    available: false,
    reason: 'not-logged-in',
    detail: 'not logged in'
  })

  const noScope: LarkCli = async () => ({
    identities: { user: { available: true, tokenStatus: 'valid', scope: 'im:message:readonly' } }
  })
  assert.equal((await checkFeishuAuth(noScope)).reason, 'missing-scope')

  const ready: LarkCli = async () => ({
    identities: { user: { available: true, tokenStatus: 'valid', userName: '周佳洋', scope: 'task:task:read task:task:write' } }
  })
  assert.deepEqual(await checkFeishuAuth(ready), { available: true, userName: '周佳洋' })
})

test('parseRemoteTask and fetchOpenFeishuTasks map Feishu v2 fields cleanly', async () => {
  const calls: string[][] = []
  const lark: LarkCli = async (args) => {
    calls.push([...args])
    return {
      ok: true,
      data: {
        items: [
          {
            guid: 'g-1',
            summary: 'P0 CA税费联调',
            description: '检查回调参数',
            status: 'todo',
            completed_at: '0',
            created_at: '1796000000000',
            updated_at: '1796100000000',
            due: { is_all_day: true, timestamp: '1797206400000' },
            url: 'https://applink.larkoffice.com/client/todo/detail?guid=g-1'
          },
          { guid: '', summary: 'invalid' }
        ]
      }
    }
  }
  const tasks = await fetchOpenFeishuTasks(lark)
  assert.equal(tasks.length, 1)
  assert.equal(tasks[0].guid, 'g-1')
  assert.equal(tasks[0].summary, 'P0 CA税费联调')
  assert.equal(tasks[0].description, '检查回调参数')
  assert.equal(tasks[0].done, false)
  assert.equal(tasks[0].due, '2026-12-14')
  assert.equal(tasks[0].url, 'https://applink.larkoffice.com/client/todo/detail?guid=g-1')
  assert.ok(calls[0].includes('--page-all') && calls[0].includes('--as') && calls[0].includes('user'))

  assert.equal(parseRemoteTask({ guid: 'g-2', summary: 'Done one', completed_at: '1796200000000' })?.done, true)
})

test('setFeishuTaskDone calls +complete and +reopen with the task guid', async () => {
  const calls: string[][] = []
  const lark: LarkCli = async (args) => {
    calls.push([...args])
    return { ok: true, data: { task: { updated_at: '1796500000000' } } }
  }
  assert.deepEqual(await setFeishuTaskDone(lark, 'g-1', true), { updatedAt: 1796500000000 })
  assert.deepEqual(calls[0], ['task', '+complete', '--as', 'user', '--task-id', 'g-1'])
  assert.deepEqual(await setFeishuTaskDone(lark, 'g-1', false), { updatedAt: 1796500000000 })
  assert.deepEqual(calls[1], ['task', '+reopen', '--as', 'user', '--task-id', 'g-1'])
})

test('mergeFeishuTasks adds new tasks into 飞书任务, protects local metadata, ignores dismissed, and marks remotely completed tasks done', () => {
  let seq = 0
  const nextId = () => `f-${++seq}`
  const existing: Todo[] = [
    {
      id: 'local-1',
      title: 'Old title',
      text: 'Old title',
      status: 'doing',
      done: false,
      createdAt: 100,
      project: '结算解耦',
      priority: 'high',
      tags: ['p0'],
      agent: { terminalId: 'orca_session_id:s1', title: 'PPE验证' },
      feishu: { guid: 'g-existing', url: 'https://feishu/g-existing', updatedAt: 1000 }
    },
    {
      id: 'local-2',
      title: 'Finished remotely',
      text: 'Finished remotely',
      done: false,
      createdAt: 200,
      project: FEISHU_GROUP,
      feishu: { guid: 'g-done', updatedAt: 1000 }
    }
  ]

  const remoteOpen: RemoteFeishuTask[] = [
    {
      guid: 'g-existing',
      summary: 'Updated title',
      description: 'New context',
      done: false,
      due: '2026-12-15',
      url: 'https://feishu/g-existing',
      updatedAt: 2000
    },
    {
      guid: 'g-new',
      summary: 'Brand new Feishu task',
      description: '',
      done: false,
      createdAt: 300,
      updatedAt: 3000,
      url: 'https://feishu/g-new'
    },
    {
      guid: 'g-dismissed',
      summary: 'Deleted in Orca',
      description: '',
      done: false,
      updatedAt: 4000
    }
  ]

  assert.deepEqual(missingOpenFeishuGuids(existing, remoteOpen), ['g-done'])

  const checked = new Map<string, RemoteFeishuTask>([
    ['g-done', { guid: 'g-done', summary: 'Finished remotely', description: '', done: true, updatedAt: 5000 }]
  ])

  const merged = mergeFeishuTasks(existing, remoteOpen, checked, ['g-dismissed'], nextId, NOW)
  assert.equal(merged.changed, true)
  assert.equal(merged.added, 1)
  assert.equal(merged.updated, 1)
  assert.equal(merged.completed, 1)
  assert.equal(merged.todos.length, 3)

  const updatedTodo = merged.todos[0]
  assert.equal(updatedTodo.title, 'Updated title')
  assert.equal(updatedTodo.body, 'New context')
  assert.equal(updatedTodo.due, '2026-12-15')
  // Local workspace, status=doing, priority, tags, and bound agent stay untouched.
  assert.equal(updatedTodo.project, '结算解耦')
  assert.equal(updatedTodo.status, 'doing')
  assert.equal(updatedTodo.priority, 'high')
  assert.deepEqual(updatedTodo.tags, ['p0'])
  assert.equal(updatedTodo.agent?.title, 'PPE验证')

  const completedTodo = merged.todos[1]
  assert.equal(completedTodo.done, true)
  assert.equal(completedTodo.status, 'done')

  const addedTodo = merged.todos[2]
  assert.equal(addedTodo.id, 'f-1')
  assert.equal(addedTodo.project, FEISHU_GROUP)
  assert.equal(addedTodo.feishu?.guid, 'g-new')
  assert.equal(addedTodo.feishu?.url, 'https://feishu/g-new')
  assert.ok(!merged.todos.some((t) => t.feishu?.guid === 'g-dismissed'))
})
