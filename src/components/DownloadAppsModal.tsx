import { useEffect, useMemo } from 'react'
import { createPortal } from 'react-dom'
import {
  GITHUB_RELEASES_URL,
  detectClientPlatform,
  getPlatformDownloads,
} from '../lib/capacitor'
import { DownloadIcon, XIcon } from './icons'

interface DownloadAppsModalProps {
  open: boolean
  onClose: () => void
}

/**
 * Cross-platform downloads dialog offering Windows (.exe/.zip), macOS (.dmg/.zip),
 * Linux (.AppImage/.deb), and Android (.apk) packages from GitHub Releases.
 */
export function DownloadAppsModal({ open, onClose }: DownloadAppsModalProps) {
  const detected = useMemo(() => detectClientPlatform(), [])
  const platforms = useMemo(() => getPlatformDownloads(), [])

  useEffect(() => {
    if (!open) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open || typeof document === 'undefined') return null

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close downloads dialog"
        onClick={onClose}
        className="absolute inset-0 bg-ink/45 backdrop-blur-sm"
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="download-apps-title"
        className="panel rise-in relative z-10 w-full max-w-xl p-5 shadow-pop sm:p-6"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line pb-4">
          <div>
            <h2 id="download-apps-title" className="text-base font-extrabold text-ink sm:text-lg">
              Download SAATHI App
            </h2>
            <p className="mt-1 text-xs text-soft">
              Install SAATHI offline on desktop or mobile with built-in AI delay risk predictions.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close downloads dialog"
            className="icon-btn h-8 w-8 rounded-lg"
          >
            <XIcon size={16} />
          </button>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {platforms.map((platform) => {
            const isRecommended = platform.id === detected
            return (
              <div
                key={platform.id}
                className={`flex flex-col justify-between rounded-xl border p-3.5 transition-colors ${
                  isRecommended
                    ? 'border-accent/45 bg-accent-soft/35'
                    : 'border-line bg-sunken/50'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-ink">{platform.name}</h3>
                    {isRecommended && (
                      <span className="chip bg-accent text-white text-[10px] px-2 py-0 font-bold">
                        Your device
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-soft">{platform.subtitle}</p>
                  {platform.buildCommand && (
                    <code className="mt-2 block truncate rounded-md border border-line bg-surface px-2 py-1 text-[10px] font-medium text-ink">
                      {platform.buildCommand}
                    </code>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <a
                    href={platform.primaryUrl}
                    download={platform.primaryFilename}
                    target="_blank"
                    rel="noreferrer"
                    className={`btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs ${
                      platform.status === 'prebuilt' ? 'btn-primary' : 'btn-quiet border border-line'
                    }`}
                  >
                    <DownloadIcon size={13} />
                    <span>{platform.primaryLabel}</span>
                  </a>
                  {platform.secondaryUrl && platform.secondaryLabel && (
                    <a
                      href={platform.secondaryUrl}
                      download={platform.secondaryFilename}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-quiet px-2.5 py-1.5 text-[11px] font-semibold"
                    >
                      {platform.secondaryLabel}
                    </a>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs">
          <span className="text-faint">All packages are published under GitHub Releases.</span>
          <a
            href={GITHUB_RELEASES_URL}
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-accent hover:underline"
          >
            View all release files →
          </a>
        </div>
      </section>
    </div>,
    document.body,
  )
}
