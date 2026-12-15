import { createContext } from 'react'

export const AppUpdateContext = createContext<() => void>(() => window.location.reload())
