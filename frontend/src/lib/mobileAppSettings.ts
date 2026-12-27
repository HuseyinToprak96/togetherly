import type { MobileAppSettings } from './api'

export function isSafeHttpsUrl(value: string) {
  if (!value.trim()) return true
  try {
    const url = new URL(value.trim())
    return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password
  } catch {
    return false
  }
}

export function canEditMobileAppSettings(loaded: boolean, loading: boolean, busy: boolean, loadError: string | null) {
  return loaded && !loading && !busy && !loadError
}

export function updateMobileAppCopy(
  settings: MobileAppSettings,
  field: 'eyebrow' | 'heading' | 'description',
  value: string,
): MobileAppSettings {
  return { ...settings, [field]: value }
}
