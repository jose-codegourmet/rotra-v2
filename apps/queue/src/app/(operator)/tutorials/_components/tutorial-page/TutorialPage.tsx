'use client'

import { nextTutorial } from '@rotra/data/tutorial/images'
import { useTutorial } from '@rotra/data/tutorial/useTutorial'
import { useTutorials } from '@rotra/data/tutorial/useTutorials'
import { Button } from '@rotra/ui/button'
import { Card } from '@rotra/ui/card'
import { EmptyState } from '@rotra/ui/empty-state'
import { NextTutorialLink } from '@rotra/ui/next-tutorial-link'
import { Skeleton } from '@rotra/ui/skeleton'
import { TutorialHeader } from '@rotra/ui/tutorial-header'
import { TutorialStep } from '@rotra/ui/tutorial-step'
import { notFound, useRouter } from 'next/navigation'
import { QueryError } from '@/app/(operator)/_components/query-error/QueryError'

/**
 * Q-TUTORIAL (rotra-queue.html viewTutorial): back link, title and meta line, the ordered steps,
 * then the Next tutorial card (none on the last tutorial) and Back to Tutorials. An unknown slug
 * renders the route's not-found page.
 */
export function TutorialPage({ slug }: { slug: string }) {
  const router = useRouter()
  const content = useTutorials()
  const query = useTutorial(slug)
  const tutorial = query.data
  const next = content.data && tutorial ? nextTutorial(content.data, tutorial.slug) : null
  const back = () => router.push('/tutorials')

  if (query.isSuccess && tutorial === null) notFound()

  return (
    <main className="px-page pt-5 pb-[120px]">
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-5">
        {query.isError || content.isError ? (
          <QueryError query={query.isError ? query : content} title="Couldn't load the tutorial." />
        ) : !tutorial || !content.data ? (
          <div
            role="status"
            aria-busy
            aria-label="Loading the tutorial"
            className="flex flex-col gap-5"
          >
            <Skeleton className="h-8 w-24 rounded-md" />
            <div className="flex flex-col gap-1.5">
              <Skeleton className="h-8 w-3/4" />
              <Skeleton className="h-3.5 w-1/2" />
              <Skeleton className="h-4 w-full" />
            </div>
            <div className="flex flex-col gap-4">
              {[1, 2, 3].map((n) => (
                <Card key={n} className="flex flex-col gap-3">
                  <div className="flex items-center gap-3">
                    <Skeleton className="size-8 flex-none rounded-full" />
                    <Skeleton className="h-4 w-1/2" />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-4/5" />
                  </div>
                  <Skeleton className="aspect-[3/4] w-full rounded-lg min-[900px]:aspect-[16/10]" />
                </Card>
              ))}
            </div>
          </div>
        ) : (
          <>
            <TutorialHeader
              title={tutorial.title}
              stepCount={tutorial.steps.length}
              groupTitle={content.data.groups.find((g) => g.id === tutorial.group)?.title ?? ''}
              summary={tutorial.summary || undefined}
              onBack={back}
            />
            {tutorial.steps.length ? (
              <ol className="m-0 flex list-none flex-col gap-4 p-0">
                {tutorial.steps.map((step) => (
                  <TutorialStep
                    key={step.number}
                    number={step.number}
                    title={step.title}
                    tap={step.tap}
                    happens={step.happens}
                    check={step.check}
                    slug={tutorial.slug}
                  />
                ))}
              </ol>
            ) : (
              <Card>
                <EmptyState>Steps coming.</EmptyState>
              </Card>
            )}
            <div className="flex flex-col gap-5">
              {next ? (
                <NextTutorialLink
                  title={next.title}
                  onOpen={() => router.push(`/tutorials/${next.slug}`)}
                />
              ) : null}
              <Button variant="ghost" onClick={back}>
                Back to Tutorials
              </Button>
            </div>
          </>
        )}
      </div>
    </main>
  )
}
