import { lazy, type ReactNode, Suspense, useState } from 'react'
import { type InstallHelp, installHelp, promptInstall, useInstallState } from '../app/install'
import { Button, type ButtonProps } from './Button'

// Installing, in one button: the browser's own install sheet where it has
// one, otherwise what this browser can do, decided when it is pressed.
// Nothing once the app is installed on this device. The dialog with the
// steps loads when first needed, keeping it off the landing page's first
// load.
const InstallDialog = lazy(() => import('./InstallDialog'))

export function InstallButton({
  children = 'Install on your phone',
  ...props
}: Omit<ButtonProps, 'onClick' | 'children'> & { children?: ReactNode }) {
  const { installed } = useInstallState()
  const [help, setHelp] = useState<InstallHelp | null>(null)
  if (installed) return null
  async function install() {
    if ((await promptInstall()) === 'unavailable') setHelp(installHelp(navigator.userAgent, navigator.maxTouchPoints))
  }
  return (
    <>
      <Button {...props} onClick={() => void install()}>
        {children}
      </Button>
      {help && (
        <Suspense>
          <InstallDialog help={help} onClose={() => setHelp(null)} />
        </Suspense>
      )}
    </>
  )
}
