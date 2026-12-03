import { Card } from '@rotra/ui/card'
import { Chip } from '@rotra/ui/chip'
import { cn } from '@rotra/ui/cn'
import { useId } from 'react'

export type TutorialGroupRow = {
  slug: string
  title: string
  stepCount: number
  hasFaq: boolean
  status: 'published' | 'stub'
}

export type TutorialGroupCardProps = {
  title: string
  description: string
  rows: TutorialGroupRow[]
  onOpen: (slug: string) => void
}

function stepsLabel(row: TutorialGroupRow) {
  if (row.status === 'stub') return 'Coming soon'
  if (row.stepCount === 0) return 'Steps coming'
  return `${row.stepCount} ${row.stepCount === 1 ? 'step' : 'steps'}`
}

/** One topic group on the Queue Tutorials index: title, description and a row per tutorial. */
export function TutorialGroupCard({ title, description, rows, onOpen }: TutorialGroupCardProps) {
  const headingId = useId()
  return (
    <Card asChild className="flex flex-col gap-2">
      <section aria-labelledby={headingId}>
        <h2 id={headingId} className="text-lg font-bold">
          {title}
        </h2>
        <p className="text-sm text-fg2">{description}</p>
        {rows.length === 0 ? (
          <p className="mt-1.5 text-sm text-fg2">No tutorials yet.</p>
        ) : (
          <ul className="mt-1.5 m-0 flex list-none flex-col p-0">
            {rows.map((row) => (
              <li key={row.slug} className="border-t border-border first:border-t-0">
                <button
                  type="button"
                  disabled={row.status === 'stub'}
                  onClick={() => onOpen(row.slug)}
                  className={cn(
                    'flex min-h-12 w-full cursor-pointer items-center gap-2.5 rounded-sm border-0 bg-transparent px-1 py-2.5 text-left text-fg',
                    'transition-colors motion-reduce:transition-none hover:not-disabled:bg-elev focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
                    'disabled:cursor-default disabled:text-fg2',
                  )}
                >
                  <span className="min-w-0 flex-1 font-semibold">{row.title}</span>
                  {row.hasFaq ? <Chip>FAQ</Chip> : null}
                  <span className="text-sm whitespace-nowrap text-fg2 tabular-nums">
                    {stepsLabel(row)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Card>
  )
}
