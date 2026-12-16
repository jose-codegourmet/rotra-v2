'use client'

import { stepImagePath } from '@rotra/data/tutorial/images'
import { useMediaQuery } from '@rotra/ui/hooks/use-media-query'
import { usePhotoViewer } from '@rotra/ui/hooks/use-photo-viewer'
import { Icon } from '@rotra/ui/icon'
import { PhotoViewer } from '@rotra/ui/photo-viewer'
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

const PHONE_PICTURE = '(max-width: 899px)'

/**
 * One numbered step of a tutorial (Q-TUTORIAL, December 4 and 9, 2026): a numbered rail with a line to the next
 * step, the title, the Tap sentence as the lead, then Happens and Check as quiet notes, then the
 * picture (StepImageFrame) which opens large in the PhotoViewer on tap. The parent renders the <ol>.
 */
export function TutorialStep({ number, title, tap, happens, check, slug }: TutorialStepProps) {
  const photo = usePhotoViewer()
  const phone = useMediaQuery(PHONE_PICTURE)
  const notes = [
    ['Happens', 'forward', happens],
    ['Check', 'check', check],
  ] as const
  return (
    <li className="group grid grid-cols-[32px_minmax(0,1fr)] gap-x-3.5 pb-7 last:pb-0">
      <div aria-hidden className="flex flex-col items-center gap-1.5">
        <span className="grid size-8 flex-none place-items-center rounded-full border-[1.5px] border-accent bg-surface text-sm font-extrabold text-accent tabular-nums">
          {number}
        </span>
        <span className="w-0.5 flex-1 rounded-full bg-border group-last:hidden" />
      </div>
      <div className="flex min-w-0 flex-col gap-2.5 pt-[5px]">
        <h2 className="text-[17px] font-bold leading-[22px]">{title}</h2>
        <p className="m-0 text-[15px] leading-normal">{tap}</p>
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {notes.map(([label, icon, text]) => (
            <li key={label} className="flex items-start gap-2 text-sm leading-normal text-fg2">
              <Icon name={icon} size={16} className="mt-[3px] flex-none text-accent" />
              <span>
                <span className="sr-only">{label}: </span>
                {text}
              </span>
            </li>
          ))}
        </ul>
        <figure className="m-0 mt-1">
          <StepImageFrame
            slug={slug}
            step={number}
            alt={title}
            onOpen={() =>
              photo.show({
                src: stepImagePath(slug, number, phone ? 375 : 1280),
                name: '',
                label: title,
              })
            }
          />
        </figure>
        {photo.viewerProps ? (
          <PhotoViewer
            {...photo.viewerProps}
            frame={phone ? 'classic' : 'wide'}
            caption={`${number}. ${title}`}
          />
        ) : null}
      </div>
    </li>
  )
}
