import { Button } from '@rotra/ui/button'
import { Icon } from '@rotra/ui/icon'

export type FaqItemProps = {
  question: string
  answer: string
  /** Title of the tutorial that shows this answer */
  tutorialTitle: string
  onOpenTutorial: () => void
}

/** One FAQ entry: the question, the answer and a "See: TITLE" link to the tutorial. */
export function FaqItem({ question, answer, tutorialTitle, onOpenTutorial }: FaqItemProps) {
  return (
    <article className="flex flex-col gap-1.5 border-t border-border pt-3 first:border-t-0 first:pt-0">
      <h3 className="text-base font-bold">{question}</h3>
      <p>{answer}</p>
      <Button variant="ghost" size="sm" onClick={onOpenTutorial} className="self-start text-accent">
        See: {tutorialTitle}
        <Icon name="forward" size={18} />
      </Button>
    </article>
  )
}
