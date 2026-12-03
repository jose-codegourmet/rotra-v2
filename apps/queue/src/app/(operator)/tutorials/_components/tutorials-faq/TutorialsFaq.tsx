'use client'

import { useTutorials } from '@rotra/data/tutorial/useTutorials'
import { Button } from '@rotra/ui/button'
import { Card } from '@rotra/ui/card'
import { FaqItem } from '@rotra/ui/faq-item'
import { Icon } from '@rotra/ui/icon'
import { PageHeader } from '@rotra/ui/page-header'
import { Skeleton } from '@rotra/ui/skeleton'
import { useRouter } from 'next/navigation'
import { QueryError } from '@/app/(operator)/_components/query-error/QueryError'

/**
 * Q-FAQ (rotra-queue.html viewFaq): back link, heading, then one card per topic group that has an
 * entry, in content order; each entry links to the tutorial that shows it.
 */
export function TutorialsFaq() {
  const router = useRouter()
  const query = useTutorials()
  const content = query.data

  return (
    <main className="px-page pt-5 pb-[120px]">
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-5">
        <div>
          <Button variant="ghost" size="sm" onClick={() => router.push('/tutorials')}>
            <Icon name="back" />
            Tutorials
          </Button>
        </div>
        <PageHeader
          title="FAQ"
          description="Short answers. Each one links to the tutorial that shows it."
        />
        {query.isError ? (
          <QueryError query={query} title="Couldn't load the FAQ." />
        ) : !content ? (
          <div role="status" aria-busy aria-label="Loading the FAQ" className="flex flex-col gap-5">
            {[1, 2].map((n) => (
              <Card key={n} className="flex flex-col gap-3">
                <Skeleton className="h-5 w-2/5" />
                {[1, 2, 3].map((m) => (
                  <div
                    key={m}
                    className="flex flex-col gap-1.5 border-t border-border pt-3 first:border-t-0 first:pt-0"
                  >
                    <Skeleton className="h-4 w-4/5" />
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-8 w-40" />
                  </div>
                ))}
              </Card>
            ))}
          </div>
        ) : (
          content.groups
            .filter((group) => content.faq.some((entry) => entry.group === group.id))
            .map((group) => (
              <Card key={group.id} asChild className="flex flex-col gap-3">
                <section aria-labelledby={`faq-${group.id}`}>
                  <h2 id={`faq-${group.id}`}>{group.title}</h2>
                  {/* Own wrapper so the first entry under the heading has no divider (FaqItem's first:). */}
                  <div className="flex flex-col gap-3">
                    {content.faq
                      .filter((entry) => entry.group === group.id)
                      .map((entry) => {
                        const tutorial = content.tutorials.find((t) => t.slug === entry.tutorial)
                        return (
                          <FaqItem
                            key={entry.question}
                            question={entry.question}
                            answer={entry.answer}
                            tutorialTitle={tutorial?.title ?? entry.tutorial}
                            onOpenTutorial={() => router.push(`/tutorials/${entry.tutorial}`)}
                          />
                        )
                      })}
                  </div>
                </section>
              </Card>
            ))
        )}
      </div>
    </main>
  )
}
