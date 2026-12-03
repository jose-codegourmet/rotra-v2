import { Card } from '@rotra/ui/card'
import { StepImageFrame } from '@rotra/ui/step-image-frame'

export type TutorialStepProps = {
  number: number
  title: string
  tap: string
  happens: string
  check: string
  /** The tutorial slug, for the step picture */
  slug: string
}

const LINE_LABEL = 'pt-[3px] text-xs font-bold uppercase tracking-[0.5px] text-fg2'

/** One numbered step of a tutorial. The parent renders the <ol>. */
export function TutorialStep({ number, title, tap, happens, check, slug }: TutorialStepProps) {
  const lines = [
    ['Tap', tap],
    ['Happens', happens],
    ['Check', check],
  ] as const
  return (
    <Card asChild className="flex flex-col gap-3">
      <li>
        <div className="flex items-center gap-3">
          <span
            aria-hidden
            className="grid size-8 flex-none place-items-center rounded-full bg-accent text-sm font-extrabold text-on-accent tabular-nums"
          >
            {number}
          </span>
          <h2 className="text-base font-bold">{title}</h2>
        </div>
        <dl className="m-0 flex flex-col gap-2">
          {lines.map(([label, text]) => (
            <div key={label} className="grid grid-cols-[76px_minmax(0,1fr)] gap-2.5">
              <dt className={LINE_LABEL}>{label}</dt>
              <dd className="m-0">{text}</dd>
            </div>
          ))}
        </dl>
        <figure className="m-0 flex flex-col gap-1.5">
          <StepImageFrame slug={slug} step={number} alt={title} />
          <figcaption className="text-sm text-fg2">{title}</figcaption>
        </figure>
      </li>
    </Card>
  )
}
