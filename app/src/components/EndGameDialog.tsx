import { AlertDialog } from '@base-ui/react/alert-dialog'
import { useState } from 'react'
import { Button } from './Button'
import { ConfirmDialog } from './ConfirmDialog'

// Ending a game before it is won (the round, Round done): finish it now,
// the highest total winning and the result saved as any game's; or discard
// it, after asking again, leaving nothing in the history or the stats.
export function EndGameDialog({
  open,
  onOpenChange,
  description,
  onFinish,
  onDiscard,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  description: string
  onFinish: () => void
  onDiscard: () => void
}) {
  const [discarding, setDiscarding] = useState(false)
  return (
    <>
      <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
        <AlertDialog.Portal>
          <AlertDialog.Backdrop className="fixed inset-0 bg-bg/80" />
          <AlertDialog.Popup className="fixed top-1/2 left-1/2 flex w-[min(350px,calc(100vw-40px))] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-lg border border-border bg-surface p-4 text-text">
            <div className="flex flex-col gap-1">
              <AlertDialog.Title className="m-0 font-display text-panel-title leading-[1.2] font-semibold">
                End the game now?
              </AlertDialog.Title>
              <AlertDialog.Description className="m-0 text-secondary leading-[1.45] text-muted">
                {description}
              </AlertDialog.Description>
            </div>
            <div className="flex flex-col gap-2">
              <Button
                variant="primary"
                onClick={() => {
                  onOpenChange(false)
                  onFinish()
                }}
              >
                Finish now and save the result
              </Button>
              <Button
                variant="bust"
                onClick={() => {
                  onOpenChange(false)
                  setDiscarding(true)
                }}
              >
                Discard this game
              </Button>
              <AlertDialog.Close render={<Button />}>Keep playing</AlertDialog.Close>
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Portal>
      </AlertDialog.Root>
      <ConfirmDialog
        open={discarding}
        onOpenChange={setDiscarding}
        title="Discard this game?"
        description="Nothing is saved."
        cancel="Keep it"
        confirm="Discard"
        danger
        onConfirm={onDiscard}
      />
    </>
  )
}
