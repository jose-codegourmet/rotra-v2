import { paymentPlayers } from '@rotra/data/fixtures/financials'
import { clubPlayers } from '@rotra/data/fixtures/players'
import { queueSessionFixtures } from '@rotra/data/fixtures/queueSessions'
import { sessionHistorySpecs } from '@rotra/data/fixtures/session-history'
import { sessionWaitlistFixture } from '@rotra/data/fixtures/session-waitlist'
import type { PlayingLevel } from '@rotra/data/player/types'
import { profilePictureSrc } from '@rotra/ui/profile-picture'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { fn } from 'storybook/test'
import { RosterPanel, type RosterPanelPlayer, type RosterPanelProps } from './RosterPanel'

// The tonight fixture: 17 players, Dexter missing a level, 13 present, 4 courts × 8 players.
const tonight = queueSessionFixtures.sessions[0]
if (!tonight) throw new Error('Session fixture missing')
const courtCount = queueSessionFixtures.courts.filter((c) => c.sessionId === tonight.id).length
const CAPACITY = courtCount * tonight.playersPerCourt

const paidByClubPlayer = new Map(paymentPlayers.map((p) => [p.clubPlayerId, Boolean(p.paid)]))
const playedHere = new Set(
  sessionHistorySpecs.flatMap((spec) =>
    spec.players.map((n) => clubPlayers[n - 1]?.id).filter((id): id is string => Boolean(id)),
  ),
)

const rosterPlayers: RosterPanelPlayer[] = queueSessionFixtures.roster.map((r) => {
  const p = clubPlayers.find((x) => x.id === r.clubPlayerId)
  if (!p) throw new Error('Club player fixture missing')
  return {
    id: r.id,
    name: r.nameSnapshot,
    identity: p.identity,
    suggestion: p.playingLevel,
    level: r.level,
    present: r.present,
    paid: paidByClubPlayer.get(p.id) ?? false,
    returning: playedHere.has(p.id),
  }
})

const mixedIdentityPlayers: RosterPanelPlayer[] = rosterPlayers.map((p, i) => ({
  ...p,
  identity: i % 5 === 0 ? 'guest' : i % 7 === 0 ? 'pending' : p.identity,
}))

const noBeginnerPlayers: RosterPanelPlayer[] = rosterPlayers.map((p) => ({
  ...p,
  level: p.level?.startsWith('beginner') ? 'intermediate_mid' : p.level,
}))

function Demo(props: RosterPanelProps) {
  const [players, setPlayers] = useState(props.players)
  const [levelTab, setLevelTab] = useState(props.levelTab ?? 'all')
  const [groupBy, setGroupBy] = useState(props.groupBy ?? 'none')
  const [view, setView] = useState(props.view ?? 'list')
  const patch = (id: string, change: Partial<RosterPanelPlayer>) =>
    setPlayers((list) => list.map((p) => (p.id === id ? { ...p, ...change } : p)))
  return (
    <RosterPanel
      {...props}
      players={players}
      levelTab={levelTab}
      groupBy={groupBy}
      view={view}
      onLevelTabChange={(tab) => {
        setLevelTab(tab)
        props.onLevelTabChange?.(tab)
      }}
      onGroupByChange={(next) => {
        setGroupBy(next)
        props.onGroupByChange?.(next)
      }}
      onViewChange={(next) => {
        setView(next)
        props.onViewChange?.(next)
      }}
      onMarkAllPresent={() => {
        setPlayers((list) => list.map((p) => ({ ...p, present: true })))
        props.onMarkAllPresent()
      }}
      onMarkAllAbsent={() => {
        setPlayers((list) => list.map((p) => ({ ...p, present: false })))
        props.onMarkAllAbsent()
      }}
      onLevelChange={(id, level: PlayingLevel) => {
        patch(id, { level })
        props.onLevelChange(id, level)
      }}
      onPresentChange={(id, present) => {
        patch(id, { present })
        props.onPresentChange(id, present)
      }}
      onRemove={(id) => {
        setPlayers((list) => list.filter((p) => p.id !== id))
        props.onRemove(id)
      }}
    />
  )
}

const meta = {
  title: 'Queue/RosterPanel',
  component: RosterPanel,
  decorators: [
    (Story) => (
      <div className="max-w-4xl">
        <Story />
      </div>
    ),
  ],
  args: {
    players: rosterPlayers,
    capacity: CAPACITY,
    onMarkAllPresent: fn(),
    onMarkAllAbsent: fn(),
    onAddPlayer: fn(),
    onOpenProfile: fn(),
    onLevelChange: fn(),
    onPresentChange: fn(),
    onRemove: fn(),
  },
  render: (args) => <Demo {...args} />,
} satisfies Meta<typeof RosterPanel>

export default meta
type Story = StoryObj<typeof meta>

/** 17 of 32 slots, Dexter needs a level, 13 present */
export const Tonight: Story = {}
export const Empty: Story = { args: { players: [] } }
export const AllPresent: Story = {
  args: { players: rosterPlayers.map((p) => ({ ...p, present: true })) },
}
export const FullWithWaitlist: Story = {
  args: {
    players: rosterPlayers,
    capacity: rosterPlayers.length,
    waitlistCount: sessionWaitlistFixture.length,
  },
}
/** The roster is still loading: heading and Skeleton rows, no meter or actions. */
export const Loading: Story = { args: { players: [], loading: true } }
/** After the session started: levels are text, "LEVEL · Change it in Edit player", no select. */
export const Locked: Story = {
  args: {
    players: rosterPlayers.map((p) => ({
      ...p,
      level: p.level ?? ('intermediate_mid' as const),
    })),
    levelsLocked: true,
  },
}
export const Phone: Story = { globals: { viewport: { value: 'phone' } } }
export const PhoneLevelMenu: Story = {
  args: { levelTab: 'advanced' },
  globals: { viewport: { value: 'phone' } },
}
export const Desktop: Story = { globals: { viewport: { value: 'desktop' } } }

