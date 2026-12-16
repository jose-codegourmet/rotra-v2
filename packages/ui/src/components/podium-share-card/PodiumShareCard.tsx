'use client'

import { cn } from '@rotra/ui/cn'
import { Icon } from '@rotra/ui/icon'
import { pickChipClass } from '@rotra/ui/pick-chip/variants'
import { SegmentedControl } from '@rotra/ui/segmented-control'
import { SHARE_FORMATS, shareInitials } from '@rotra/ui/share-card/helpers'
import { ShareImage } from '@rotra/ui/share-image'
import { ShareImagePicker, type ShareImagePickerItem } from '@rotra/ui/share-image-picker'
import { RadioGroup } from 'radix-ui'
import { useState } from 'react'

/** One standings row, as the podium shows it: the full name and picture, never masked. */
export type PodiumSharePlayer = {
  /** Shared by players with the same wins and losses (1, 1, 2); only 1 to 3 can be shared */
  position: number
  name: string
  nickname?: string | null
  pictureUrl?: string | null
  wins: number
  losses: number
  /** Counted games */
  games: number
}

export type PodiumShareCardProps = {
  /** The published standings, best first; places past 3 are ignored */
  players: readonly PodiumSharePlayer[]
  sessionTitle: string
  /** “Thu, Oct 23” */
  dateLabel: string
  clubName: string
  /** The session page on its Leaderboard tab: the Link under OR, and the end of the shared message */
  link: string
  onCopy: () => void
  webShare?: boolean
  onDownloaded?: (item: ShareImagePickerItem) => void
  onShared?: () => void
  onError?: (message: string) => void
}

const PLACES = [
  { position: 1, short: '1st', tone: 'text-share-gold' },
  { position: 2, short: '2nd', tone: 'text-share-silver' },
  { position: 3, short: '3rd', tone: 'text-share-bronze' },
] as const

/**
 * Share podium (#1219, D-2026-12-15-02; rotra-player.html `podShareModel`): pick 1st, 2nd or 3rd
 * place, and the player when several share it, then the Story, Facebook post and Square images of
 * that player (picture, full name, session, date and club, the place big in its medal colour,
 * games and W–L; no QR), then OR and the Link. Share sends the images with “NAME finished 1st at
 * SESSION · CLUB. Played on ROTRA.” and the link. Put it in ShareDialog.
 */
export function PodiumShareCard({
  players,
  sessionTitle,
  dateLabel,
  clubName,
  link,
  onCopy,
  webShare,
  onDownloaded,
  onShared,
  onError,
}: PodiumShareCardProps) {
  const places = PLACES.map((place) => ({
    ...place,
    holders: players.filter((player) => player.position === place.position),
  }))
  const [picked, setPicked] = useState<number | null>(null)
  const [holder, setHolder] = useState(0)
  const place =
    places.find((option) => option.position === picked && option.holders.length) ??
    places.find((option) => option.holders.length)
  const player = place?.holders[holder] ?? place?.holders[0]
  if (!place || !player) return null
  const tied = place.holders.length > 1

  return (
    <div className="flex flex-col gap-3">
      <SegmentedControl
        aria-label="Place"
        className="self-center"
        value={String(place.position)}
        onChange={(value) => {
          setPicked(Number(value))
          setHolder(0)
        }}
        options={places.map((option) => ({
          value: String(option.position),
          label: `${option.short} place`,
          disabled: !option.holders.length,
        }))}
      />
      {tied ? (
        <RadioGroup.Root
          aria-label="Player"
          value={String(place.holders.indexOf(player))}
          onValueChange={(value) => setHolder(Number(value))}
          className="flex flex-wrap justify-center gap-2"
        >
          {place.holders.map((option, index) => (
            <RadioGroup.Item
              key={`${place.position}-${index}`}
              value={String(index)}
              className={pickChipClass}
            >
              <Icon name="check" size={14} className="hidden group-aria-checked:block" />
              {option.name}
            </RadioGroup.Item>
          ))}
        </RadioGroup.Root>
      ) : null}
      <ShareImagePicker
        shareTitle="Share podium"
        shareText={`${player.name} finished ${place.short} at ${sessionTitle} · ${clubName}. Played on ROTRA. ${link}`}
        pickHint="Tap an image to pick it."
        images={{ spot: player.pictureUrl }}
        link={link}
        linkLabel="Link"
        copyLabel="Copy link"
        onCopy={onCopy}
        webShare={webShare}
        onDownloaded={onDownloaded}
        onShared={onShared}
        onError={onError}
        items={SHARE_FORMATS.map(({ format, label, hint }) => {
          const square = format === 'square'
          return {
            id: format,
            label,
            hint,
            format,
            fileName: `rotra-podium-${place.short}-${format}`,
            image: (
              <ShareImage
                format={format}
                headline={player.name}
                subline={player.nickname ? `“${player.nickname}”` : undefined}
                spot={{ initials: shareInitials(player.name), imageUrl: player.pictureUrl }}
              >
                <div
                  className={cn(
                    'flex min-h-0 flex-1 flex-col text-left',
                    square ? 'justify-start gap-2' : 'justify-center-safe',
                    format === 'post' && 'gap-3',
                    format === 'story' && 'gap-3.5',
                  )}
                >
                  <h3
                    data-qr-text
                    className={cn(
                      'font-extrabold text-balance text-share-fg',
                      square ? 'text-[22px]' : 'text-[26px]',
                      // After the size: cn drops a line height set before a font size.
                      'leading-[1.15]',
                    )}
                  >
                    {sessionTitle}
                  </h3>
                  <p
                    data-qr-text
                    className={cn(
                      'text-share-muted',
                      square ? 'text-[13px]' : 'text-sm',
                      'leading-[1.4]',
                    )}
                  >
                    {dateLabel} · {clubName}
                  </p>
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 whitespace-nowrap">
                    <b
                      data-qr-text
                      className={cn(
                        'font-extrabold',
                        place.tone,
                        square ? 'text-[36px]' : 'text-[40px]',
                        'leading-[1.05]',
                      )}
                    >
                      {place.short} place
                    </b>
                    {tied ? (
                      <span
                        data-qr-text
                        className={cn('text-share-muted', square ? 'text-[13px]' : 'text-[15px]')}
                      >
                        shared {place.short}
                      </span>
                    ) : null}
                  </div>
                  <b
                    data-qr-text
                    className={cn('text-share-fg', square ? 'text-[15px]' : 'text-[18px]')}
                  >
                    {player.games} {player.games === 1 ? 'game' : 'games'} · {player.wins}–
                    {player.losses}
                  </b>
                </div>
              </ShareImage>
            ),
          }
        })}
      />
    </div>
  )
}
