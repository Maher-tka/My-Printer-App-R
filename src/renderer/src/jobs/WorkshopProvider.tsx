import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import type { WorkshopAction, WorkshopState } from '../../../shared/workshop-tasks'
import { localTasks } from './workshopTasks'
import { useJobStore } from './useJobStore'
import { BookIntake } from './BookIntake'

type Connection = WorkshopState & {
  busy: boolean
  sync: (action: WorkshopAction) => void
  all: boolean
  setAll: (all: boolean) => void
  bookId: string
  selectBook: (id: string) => void
}
const WorkshopContext = createContext<Connection>({
  name: '',
  peers: [],
  busy: false,
  sync: () => {},
  all: false,
  setAll: () => {},
  bookId: '',
  selectBook: () => {}
})

export const useWorkshop = () => useContext(WorkshopContext)

/** Stay up to date while the operator is working in a tool, including after an offline edit. */
export function WorkshopProvider({ children }: { children: ReactNode }): JSX.Element {
  const { jobs, saveJob } = useJobStore()
  const [bookId, selectBook] = useState('')
  const tasks = useMemo(() => localTasks(jobs), [jobs])
  const [state, setState] = useState<WorkshopState>({ name: '', peers: [] })
  const [busy, setBusy] = useState(false)
  const [all, setAll] = useState(false)
  const running = useRef(false)
  const pending = useRef(false)
  const latest = useRef(tasks)
  const sync = useCallback(async (action: WorkshopAction): Promise<void> => {
    const send = window.printerApp?.syncWorkshop
    if (!send) return
    if (running.current) {
      pending.current = true
      return
    }
    running.current = true
    setBusy(true)
    try {
      do {
        pending.current = false
        const next = await send(action, latest.current)
        if (action === 'disconnect') setAll(false)
        if (action === 'connect' && next.folder) setAll(true)
        setState((last) =>
          next.problem === 'offline' && next.folder === last.folder
            ? { ...next, peers: last.peers }
            : next
        )
        action = 'sync'
      } while (pending.current)
    } catch {
      setState((last) => ({ ...last, problem: 'offline' }))
    } finally {
      running.current = false
      setBusy(false)
    }
  }, [])
  useEffect(() => {
    latest.current = tasks
    void sync('sync')
  }, [sync, tasks])
  useEffect(() => {
    if (!state.folder) return
    const refresh = () => void sync('sync')
    const timer = window.setInterval(refresh, 30_000)
    window.addEventListener('focus', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [state.folder, sync])
  return (
    <WorkshopContext.Provider value={{ ...state, busy, all, setAll, sync, bookId, selectBook }}>
      {children}
      <BookIntake jobs={jobs} saveJob={saveJob} />
    </WorkshopContext.Provider>
  )
}
