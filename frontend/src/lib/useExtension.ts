import { useSyncExternalStore } from 'react'
import { extensionBridge } from './extension'

export const useExtensionAvailable = () =>
  useSyncExternalStore(
    (onChange) => extensionBridge.onStatus(onChange),
    () => extensionBridge.available,
  )
