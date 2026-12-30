import { CheckIcon, XIcon } from './icons'
import { RecoveryKeyBox } from './RecoveryKeyBox'

interface RecoveryKeyModalProps {
  open: boolean
  email: string
  recoveryKey: string | null
  onClose: () => void
}

/** One-time modal displayed immediately after registration so desktop/offline users back up their key. */
export function RecoveryKeyModal({ open, email, recoveryKey, onClose }: RecoveryKeyModalProps) {
  if (!open || !recoveryKey) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="recovery-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
    >
      <div className="panel rise-in w-full max-w-md p-6 shadow-pop">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow text-[10px] text-accent">Offline Account Protection</p>
            <h2 id="recovery-modal-title" className="mt-1 text-base font-extrabold text-ink">
              Save your recovery key
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close recovery key prompt"
            className="icon-btn h-8 w-8 rounded-lg text-soft hover:bg-hover hover:text-ink"
          >
            <XIcon size={16} />
          </button>
        </div>

        <div className="mt-4">
          <RecoveryKeyBox recoveryKey={recoveryKey} email={email} />
        </div>

        <button
          type="button"
          onClick={onClose}
          className="btn btn-quiet mt-4 w-full py-2.5 text-xs font-bold text-ink"
        >
          <CheckIcon size={14} className="text-good" />
          <span>I have saved my recovery key</span>
        </button>
      </div>
    </div>
  )
}
