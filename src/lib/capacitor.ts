import { Capacitor } from '@capacitor/core'
import { App as CapApp } from '@capacitor/app'
import { Network } from '@capacitor/network'
import { StatusBar, Style } from '@capacitor/status-bar'
import type { Theme } from '../types'

/** True when running inside a native Capacitor Android/iOS shell. */
export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform()
  } catch {
    return false
  }
}

export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'
  } catch {
    return false
  }
}

/** Syncs the native Android status bar colors and icon brightness with the active theme. */
export async function syncStatusBar(theme: Theme): Promise<void> {
  if (!isNativeApp()) return
  try {
    await StatusBar.setStyle({
      style: theme === 'dark' ? Style.Dark : Style.Light,
    })
    if (isNativeAndroid()) {
      await StatusBar.setBackgroundColor({
        color: theme === 'dark' ? '#0f172a' : '#f8fafc',
      })
    }
  } catch {
    // Ignore on platforms/webviews without StatusBar support.
  }
}

/**
 * Registers an Android hardware Back button handler.
 * If `onBack()` returns true, the back press was consumed (e.g. closed a drawer/modal);
 * otherwise exits cleanly on the root screen.
 */
export function registerBackButtonHandler(onBack: () => boolean): () => void {
  if (!isNativeAndroid()) return () => {}

  let active = true
  let handle: { remove: () => Promise<void> } | null = null

  void CapApp.addListener('backButton', ({ canGoBack }) => {
    if (!active) return
    if (onBack()) return
    if (canGoBack) {
      window.history.back()
    } else {
      void CapApp.exitApp()
    }
  }).then((listener) => {
    if (active) handle = listener
    else void listener.remove()
  })

  return () => {
    active = false
    if (handle) void handle.remove()
  }
}

/** Returns current connectivity state (native Network plugin or browser navigator.onLine). */
export async function isNetworkOnline(): Promise<boolean> {
  if (isNativeApp()) {
    try {
      const status = await Network.getStatus()
      return status.connected
    } catch {
      return typeof navigator !== 'undefined' ? navigator.onLine : true
    }
  }
  return typeof navigator !== 'undefined' ? navigator.onLine : true
}

/**
 * Subscribes to online/offline connectivity transitions across both native
 * Capacitor Network events and browser online/offline events.
 */
export function subscribeToNetworkStatus(onChange: (connected: boolean) => void): () => void {
  if (typeof window === 'undefined') return () => {}

  let active = true
  let netHandle: { remove: () => Promise<void> } | null = null

  function handleOnline() {
    if (active) onChange(true)
  }
  function handleOffline() {
    if (active) onChange(false)
  }

  window.addEventListener('online', handleOnline)
  window.addEventListener('offline', handleOffline)

  if (isNativeApp()) {
    void Network.getStatus()
      .then((status) => {
        if (active) onChange(status.connected)
      })
      .catch(() => {})

    void Network.addListener('networkStatusChange', (status) => {
      if (active) onChange(status.connected)
    }).then((listener) => {
      if (active) netHandle = listener
      else void listener.remove()
    })
  } else if (typeof navigator !== 'undefined') {
    onChange(navigator.onLine)
  }

  return () => {
    active = false
    window.removeEventListener('online', handleOnline)
    window.removeEventListener('offline', handleOffline)
    if (netHandle) void netHandle.remove()
  }
}

export const ANDROID_APK_RELEASE_URL =
  'https://github.com/shivamcuj/SAATHI/releases/latest/download/saathi-android.apk'
export const GITHUB_RELEASES_URL = 'https://github.com/shivamcuj/SAATHI/releases'
export const GITHUB_LATEST_RELEASE_DOWNLOAD =
  'https://github.com/shivamcuj/SAATHI/releases/latest/download'

export type ClientPlatform = 'windows' | 'mac' | 'linux' | 'android' | 'other'

