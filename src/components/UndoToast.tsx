import { XIcon } from './icons'

interface UndoToastProps {
  message: string
  onUndo: () => void
  onDismiss: () => void
}

export function UndoToast({ message, onUndo, onDismiss }: UndoToastProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[max(1rem,env(safe-area-inset-bottom,0px))] left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center justify-between gap-3 rounded-2xl border border-line bg-ink px-4 py-3 text-xs text-surface shadow-pop"
    >
      <span className="min-w-0 flex-1 truncate font-medium">{message}</span>
      <div className="flex flex-none items-center gap-2">
        <button
          type="button"
          onClick={onUndo}
          className="rounded-lg bg-accent px-3 py-1 text-xs font-bold text-white transition hover:opacity-90 cursor-pointer"
        >
          Undo
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="rounded-lg p-1 text-surface/70 hover:text-surface cursor-pointer"
        >
          <XIcon size={14} />
        </button>
      </div>
    </div>
  )
}
