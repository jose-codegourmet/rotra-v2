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
          <QueryError
            query={query.isError ? query : content}
            title="Couldn't load the tutorial."
          />
        ) : !tutorial || !content.data ? (
          <div
            role="status"
            aria-busy
            aria-label="Loading the tutorial"
            className="flex flex-col gap-5"
          >
            <Skeleton className="h-8 w-24 rounded-md" />
            <Skeleton className="h-20 rounded-lg" />
            <Skeleton className="h-96 rounded-lg" />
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
