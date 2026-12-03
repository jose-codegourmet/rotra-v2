'use client'

import { useTutorials } from '@rotra/data/tutorial/useTutorials'
import { Card } from '@rotra/ui/card'
import { Icon } from '@rotra/ui/icon'
import { PageHeader } from '@rotra/ui/page-header'
import { Skeleton } from '@rotra/ui/skeleton'
import { TutorialGroupCard } from '@rotra/ui/tutorial-group-card'
import { useRouter } from 'next/navigation'
import { QueryError } from '@/app/(operator)/_components/query-error/QueryError'

/** Row counts of the five group-card skeletons: same two-column grid and row height as the loaded index. */
const GROUP_SKELETON_ROWS = [5, 4, 6, 3, 4]

/**
 * Q-TUTORIALS (rotra-queue.html viewTutorials): heading, the FAQ card, then the five topic groups
 * in content order, two columns from 900 px and stacked on phones. Static content, the same in
 * mock and real mode.
 */
export function TutorialsIndex() {
  const router = useRouter()
  const query = useTutorials()
  const content = query.data
  const faqCount = content?.faq.length ?? 0

  return (
    <main className="px-page pt-5 pb-[120px]">
      <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5">
        <PageHeader
          title="Tutorials"
          description="Step-by-step guides for the Queue Master. They stay readable offline."
        />
        {query.isError ? (
          <QueryError query={query} title="Couldn't load the tutorials." />
        ) : !content ? (
          <div
            role="status"
            aria-busy
            aria-label="Loading the tutorials"
            className="flex flex-col gap-5"
          >
            <Skeleton className="h-16 rounded-lg" />
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 min-[900px]:grid-cols-2 min-[900px]:items-start">
              {GROUP_SKELETON_ROWS.map((rows, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder blocks
                <Card key={i} className="flex flex-col gap-2">
                  <Skeleton className="h-5 w-3/5" />
                  <Skeleton className="h-3.5 w-4/5" />
                  <div className="mt-1.5 flex flex-col">
                    {Array.from({ length: rows }, (_, r) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder rows
                      <div
                        key={r}
                        className="flex min-h-12 items-center border-t border-border first:border-t-0"
                      >
                        <Skeleton className="h-4 w-2/3" />
                      </div>
                    ))}
                  </div>
                </Card>
              ))}
            </div>
          </div>
        ) : (
          <>
            <Card
              asChild
              className="flex min-h-16 w-full cursor-pointer items-center gap-3 text-left text-fg transition-colors hover:border-accent focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              <button type="button" onClick={() => router.push('/tutorials/faq')}>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <b>FAQ</b>
                  <span className="text-sm text-fg2">
                    {faqCount} {faqCount === 1 ? 'question' : 'questions'}
                  </span>
                </span>
                <Icon name="forward" size={18} className="flex-none text-fg2" />
              </button>
            </Card>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 min-[900px]:grid-cols-2 min-[900px]:items-start">
              {content.groups.map((group) => (
                <TutorialGroupCard
                  key={group.id}
                  title={group.title}
                  description={group.description}
                  rows={content.tutorials
                    .filter((t) => t.group === group.id)
                    .map((t) => ({
                      slug: t.slug,
                      title: t.title,
                      stepCount: t.steps.length,
                      hasFaq: t.hasFaq,
                      status: t.status,
                    }))}
                  onOpen={(slug) => router.push(`/tutorials/${slug}`)}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </main>
  )
}
