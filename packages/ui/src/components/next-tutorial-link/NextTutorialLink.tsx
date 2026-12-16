import { Card } from '@rotra/ui/card'
import { Icon } from '@rotra/ui/icon'

export type NextTutorialLinkProps = {
  /** Title of the next tutorial in index order */
  title: string
  onOpen: () => void
}

/** The "Next tutorial" card at the bottom of a tutorial. */
export function NextTutorialLink({ title, onOpen }: NextTutorialLinkProps) {
  return (
    <Card
      asChild
      className="flex min-h-16 w-full cursor-pointer items-center transition-colors motion-reduce:transition-none gap-3 text-left text-fg hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
    >
      <button type="button" onClick={onOpen}>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-xs font-semibold uppercase tracking-[0.5px] text-fg2">
            Next tutorial
          </span>
          <b>{title}</b>
        </span>
        <Icon name="forward" size={18} className="flex-none text-fg2" />
      </button>
    </Card>
  )
}
