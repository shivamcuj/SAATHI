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
