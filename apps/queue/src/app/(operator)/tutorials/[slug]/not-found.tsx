import { EmptyState } from '@rotra/ui/empty-state'
import Link from 'next/link'

/** Unknown tutorial slug (Q-TUTORIAL): the screen doc's not-found state, "Page not found" / "Back to app". */
export default function TutorialNotFound() {
  return (
    <main className="mx-auto max-w-[860px] px-4 pt-5">
      <EmptyState title="Page not found" action={<Link href="/">Back to app</Link>} />
    </main>
  )
}
