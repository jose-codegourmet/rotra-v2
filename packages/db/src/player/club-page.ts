import 'server-only'
import { MOCK_COOKIE_PREFIX } from '@rotra/api-proxy/data-mode'
import { clubSessionStatus, projectMember, sessionPageKept } from '@rotra/data/club-page/rules'
import type { ClubPageMember, ClubPageSessionStatus } from '@rotra/data/club-page/types'
import { resolveProfileBanner } from '@rotra/data/profile-banner/rules'
import { readShownProfileBanners } from '../admin/profile-banners'
import { loadAccountContext } from '../auth/account-context'
import { type CookieAdapter, verifySubject } from '../auth/supabase'
import { prisma } from '../client/prisma'
import { levelCodeFor } from '../queue/session-store'
import { ServiceError } from '../service/errors'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The club page read's body: masking is applied here, so a masked full name never leaves the server. */
export type ClubPageDto = {
  club: {
    id: string
    name: string
    initials: string
    logoUrl: string | null
    city: string
  }
  signedIn: boolean
  /** The signed-in viewer has a current (not removed) row in this club: Leave club (#766) */
  viewerIsMember: boolean
  members: ClubPageMember[]
  sessions: {
    id: string
    title: string
    startsAt: number
    endsAt: number
    status: ClubPageSessionStatus
    /** Null when the public page is gone (deleted by retention, or a done session past three months) */
    slug: string | null
  }[]
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('')
}

/** The signed-in Player app account, or null for a visitor. Mock markers are never accepted. */
export async function optionalPlayerId(cookies: CookieAdapter) {
  const verified = await verifySubject(
    {
      getAll: () => cookies.getAll().filter((c) => !c.name.startsWith(MOCK_COOKIE_PREFIX)),
      setAll: (values, headers) => cookies.setAll(values, headers),
    },
    'player',
  )
  const context = verified ? await loadAccountContext(verified, 'player') : null
  return context?.playerId ?? null
}

/**
 * P-CLUB-PAGE / P-CLUB-MEMBERS (#737): the club, its registered members and its sessions. No table
 * is added (identity.md › Public club page reads). Members are `club_players` rows that are not
 * removed, linked to a claimed profile (guests and unclaimed profiles never appear). Masking
 * follows D-2026-12-15-01 for the viewer: a visitor sees Public members by name and the rest masked,
 * a signed-in player sees all but always-private members. Members hidden from Player Information
 * are left out (D-2026-11-12-01).
 */
export async function readClubPage(clubId: string, viewerId: string | null): Promise<ClubPageDto> {
  if (!UUID.test(clubId)) throw new ServiceError('not_found')
  const club = await prisma.club.findUnique({
    where: { id: clubId },
    select: {
      id: true,
      name: true,
      logoRef: true,
      foundingLocation: { select: { displayName: true } },
    },
  })
  if (!club) throw new ServiceError('not_found')
  const [rows, sessions, viewerRow, shownBanners] = await Promise.all([
    prisma.clubPlayer.findMany({
      where: {
        clubId,
        removedAt: null,
        playerId: { not: null },
        player: { profileState: 'claimed', hiddenFromDirectory: false },
      },
      select: {
        id: true,
        playerId: true,
        displayName: true,
        player: {
          select: {
            fullName: true,
            nickname: true,
            avatarRef: true,
            profileVisibility: true,
            banner: { select: { id: true, image: true } },
          },
        },
        assessments: { orderBy: { assessedAt: 'desc' }, take: 1, select: { skillLevelId: true } },
      },
    }),
    prisma.queueSession.findMany({
      where: { clubId, state: { notIn: ['cancelled', 'invalid'] } },
      orderBy: { scheduledStartAt: 'asc' },
      select: {
        id: true,
        title: true,
        state: true,
        scheduledStartAt: true,
        scheduledEndAt: true,
        publicSlug: true,
        publication: { select: { state: true } },
      },
    }),
    viewerId
      ? prisma.clubPlayer.findFirst({
          where: { clubId, playerId: viewerId, removedAt: null },
          select: { id: true },
        })
      : null,
    readShownProfileBanners(),
  ])
  const now = Date.now()
  const members = rows
    .flatMap((row) =>
      row.playerId && row.player
        ? [
            projectMember(
              {
                key: row.id,
                playerId: row.playerId,
                name: row.player.fullName || row.displayName,
                nickname: row.player.nickname,
                picture: row.player.avatarRef,
                level: levelCodeFor(row.assessments[0]?.skillLevelId ?? null),
                // Public like the picture, so masked members keep it too (as in mock mode).
                ...resolveProfileBanner(
                  row.player.banner?.id ?? null,
                  () => row.player?.banner ?? undefined,
                  shownBanners,
                ),
              },
              row.player.profileVisibility,
              viewerId,
            ),
          ]
        : [],
    )
    .sort((a, b) => a.name.localeCompare(b.name))
    // B-55: a masked member carries no level and no stable key, only their place in the list.
    .map((member, index) =>
      member.masked ? { ...member, key: `masked-${index}`, level: null } : member,
    )
  return {
    club: {
      id: club.id,
      name: club.name,
      initials: initials(club.name),
      logoUrl: club.logoRef,
      city: club.foundingLocation.displayName,
    },
    signedIn: !!viewerId,
    viewerIsMember: !!viewerRow,
    members,
    sessions: sessions.flatMap((s) => {
      const status = clubSessionStatus(s.state)
      if (!status) return []
      const endsAt = s.scheduledEndAt.getTime()
      const gone =
        s.publication?.state === 'deleted' || (status === 'done' && !sessionPageKept(endsAt, now))
      return [
        {
          id: s.id,
          title: s.title,
          startsAt: s.scheduledStartAt.getTime(),
          endsAt,
          status,
          slug: gone ? null : s.publicSlug,
        },
      ]
    }),
  }
}

/** The club's name for the page title, or null for an unknown club (the page is then not found). */
export async function clubPageName(clubId: string) {
  if (!UUID.test(clubId)) return null
  const club = await prisma.club.findUnique({ where: { id: clubId }, select: { name: true } })
  return club?.name ?? null
}
