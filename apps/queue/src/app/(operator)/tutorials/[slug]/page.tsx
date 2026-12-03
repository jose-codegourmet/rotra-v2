import { TutorialPage } from '../_components/tutorial-page/TutorialPage'

export default async function TutorialRoute(props: { params: Promise<{ slug: string }> }) {
  const { slug } = await props.params
  return <TutorialPage slug={slug} />
}