/** Before Start session: no Present switches on rows or cards. */
export const BeforeStart: Story = { args: { showPresence: false } }
export const ReadOnly: Story = { args: { ...Locked.args, readOnly: true } }

export const Grid: Story = { args: { view: 'grid' } }
/** 640 px and narrower: two columns of compact cards (picture on top, remove × in the corner). */
export const GridPhone: Story = {
  args: { view: 'grid' },
  globals: { viewport: { value: 'phone' } },
}
export const GridPhoneLight: Story = {
  args: { view: 'grid' },
  globals: { viewport: { value: 'phone' }, theme: 'light' },
}
/** After Start: Present / Away text centred, levels fixed, no remove ×. */
export const GridPhoneLocked: Story = {
  args: { ...Locked.args, view: 'grid' },
  globals: { viewport: { value: 'phone' } },
}
export const GridPhoneLockedLight: Story = {
  args: { ...Locked.args, view: 'grid' },
  globals: { viewport: { value: 'phone' }, theme: 'light' },
}
/** From 641 px up the grid is unchanged. */
export const GridDesktop: Story = {
  args: { view: 'grid' },
  globals: { viewport: { value: 'desktop' } },
}
export const GridDesktopLight: Story = {
  args: { view: 'grid' },
  globals: { viewport: { value: 'desktop' }, theme: 'light' },
}
export const TabAdvanced: Story = { args: { levelTab: 'advanced' } }
export const TabIntermediate: Story = { args: { levelTab: 'intermediate' } }
export const TabBeginner: Story = { args: { levelTab: 'beginner' } }
export const TabNoLevel: Story = { args: { levelTab: 'none' } }
export const EmptyLevelTab: Story = {
  args: { players: noBeginnerPlayers, levelTab: 'beginner' },
}
export const GroupBySkill: Story = { args: { groupBy: 'skill' } }
export const GroupByAvailability: Story = { args: { groupBy: 'avail' } }
export const GroupByReturning: Story = { args: { groupBy: 'prior' } }
export const GroupByProfile: Story = {
  args: { players: mixedIdentityPlayers, groupBy: 'profile' },
}
export const GroupByPayment: Story = { args: { groupBy: 'paid' } }
export const GroupBySkillGrid: Story = { args: { groupBy: 'skill', view: 'grid' } }
export const LockedGrid: Story = { args: { ...Locked.args, view: 'grid' } }

const picturePlayers = rosterPlayers.map((p, index) => ({
  ...p,
  photoUrl:
    index === 1 ? 'data:image/png;base64,invalid' : profilePictureSrc('character:a', p.id, p.name),
}))
export const WithPictures: Story = { args: { players: picturePlayers } }
export const WithPicturesGrid: Story = { args: { players: picturePlayers, view: 'grid' } }
export const WithPicturesGridPhone: Story = {
  args: { players: picturePlayers, view: 'grid' },
  globals: { viewport: { value: 'phone' } },
}

// #735: Move to waitlist on rows and cards, and the summary with expected games, over capacity.
export const WithMoveToWaitlist: Story = {
  args: { showPresence: false, onStepDown: fn(), expectedGames: { low: 5, high: 7 } },
}
export const WithMoveToWaitlistGrid: Story = {
  args: { ...WithMoveToWaitlist.args, view: 'grid' },
}
export const OverCapacity: Story = {
  args: {
    showPresence: false,
    capacity: rosterPlayers.length - 1,
    waitlistCount: sessionWaitlistFixture.length,
    onStepDown: fn(),
    expectedGames: { low: 4, high: 6 },
  },
}
export const OverCapacityLight: Story = { ...OverCapacity, globals: { theme: 'light' } }

// D-2026-12-03-01 (#1216): 4 reserved slots. 14 of 24 confirmed: "4 reserved · 6 left before the
// waitlist" and the row "Reserved · 4 · held by you" with Release one / Release all (D-RELEASE-RESERVED).
export const ReservedSlots: Story = {
  args: {
    players: rosterPlayers.slice(0, 14),
    capacity: 24,
    reservedSlots: 4,
    waitlistCount: 2,
    waitlistFillable: 2,
    showPresence: false,
    onReleaseReserved: fn(),
    expectedGames: { low: 5, high: 7 },
  },
}
export const ReservedSlotsLight: Story = { ...ReservedSlots, globals: { theme: 'light' } }
/** Every ordinary slot taken, 4 reserved left: "0 left before the waitlist", never Full. */
export const ReservedSlotsOrdinaryFull: Story = {
  args: { ...ReservedSlots.args, players: rosterPlayers.slice(0, 16), capacity: 20 },
}
export const ReservedSlotsOrdinaryFullLight: Story = {
  ...ReservedSlotsOrdinaryFull,
  globals: { theme: 'light' },
}
/** Once live the reserved slots were released at Start: no row, no reserved count. */
export const ReservedSlotsLocked: Story = {
  args: { ...ReservedSlots.args, levelsLocked: true, showPresence: true },
}
