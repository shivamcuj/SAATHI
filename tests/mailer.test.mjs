import { createServer } from 'node:net'
import { describe, expect, it } from 'vitest'
import {
  buildPasswordChangedEmail,
  buildResetEmail,
  extractEmailAddress,
  formatMimeMessage,
  readSmtpConfig,
  sendMail,
} from '../server/mailer.mjs'

describe('server/mailer', () => {
  it('parses optional SMTP environment configuration cleanly', () => {
    expect(readSmtpConfig({})).toBeNull()
    expect(
      readSmtpConfig({
        SMTP_HOST: 'smtp.gmail.com',
        SMTP_USER: 'owner@gmail.com',
        SMTP_PASS: 'app-pass',
      }),
    ).toEqual({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      user: 'owner@gmail.com',
      pass: 'app-pass',
      from: 'SAATHI <owner@gmail.com>',
    })

    expect(
      readSmtpConfig({
        SMTP_HOST: 'smtp-relay.brevo.com',
        SMTP_PORT: '465',
        SMTP_USER: 'relay',
        SMTP_PASS: 'secret',
        SMTP_FROM: 'SAATHI Alerts <noreply@saathi.app>',
      }),
    ).toEqual({
      host: 'smtp-relay.brevo.com',
      port: 465,
      secure: true,
      user: 'relay',
      pass: 'secret',
      from: 'SAATHI Alerts <noreply@saathi.app>',
    })
  })

  it('rejects header/CRLF injection in recipients and subjects and dot-stuffs lines', () => {
    expect(() => extractEmailAddress('bad\r\nBcc:evil@example.com')).toThrow()
    expect(() =>
      formatMimeMessage({
        from: 'noreply@example.com',
        to: 'user@example.com',
        subject: 'Reset\r\nBcc: attacker@evil.com',
        text: 'hello',
      }),
    ).toThrow(/Subject header/i)

    const mime = formatMimeMessage({
      from: 'SAATHI <noreply@example.com>',
      to: 'user@example.com',
      subject: 'Password Reset',
      text: 'Line 1\n.leading dot\nLine 3',
    })
    expect(mime).toContain('From: SAATHI <noreply@example.com>\r\n')
    expect(mime).toContain('\r\n..leading dot\r\n')
    expect(mime.endsWith('\r\n.')).toBe(true)
  })

  it('builds clear reset and security-alert emails', () => {
    const reset = buildResetEmail({
      to: 'user@example.com',
      resetLink: 'https://saathi.app/?reset=tok123',
      token: 'tok123',
      ttlMinutes: 30,
    })
    expect(reset.to).toBe('user@example.com')
    expect(reset.text).toContain('https://saathi.app/?reset=tok123')
    expect(reset.text).toContain('tok123')
    expect(reset.text).toContain('Never share')

    const alert = buildPasswordChangedEmail({ to: 'user@example.com' })
    expect(alert.subject).toContain('Password Changed')
    expect(alert.text).toContain('All active sessions were signed out')
  })

  it('sends mail cleanly over SMTP AUTH PLAIN against a mock server', async () => {
    const captured = { cmds: [], body: '' }
    const smtpServer = createServer((socket) => {
      let buf = ''
      let inData = false
      socket.write('220 mock.smtp ESMTP\r\n')
      socket.on('data', (chunk) => {
        buf += chunk.toString('utf8')
        while (true) {
          const idx = buf.indexOf('\r\n')
          if (idx === -1) break
          const line = buf.slice(0, idx)
          buf = buf.slice(idx + 2)
          if (inData) {
            if (line === '.') {
              inData = false
              socket.write('250 OK queued\r\n')
            } else {
              captured.body += `${line}\n`
            }
            continue
          }
          captured.cmds.push(line)
          if (line.startsWith('EHLO')) socket.write('250-mock.smtp\r\n250 AUTH PLAIN\r\n')
          else if (line.startsWith('AUTH PLAIN')) socket.write('235 Auth ok\r\n')
          else if (line.startsWith('MAIL FROM:')) socket.write('250 OK\r\n')
          else if (line.startsWith('RCPT TO:')) socket.write('250 OK\r\n')
          else if (line === 'DATA') {
            inData = true
            socket.write('354 End data with <CR><LF>.<CR><LF>\r\n')
          } else if (line === 'QUIT') {
            socket.write('221 Bye\r\n')
            socket.end()
          }
        }
      })
    })

    await new Promise((resolve) => smtpServer.listen(0, '127.0.0.1', resolve))
    try {
      const { port } = smtpServer.address()
      await sendMail({
        config: {
          host: '127.0.0.1',
          port,
          secure: false,
          user: 'sender@example.com',
          pass: 'super-secret',
          from: 'SAATHI <sender@example.com>',
        },
        to: 'user@example.com',
        subject: 'SAATHI Test',
        text: 'Token: abc-123',
      })

      expect(captured.cmds).toContain('MAIL FROM:<sender@example.com>')
      expect(captured.cmds).toContain('RCPT TO:<user@example.com>')
      expect(captured.cmds.some((cmd) => cmd.startsWith('AUTH PLAIN '))).toBe(true)
      expect(captured.body).toContain('Subject: SAATHI Test')
      expect(captured.body).toContain('Token: abc-123')
    } finally {
      await new Promise((resolve) => smtpServer.close(resolve))
    }
  })
})
