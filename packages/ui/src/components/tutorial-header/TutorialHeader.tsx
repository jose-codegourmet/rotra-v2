import { Button } from '@rotra/ui/button'
import { Icon } from '@rotra/ui/icon'

export type TutorialHeaderProps = {
  title: string
  stepCount: number
  groupTitle: string
  summary?: string
  onBack: () => void
}

/** The top of one tutorial: back link, title, "For the Queue Master · N steps · GROUP" and the summary. */
export function TutorialHeader({
  title,
  stepCount,
  groupTitle,
  summary,
  onBack,
}: TutorialHeaderProps) {
  return (
    <header className="flex flex-col gap-3">
      <div>
        <Button variant="ghost" size="sm" onClick={onBack}>
          <Icon name="back" />
          Tutorials
        </Button>
      </div>
      <div className="flex flex-col gap-1.5">
        <h1>{title}</h1>
        <p className="text-sm text-fg2">
          For the Queue Master · {stepCount} {stepCount === 1 ? 'step' : 'steps'} · {groupTitle}
        </p>
        {summary ? <p>{summary}</p> : null}
      </div>
    </header>
  )
}
