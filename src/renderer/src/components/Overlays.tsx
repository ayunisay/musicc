import {
  CircleExclamationPoint,
  FolderMinus,
  ListMusic,
  Trash,
  type LucideIcon
} from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { MAX_PLAYLIST_NAME } from '../../../shared/types'
import {
  answerConfirm,
  closeNameDialog,
  confirmDialog,
  nameDialog,
  type ConfirmRequest,
  type NameRequest
} from '../dialog'
import { useStore } from '../store'
import { toast } from '../toast'

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])'

interface ModalProps {
  icon: LucideIcon
  tone: 'accent' | 'danger'
  title: string
  onClose: () => void
  /** Elemen yang difokus saat dibuka; bawaan: elemen pertama yang bisa difokus. */
  initialFocus?: string
  children: ReactNode
  as?: 'div' | 'form'
  onSubmit?: (e: React.FormEvent) => void
}

/** Kerangka pop-up: latar redup, animasi masuk, Esc/klik luar = tutup, Tab tetap di dalam. */
function Modal({
  icon: Icon,
  tone,
  title,
  onClose,
  initialFocus,
  children,
  as = 'div',
  onSubmit
}: ModalProps): React.JSX.Element {
  const ref = useRef<HTMLElement>(null)
  const titleId = useId()

  useLayoutEffect(() => {
    const before = document.activeElement
    const el = ref.current!
    const first =
      (initialFocus && el.querySelector<HTMLElement>(initialFocus)) ||
      el.querySelector<HTMLElement>(FOCUSABLE)
    first?.focus()
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus()
    }
  }, [initialFocus])

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onClose()
    } else if (e.key === 'Tab') {
      const list = Array.from(ref.current!.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (list.length === 0) return
      const i = list.indexOf(document.activeElement as HTMLElement)
      const next = e.shiftKey ? (i <= 0 ? list.length - 1 : i - 1) : (i + 1) % list.length
      e.preventDefault()
      list[next].focus()
    }
  }

  const Tag = as
  return (
    <div
      className="modal-backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <Tag
        ref={ref as never}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={onKeyDown}
        onSubmit={onSubmit}
      >
        <div className={`modal-icon ${tone}`} aria-hidden>
          <Icon size={22} />
        </div>
        <h2 id={titleId}>{title}</h2>
        {children}
      </Tag>
    </div>
  )
}

function NameForm({ req }: { req: NameRequest }): React.JSX.Element {
  const [name, setName] = useState(req.initial)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const errorId = useId()
  const empty = name.trim() === ''

  const onSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (empty || busy) return
    setBusy(true)
    const err = await req.submit(name)
    setBusy(false)
    if (err === null) closeNameDialog()
    else setError(err)
  }

  return (
    <Modal
      as="form"
      icon={ListMusic}
      tone="accent"
      title={req.title}
      onClose={closeNameDialog}
      initialFocus="input"
      onSubmit={(e) => void onSubmit(e)}
    >
      <input
        className="modal-input"
        onFocus={(e) => e.currentTarget.select()}
        value={name}
        maxLength={MAX_PLAYLIST_NAME}
        placeholder="Mis. Lagu Kerja"
        aria-label="Nama playlist"
        aria-invalid={error !== null}
        aria-describedby={error ? errorId : undefined}
        onChange={(e) => {
          setName(e.target.value)
          setError(null)
        }}
      />
      {error && (
        <p id={errorId} className="modal-error" role="alert">
          <CircleExclamationPoint size={14} aria-hidden /> {error}
        </p>
      )}
      <div className="modal-actions">
        <button type="button" onClick={closeNameDialog}>
          Batal
        </button>
        <button type="submit" className="primary" disabled={empty || busy}>
          {req.confirm}
        </button>
      </div>
    </Modal>
  )
}

function ConfirmBox({ req }: { req: ConfirmRequest }): React.JSX.Element {
  const icon =
    req.icon === 'folder' ? FolderMinus : req.icon === 'trash' ? Trash : CircleExclamationPoint
  return (
    <Modal
      icon={icon}
      tone={req.danger ? 'danger' : 'accent'}
      title={req.title}
      onClose={() => answerConfirm(false)}
      // Aksi merusak: fokus awal di Batal, supaya Enter tidak langsung menghapus.
      initialFocus={req.danger ? '[data-cancel]' : '[data-confirm]'}
    >
      <p className="modal-text">{req.message}</p>
      {req.detail && (
        <p className="modal-detail" title={req.detail}>
          {req.detail}
        </p>
      )}
      {req.warning && (
        <p className="modal-warning">
          <CircleExclamationPoint size={16} aria-hidden />
          <span>{req.warning}</span>
        </p>
      )}
      <div className="modal-actions">
        <button type="button" data-cancel onClick={() => answerConfirm(false)}>
          Batal
        </button>
        <button
          type="button"
          data-confirm
          className={req.danger ? 'danger' : 'primary'}
          onClick={() => answerConfirm(true)}
        >
          {req.confirm}
        </button>
      </div>
    </Modal>
  )
}

/** Dialog nama & dialog konfirmasi (lihat dialog.ts). */
export function Dialogs(): React.JSX.Element | null {
  const name = useStore(nameDialog)
  const confirm = useStore(confirmDialog)
  if (confirm) return <ConfirmBox key={confirm.title + confirm.message} req={confirm} />
  if (name) return <NameForm key={name.title + name.initial} req={name} />
  return null
}

/** Toast; wadahnya selalu ada supaya pembaca layar mengumumkan pesan baru. */
export function ToastHost(): React.JSX.Element {
  const t = useStore(toast)
  return (
    <div className="toast-host" role="status" aria-live="polite">
      {t && (
        <div key={t.id} className={t.kind === 'error' ? 'toast error' : 'toast'}>
          {t.text}
        </div>
      )}
    </div>
  )
}
