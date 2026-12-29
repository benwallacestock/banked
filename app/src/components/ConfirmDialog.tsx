import { AlertDialog } from '@base-ui/react/alert-dialog'
import { Button } from './Button'

export interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  confirm: string
  cancel: string
  onConfirm: () => void
  // The confirm button in the danger colour, for what cannot be undone.
  danger?: boolean
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirm,
  cancel,
  onConfirm,
  danger = false,
}: ConfirmDialogProps) {
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        {/* Above any dialog it is opened from (theirs are z-20), which its
            backdrop dims too. */}
        <AlertDialog.Backdrop forceRender className="fixed inset-0 z-30 bg-bg/80" />
        <AlertDialog.Popup className="fixed top-1/2 left-1/2 z-30 flex w-[min(350px,calc(100vw-40px))] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-lg border border-border bg-surface p-4 text-text">
          <div className="flex flex-col gap-1">
            <AlertDialog.Title className="m-0 font-display text-panel-title leading-[1.2] font-semibold">
              {title}
            </AlertDialog.Title>
            <AlertDialog.Description className="m-0 text-secondary leading-[1.45] text-muted">
              {description}
            </AlertDialog.Description>
          </div>
          <div className="flex gap-2">
            <AlertDialog.Close render={<Button className="flex-1" />}>{cancel}</AlertDialog.Close>
            <Button
              variant={danger ? 'bust' : 'primary'}
              className="flex-1"
              onClick={() => {
                onOpenChange(false)
                onConfirm()
              }}
            >
              {confirm}
            </Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
