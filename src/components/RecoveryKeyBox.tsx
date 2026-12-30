import { useState } from 'react'
import { CheckIcon, DownloadIcon } from './icons'

interface RecoveryKeyBoxProps {
  recoveryKey: string
  email: string
  title?: string
}

/** Shared display + Copy + Download backup box for offline SAATHI Recovery Keys. */
export function RecoveryKeyBox({
  recoveryKey,
  email,
  title = 'Personal Recovery Key (save once)',
}: RecoveryKeyBoxProps) {
  const [copied, setCopied] = useState(false)

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(recoveryKey)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard may be unavailable in restricted contexts; Download always works.
    }
  }

  function handleDownload() {
    const content = [
      'SAATHI — Personal Account Recovery Key',
      '=======================================',
      `Account: ${email}`,
      `Issued:  ${new Date().toISOString()}`,
      '',
      `Recovery Key: ${recoveryKey}`,
      '',
      'Keep this file in a safe place (e.g. a password manager, encrypted folder, or phone notes).',
      'This key works offline on Windows, Linux, macOS, and web when you do not have email configured.',
      'It is shown once — SAATHI stores only a one-way cryptographic hash of this key.',
    ].join('\n')

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `saathi-recovery-key-${email.replace(/[^a-z0-9._-]+/gi, '_')}.txt`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="rounded-xl border border-warn/40 bg-warn-soft/50 p-3.5 text-left">
      <p className="text-xs font-bold text-ink">{title}</p>
      <p className="mt-1 text-[11px] leading-relaxed text-soft">
        Works offline with no email or terminal required. SAATHI only stores a cryptographic hash of
        this key, so save it once before closing.
      </p>
      <div className="mt-2.5 rounded-lg border border-line bg-surface px-3 py-2 text-center font-mono text-xs font-bold tracking-wider text-ink select-all">
        {recoveryKey}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="btn btn-quiet flex-1 py-1.5 text-xs font-semibold"
        >
          {copied ? (
            <>
              <CheckIcon size={13} className="text-good" />
              <span>Copied</span>
            </>
          ) : (
            <span>Copy key</span>
          )}
        </button>
        <button
          type="button"
          onClick={handleDownload}
          className="btn btn-primary flex-1 py-1.5 text-xs font-semibold"
        >
          <DownloadIcon size={13} />
          <span>Save .txt backup</span>
        </button>
      </div>
    </div>
  )
}
