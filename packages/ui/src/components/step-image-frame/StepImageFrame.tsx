'use client'

import { cn } from '@rotra/ui/cn'
import { Icon } from '@rotra/ui/icon'
import { useEffect, useRef, useState } from 'react'

export type StepImageFrameProps = {
  /** The tutorial slug: pictures are served at /tutorials/<slug>/<nn>-<width>.webp */
  slug: string
  /** The step number, from 1 */
  step: number
  alt: string
  /** Makes the frame a button that opens the picture large (the expand corner shows on hover) */
  onOpen?: () => void
  /** Called when the picture fails to load, after the frame switches to its failed state */
  onError?: () => void
  className?: string
}

/**
 * The picture box of one tutorial step. It always reserves its aspect ratio (4:3 under 900 px,
 * 16:10 from 900 px), so a picture that loads later never moves the page, and pulses as a skeleton
 * until then. The picture is requested only once the frame comes within 300 px of the viewport.
 * The pictures themselves are the part of the screen around the tapped control (cropped by
 * apps/e2e/src/scripts/tutorials-capture.ts), so the frame draws nothing over them. With `onOpen`
 * the frame is a button (cursor zoom-in, an expand corner on hover) that opens the picture large.
 * When the picture fails to load (missing file, or not cached while offline) the frame keeps its
 * box and shows the alt text with "Picture not available".
 */
export function StepImageFrame({
  slug,
  step,
  alt,
  onOpen,
  onError,
  className,
}: StepImageFrameProps) {
  const ref = useRef<HTMLElement>(null)
  const [near, setNear] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const nn = String(step).padStart(2, '0')
  const base = `/tutorials/${slug}/${nn}`
  const src375 = `${base}-375.webp`
  const src1280 = `${base}-1280.webp`

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (!('IntersectionObserver' in window)) {
      setNear(true)
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true)
          io.disconnect()
        }
      },
      { rootMargin: '300px 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  const Comp = onOpen && !failed ? 'button' : 'div'
  return (
    <Comp
      ref={ref as never}
      {...(Comp === 'button'
        ? {
            type: 'button' as const,
            onClick: onOpen,
            'aria-label': `${alt}. Open the picture larger`,
          }
        : {})}
      className={cn(
        'group relative block aspect-[4/3] w-full overflow-hidden rounded-lg border border-border bg-surface p-0 text-left min-[900px]:aspect-[16/10]',
        Comp === 'button' &&
          'cursor-zoom-in focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        className,
      )}
    >
      {!loaded && !failed ? (
        <span
          aria-hidden
          className="absolute inset-0 animate-[pulse_1.2s_infinite] bg-border motion-reduce:animate-none"
        />
      ) : null}
      {failed ? (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 p-3 text-center">
          <span className="text-sm text-fg2">{alt}</span>
          <span className="text-xs text-fg2">Picture not available</span>
        </span>
      ) : null}
      {near && !failed ? (
        <picture>
          <source media="(min-width: 900px)" srcSet={src1280} />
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
              setFailed(true)
              onError?.()
            }}
            className={cn(
              'absolute inset-0 size-full object-cover transition-opacity duration-200 motion-reduce:transition-none',
              loaded ? 'opacity-100' : 'opacity-0',
            )}
          />
        </picture>
      ) : null}
      {Comp === 'button' ? (
        <span
          aria-hidden
          className="absolute right-2 bottom-2 grid size-8 place-items-center rounded-lg border border-border bg-surface/80 text-fg opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none touch:opacity-100"
        >
          <Icon name="expand" />
        </span>
      ) : null}
    </Comp>
  )
}
