import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { getSmtpStatus, saveSmtpSettings, type SmtpStatus } from '../lib/api'
import { RecoveryKeyBox } from './RecoveryKeyBox'
import { AlertCircleIcon, CheckIcon, XIcon } from './icons'

interface AccountSecurityModalProps {
  open: boolean
  email: string
  hasRecoveryKey: boolean
  onRotateRecoveryKey: (currentPassword: string) => Promise<string>
  onClose: () => void
}

export function AccountSecurityModal({
  open,
  email,
  hasRecoveryKey,
  onRotateRecoveryKey,
  onClose,
}: AccountSecurityModalProps) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [generatedKey, setGeneratedKey] = useState<string | null>(null)
  const [keyBusy, setKeyBusy] = useState(false)
  const [keyError, setKeyError] = useState<string | null>(null)

  const [smtp, setSmtp] = useState<SmtpStatus | null>(null)
  const [host, setHost] = useState('')
  const [port, setPort] = useState('587')
  const [secure, setSecure] = useState(false)
  const [user, setUser] = useState('')
  const [pass, setPass] = useState('')
  const [smtpPassword, setSmtpPassword] = useState('')
  const [smtpBusy, setSmtpBusy] = useState(false)
  const [smtpError, setSmtpError] = useState<string | null>(null)
  const [smtpNotice, setSmtpNotice] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setKeyError(null)
    setSmtpError(null)
    setSmtpNotice(null)
    void getSmtpStatus()
      .then((status) => {
        setSmtp(status)
        if (status.host) setHost(status.host)
        if (status.port) setPort(String(status.port))
        setSecure(status.secure)
        if (status.user) setUser(status.user)
      })
      .catch(() => {
        // Offline or unreachable — leave null.
      })
  }, [open])

  useEffect(() => {
    if (!open) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  async function handleRotateKey(event: FormEvent) {
    event.preventDefault()
    setKeyError(null)
    if (!currentPassword) {
      setKeyError('Enter your current password to confirm')
      return
    }
    setKeyBusy(true)
    try {
      const next = await onRotateRecoveryKey(currentPassword)
      setGeneratedKey(next)
      setCurrentPassword('')
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : 'Could not rotate recovery key')
    } finally {
      setKeyBusy(false)
    }
  }

  function applyPreset(preset: 'gmail' | 'brevo') {
    if (preset === 'gmail') {
      setHost('smtp.gmail.com')
      setPort('465')
      setSecure(true)
      if (!user) setUser(email)
    } else {
      setHost('smtp-relay.brevo.com')
      setPort('587')
      setSecure(false)
    }
    setSmtpError(null)
    setSmtpNotice(null)
  }

  async function handleSaveSmtp(event: FormEvent) {
    event.preventDefault()
    setSmtpError(null)
    setSmtpNotice(null)
    if (!smtpPassword) {
      setSmtpError('Enter your SAATHI account password to save SMTP settings')
      return
    }
    setSmtpBusy(true)
    try {
      await saveSmtpSettings({
        currentPassword: smtpPassword,
        host: host.trim(),
        port: Number(port) || (secure ? 465 : 587),
        secure,
        user: user.trim(),
        pass,
        verify: true,
      })
      setSmtpNotice(`Verified! Sent a test confirmation email to ${email} and saved SMTP settings.`)
      setPass('')
      setSmtpPassword('')
      const refreshed = await getSmtpStatus()
      setSmtp(refreshed)
    } catch (err) {
      setSmtpError(err instanceof Error ? err.message : 'Failed to save SMTP settings')
    } finally {
      setSmtpBusy(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-security-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
    >
      <div className="panel rise-in max-h-[90vh] w-full max-w-lg overflow-y-auto p-6 shadow-pop">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow text-[10px] text-accent">Account Security</p>
            <h2 id="account-security-title" className="mt-1 text-base font-extrabold text-ink">
              Password Recovery Settings
            </h2>
            <p className="mt-0.5 text-xs text-soft">{email}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close security settings"
            className="icon-btn h-8 w-8 rounded-lg text-soft hover:bg-hover hover:text-ink"
          >
            <XIcon size={16} />
          </button>
        </div>

        {/* Section 1: Offline Personal Recovery Key */}
        <section className="mt-5 rounded-xl border border-line bg-sunken p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-ink">1. Offline Personal Recovery Key</h3>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                hasRecoveryKey ? 'bg-good-soft text-good' : 'bg-warn-soft text-warn'
              }`}
            >
              {hasRecoveryKey ? 'Active' : 'Not set yet'}
            </span>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-soft">
            Lets you reset your password offline on Windows, Linux, or web without any email server
            or terminal.
          </p>

          {generatedKey && (
            <div className="mt-3">
              <RecoveryKeyBox
                recoveryKey={generatedKey}
                email={email}
                title="New Recovery Key generated (previous key invalidated)"
              />
            </div>
          )}

          <form onSubmit={handleRotateKey} className="mt-3 space-y-2.5">
            <input
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              placeholder="Confirm your current password"
              className="field py-2 text-xs"
            />
            {keyError && (
              <p role="alert" className="flex items-center gap-1.5 text-xs font-medium text-bad">
                <AlertCircleIcon size={13} />
                <span>{keyError}</span>
              </p>
            )}
            <button
              type="submit"
              disabled={keyBusy}
              className="btn btn-primary w-full py-2 text-xs font-semibold"
            >
              {keyBusy
                ? 'Generating…'
                : hasRecoveryKey
                  ? 'Generate New Recovery Key'
                  : 'Create Recovery Key'}
            </button>
          </form>
        </section>

        {/* Section 2: Free Email SMTP Configuration (for Desktop / Localhost) */}
        <section className="mt-4 rounded-xl border border-line bg-sunken p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-ink">2. Email Reset Delivery (Free SMTP)</h3>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                smtp?.configured ? 'bg-good-soft text-good' : 'bg-surface text-soft'
              }`}
            >
              {smtp?.configured ? 'Configured' : 'Not configured'}
            </span>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-soft">
            Optional: connect a free Gmail App Password or Brevo SMTP account so "Forgot password?"
            emails reset links directly to your inbox with no terminal needed.
          </p>

          {smtp?.source === 'env' ? (
            <p className="mt-2.5 rounded-lg border border-line bg-surface px-3 py-2 text-[11px] text-soft">
              Managed via server environment variables (`{smtp.host}:{smtp.port}`).
            </p>
          ) : smtp?.canConfigure ? (
            <form onSubmit={handleSaveSmtp} className="mt-3 space-y-2.5">
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => applyPreset('gmail')}
                  className="rounded-lg border border-line bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink hover:border-accent/50 cursor-pointer"
                >
                  Gmail App Password
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('brevo')}
                  className="rounded-lg border border-line bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink hover:border-accent/50 cursor-pointer"
                >
                  Brevo Free (300/day)
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  value={host}
                  onChange={(event) => setHost(event.target.value)}
                  placeholder="smtp.gmail.com"
                  aria-label="SMTP Host"
                  className="field col-span-2 py-2 text-xs"
                />
                <input
                  type="number"
                  required
                  min={1}
                  max={65535}
                  value={port}
                  onChange={(event) => {
                    setPort(event.target.value)
                    setSecure(event.target.value === '465')
                  }}
                  placeholder="465"
                  aria-label="SMTP Port"
                  className="field py-2 text-xs"
                />
              </div>
              <input
                type="text"
                value={user}
                onChange={(event) => setUser(event.target.value)}
                placeholder="SMTP email / login"
                aria-label="SMTP username"
                className="field py-2 text-xs"
              />
              <input
                type="password"
                value={pass}
                onChange={(event) => setPass(event.target.value)}
                placeholder="App password or SMTP API key"
                aria-label="SMTP password"
                className="field py-2 text-xs"
              />
              <input
                type="password"
                required
                autoComplete="current-password"
                value={smtpPassword}
                onChange={(event) => setSmtpPassword(event.target.value)}
                placeholder="Confirm SAATHI account password to save"
                aria-label="Confirm SAATHI account password"
                className="field py-2 text-xs"
              />
              <label className="flex items-center gap-2 text-[11px] text-soft">
                <input
                  type="checkbox"
                  checked={secure}
                  onChange={(event) => setSecure(event.target.checked)}
                />
                <span>Use implicit TLS (port 465); unchecked uses STARTTLS (587)</span>
              </label>

              {smtpError && (
                <p role="alert" className="flex items-center gap-1.5 text-xs font-medium text-bad">
                  <AlertCircleIcon size={13} />
                  <span>{smtpError}</span>
                </p>
              )}
              {smtpNotice && (
                <p role="status" className="flex items-center gap-1.5 text-xs font-medium text-good">
                  <CheckIcon size={13} />
                  <span>{smtpNotice}</span>
                </p>
              )}

              <button
                type="submit"
                disabled={smtpBusy}
                className="btn btn-quiet w-full border border-line py-2 text-xs font-bold text-ink"
              >
                {smtpBusy ? 'Testing SMTP & sending email…' : 'Test & Save Email Delivery'}
              </button>
            </form>
          ) : (
            <p className="mt-2.5 text-[11px] text-soft">
              SMTP can only be configured via server `.env` on remote hosts or inside the desktop
              app.
            </p>
          )}
        </section>
      </div>
    </div>
  )
}
