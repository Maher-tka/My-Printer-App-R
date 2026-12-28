import { randomUUID } from 'node:crypto'
import { lstat, readFile, readdir, rm } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { writeJsonAtomically } from './atomic-json.js'
import { parseTasks, type WorkshopPC, type WorkshopState } from '../shared/workshop-tasks.js'

const prefix = 'app-r-tasks-'
const idPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
const maxBytes = 8 * 1024 * 1024
const maxPeers = 64
type Connection = { id: string; folder?: string }

/** Each installation owns one file. Peers are never copied into the local job database. */
export class WorkshopFolder {
  private lastWrite = ''
  private lastWriteAt = 0

  constructor(
    private configPath: string,
    private name: string
  ) {}

  private async settings(): Promise<Connection> {
    try {
      const data = JSON.parse(await readFile(this.configPath, 'utf8'))
      if (
        typeof data.id !== 'string' ||
        !idPattern.test(data.id) ||
        (data.folder !== undefined && !isAbsolute(data.folder))
      )
        throw new Error('Invalid task settings')
      return data
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { id: randomUUID() }
      throw error
    }
  }

  async connect(folder: string): Promise<void> {
    const current = await this.settings()
    if (current.folder || !isAbsolute(folder) || !(await lstat(folder)).isDirectory())
      throw new Error('Choose a shared directory after disconnecting the previous location.')
    await writeJsonAtomically(this.configPath, { id: current.id, folder })
    this.lastWrite = ''
  }

  async disconnect(): Promise<WorkshopState> {
    const { id, folder } = await this.settings()
    await writeJsonAtomically(this.configPath, { id })
    const state: WorkshopState = { name: this.name, peers: [] }
    if (folder) {
      try {
        await rm(join(folder, prefix + id + '.json'), { force: true })
      } catch {
        state.problem = 'disconnect'
      }
    }
    return state
  }

  async sync(input: unknown): Promise<WorkshopState> {
    const { id, folder } = await this.settings()
    const result: WorkshopState = { name: this.name, folder, peers: [], skipped: 0 }
    if (!folder) return result
    try {
      const tasks = parseTasks(input)
      const content = JSON.stringify(tasks)
      const now = Date.now()
      if (content !== this.lastWrite || Math.abs(now - this.lastWriteAt) >= 60_000) {
        const snapshot = {
          version: 1,
          id,
          name: this.name,
          updatedAt: new Date(now).toISOString(),
          tasks
        }
        if (Buffer.byteLength(JSON.stringify(snapshot, null, 2)) + 1 > maxBytes)
          throw new Error('Task list too large')
        await writeJsonAtomically(join(folder, prefix + id + '.json'), snapshot)
        this.lastWriteAt = now
        this.lastWrite = content
      }
    } catch {
      result.problem = 'publish'
      this.lastWrite = ''
    }
    try {
      const peers = (await readdir(folder)).filter(
        (file) =>
          file.startsWith(prefix) &&
          file.endsWith('.json') &&
          file !== prefix + id + '.json' &&
          idPattern.test(file.slice(prefix.length, -5))
      )
      result.skipped = Math.max(0, peers.length - maxPeers)
      for (const file of peers.slice(0, maxPeers)) {
        try {
          result.peers.push(await readPeer(join(folder, file), file.slice(prefix.length, -5)))
        } catch {
          result.skipped++
        }
      }
    } catch {
      result.problem = 'offline'
    }
    return result
  }
}

async function readPeer(path: string, id: string): Promise<WorkshopPC> {
  const info = await lstat(path)
  if (!info.isFile() || info.size > maxBytes) throw new Error('Invalid task file')
  const data = JSON.parse(await readFile(path, 'utf8'))
  if (
    data.version !== 1 ||
    data.id !== id ||
    typeof data.name !== 'string' ||
    !data.name.trim() ||
    data.name.length > 255 ||
    typeof data.updatedAt !== 'string' ||
    !Number.isFinite(Date.parse(data.updatedAt))
  )
    throw new Error('Invalid task file')
  return { id, name: data.name, updatedAt: data.updatedAt, tasks: parseTasks(data.tasks) }
}
