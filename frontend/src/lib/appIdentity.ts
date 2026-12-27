import { createContext, useContext } from 'react'

export const AppNameContext = createContext('MIMO')
export const useAppName = () => useContext(AppNameContext)
