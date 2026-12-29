import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App, browserRouter } from './App'
import { APP_NAME } from './appName'
import { currentPhoneOptions } from './scan/phoneOptions'

export function mount(root: HTMLElement) {
  document.title = APP_NAME
  // The phone build's experiments, read while the address still holds them.
  currentPhoneOptions()
  createRoot(root).render(
    <StrictMode>
      <App router={browserRouter()} />
    </StrictMode>,
  )
}
