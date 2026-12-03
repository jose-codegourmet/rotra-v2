'use client'

import { cn } from '@rotra/ui/cn'
import { useState } from 'react'

export type StepImageFrameProps = {
  /** The tutorial slug: pictures are served at /tutorials/<slug>/<nn>-<width>.webp */
  slug: string
  /** The step number, from 1 */
  step: number
  alt: string
  /** Called when the picture fails to load; the dashed placeholder stays (failed state: #1230) */
  onError?: () => void
  className?: string
}

/**
 * The picture box of one tutorial step. It always reserves its aspect ratio (3:4 under 900 px, 16:10
 * from 900 px), so a picture that loads later never moves the page. Until the picture loads, or when
 * it is missing, the frame is a dashed placeholder naming the file; once loaded the border is solid.
 */
export function StepImageFrame({ slug, step, alt, onError, className }: StepImageFrameProps) {
  const [loaded, setLoaded] = useState(false)
  const nn = String(step).padStart(2, '0')
  const base = `/tutorials/${slug}/${nn}`
  const src375 = `${base}-375.webp`
  const src1280 = `${base}-1280.webp`

  return (
    <div
      className={cn(
        'relative grid aspect-[3/4] place-items-center overflow-hidden rounded-lg border-[1.5px] bg-bg min-[900px]:aspect-[16/10]',
        loaded ? 'border-solid border-border' : 'border-dashed border-border-strong',
        className,
      )}
    >
      {loaded ? null : (
        <>
          <span
            aria-hidden
            className="p-3 text-center font-mono text-xs text-fg2 [overflow-wrap:anywhere] min-[900px]:hidden"
          >
            {src375}
          </span>
          <span
            aria-hidden
            className="hidden p-3 text-center font-mono text-xs text-fg2 [overflow-wrap:anywhere] min-[900px]:block"
          >
            {src1280}
          </span>
        </>
      )}
      <picture>
        <source media="(min-width: 900px)" srcSet={src1280} />
        {/* biome-ignore lint/a11y/useAltText: alt is a required prop of this component */}
        <img
          ref={(img) => {
            if (img?.complete && img.naturalWidth > 0) setLoaded(true)
          }}
          src={src375}
          alt={alt}
          loading="lazy"
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={() => {
            setLoaded(false)
            onError?.()
          }}
          className={cn(
            'absolute inset-0 size-full object-cover',
            loaded ? 'opacity-100' : 'opacity-0',
          )}
        />
      </picture>
    </div>
  )
}