export interface PlatformDownloadOption {
  id: Exclude<ClientPlatform, 'other'>
  name: string
  subtitle: string
  status: 'prebuilt' | 'source'
  primaryLabel: string
  primaryUrl: string
  primaryFilename?: string
  secondaryLabel?: string
  secondaryUrl?: string
  secondaryFilename?: string
  buildCommand?: string
}

/** True when running inside the packaged SAATHI Electron desktop app. */
export function isDesktopApp(): boolean {
  try {
    return typeof navigator !== 'undefined' && navigator.userAgent.includes('SaathiDesktop/')
  } catch {
    return false
  }
}

/** True when already running inside either the native Android APK or Desktop app. */
export function isStandaloneClient(): boolean {
  return isNativeApp() || isDesktopApp()
}

export function detectClientPlatform(): ClientPlatform {
  if (typeof navigator === 'undefined') return 'other'
  const ua = navigator.userAgent.toLowerCase()
  if (ua.includes('android')) return 'android'
  if (ua.includes('win')) return 'windows'
  if (ua.includes('mac')) return 'mac'
  if (ua.includes('linux') || ua.includes('x11')) return 'linux'
  return 'other'
}

/**
 * Resolves the Android APK download URL: serves directly from the local Node/Vite
 * server when accessed on localhost/LAN, otherwise points to GitHub Releases.
 */
export function getAndroidApkDownloadUrl(): string {
  if (typeof window !== 'undefined' && window.location?.hostname) {
    const host = window.location.hostname
    const isLocalNetwork =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      /^192\.168\./.test(host) ||
      /^10\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    if (isLocalNetwork) {
      return '/downloads/saathi-android.apk'
    }
  }
  return ANDROID_APK_RELEASE_URL
}

/** Platform release download links for Windows, macOS, Linux, and Android. */
export function getPlatformDownloads(): PlatformDownloadOption[] {
  return [
    {
      id: 'windows',
      name: 'Windows',
      subtitle: 'Windows 10 / 11 (x64 · Offline Desktop + AI Predictor)',
      status: 'prebuilt',
      primaryLabel: 'Installer (.exe)',
      primaryUrl: `${GITHUB_LATEST_RELEASE_DOWNLOAD}/SAATHI-Windows-Setup.exe`,
      primaryFilename: 'SAATHI-Windows-Setup.exe',
      secondaryLabel: 'Portable (.zip)',
      secondaryUrl: `${GITHUB_LATEST_RELEASE_DOWNLOAD}/SAATHI-Windows-Portable.zip`,
      secondaryFilename: 'SAATHI-Windows-Portable.zip',
    },
    {
      id: 'android',
      name: 'Android',
      subtitle: 'Offline-first APK + Home Screen Widget + Sync',
      status: 'prebuilt',
      primaryLabel: 'Download APK',
      primaryUrl: getAndroidApkDownloadUrl(),
      primaryFilename: 'saathi-android.apk',
      secondaryLabel: 'GitHub Release APK',
      secondaryUrl: ANDROID_APK_RELEASE_URL,
      secondaryFilename: 'saathi-android.apk',
    },
    {
      id: 'mac',
      name: 'macOS',
      subtitle: 'Apple Silicon & Intel (Electron Desktop · Build via source/CI)',
      status: 'source',
      primaryLabel: 'Release Page',
      primaryUrl: `${GITHUB_RELEASES_URL}/latest`,
      buildCommand: 'npm install && npm run desktop:build:mac',
    },
    {
      id: 'linux',
      name: 'Linux',
      subtitle: 'Linux x64 (Portable .tar.xz · Offline Desktop + AI Predictor)',
      status: 'prebuilt',
      primaryLabel: 'Portable (.tar.xz)',
      primaryUrl: `${GITHUB_LATEST_RELEASE_DOWNLOAD}/SAATHI-Linux.tar.xz`,
      primaryFilename: 'SAATHI-Linux.tar.xz',
    },
  ]
}
