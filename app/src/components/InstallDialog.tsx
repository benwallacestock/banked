import { Dialog } from '@base-ui/react/dialog'
import type { InstallHelp } from '../app/install'
import { Button } from './Button'

// What to do by hand to install, for a browser with no install sheet
// (src/components/Install.tsx).
export default function InstallDialog({ help, onClose }: { help: InstallHelp; onClose: () => void }) {
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-20 bg-bg/80" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-20 flex w-[min(360px,calc(100vw-40px))] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-lg border border-border bg-surface p-4 text-text">
          <Dialog.Title className="m-0 font-display text-panel-title leading-[1.2] font-semibold">
            {help.title}
          </Dialog.Title>
          <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
            {help.steps.map((step, i) => (
              <li key={step} className="flex gap-3 text-body leading-[1.45]">
                <span className="w-4 shrink-0 font-display font-semibold text-muted">{i + 1}</span>
                {step}
              </li>
            ))}
          </ol>
          {help.address && (
            <p className="m-0 rounded-card border border-border bg-bg px-3 py-2.5 font-display text-body font-semibold select-all">
              {location.host}
            </p>
          )}
          <p className="m-0 text-caption leading-[1.45] text-muted">
            Once added it opens straight into the app and works offline.
          </p>
          <Dialog.Close render={<Button />}>Done</Dialog.Close>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
