import { createContext, useContext } from 'react'
import type { SocialFeatures } from './api'

export const SocialFeaturesContext = createContext<{
  features: SocialFeatures | null
  appearanceEnabled: boolean
  error: string | null
  refresh: () => void
}>({ features: null, appearanceEnabled: false, error: null, refresh: () => {} })

export function useSocialFeatures() { return useContext(SocialFeaturesContext) }
