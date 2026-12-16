import type { MatchCardFixture } from '@rotra/data/fixtures/match-cards'
import { queueGridFixtures } from '@rotra/data/fixtures/queue-grid'
import type { PlayerWait } from '@rotra/ui/player-face-button'
import { QueueSearchField } from '@rotra/ui/queue-search-field'
import type { SwapSlot } from '@rotra/ui/swap-sides-area'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { fn } from 'storybook/test'
import { matchHasPlayer, QueueGrid, type QueueGridMatch, type QueueGridProps } from './QueueGrid'

const matchFor = (c: MatchCardFixture): QueueGridMatch => ({
  id: c.match.id,
  matchNo: c.match.matchNo,
  format: c.match.format,
  origin: c.match.origin,
  manualProtected: c.match.manualProtected,
  status: c.status,
  teamA: c.teamA,
  teamB: c.teamB,
  onSelectPlayer: fn(),
  onStart: fn(),
  onEdit: fn(),
  onRemove: fn(),
})

const waiting = queueGridFixtures.waiting.map(matchFor)

const widthFor: Record<number, string> = {
  1: 'w-[343px]',
  2: 'w-[600px]',
  3: 'w-[860px]',
  4: 'w-[1100px]',
  5: 'w-[1232px]',
}

/** Applies moves and swaps locally so the keyboard and drag paths can be tried in Storybook. */
function LiveQueueGrid(props: QueueGridProps) {
  const [matches, setMatches] = useState(props.matches)
  const onMove = (matchId: string, toIndex: number) => {
    props.onMove(matchId, toIndex)
    setMatches((list) => {
      const from = list.findIndex((m) => m.id === matchId)
      if (from < 0 || from === toIndex) return list
      const next = [...list]
      const [item] = next.splice(from, 1)
      if (item) next.splice(toIndex, 0, item)
      return next
    })
  }
  const onSwapSides = (matchId: string, from: SwapSlot, to: SwapSlot) => {
    props.onSwapSides?.(matchId, from, to)
    setMatches((list) =>
      list.map((m) => {
        if (m.id !== matchId) return m
        const teamA = [...m.teamA],
          teamB = [...m.teamB]
        const side = (t: 'A' | 'B') => (t === 'A' ? teamA : teamB)
        const a = side(from.team)[from.index],
          b = side(to.team)[to.index]
        if (!a || !b) return m
        side(from.team)[from.index] = b
        side(to.team)[to.index] = a
        return { ...m, teamA, teamB }
      }),
    )
  }
  return (
    <QueueGrid
      {...props}
      matches={matches}
      onMove={onMove}
      onSwapSides={props.onSwapSides ? onSwapSides : undefined}
    />
  )
}

const meta = {
  title: 'Queue/QueueGrid',
  component: QueueGrid,
  args: { matches: waiting, onMove: fn(), onSwapSides: fn(), columns: 3, mode: 'grid' },
  decorators: [
    (Story, { args }) => (
      <div className={(args.columns && widthFor[args.columns]) || 'w-full'}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof QueueGrid>

export default meta
type Story = StoryObj<typeof meta>

export const OneColumn: Story = { args: { columns: 1 } }
export const TwoColumns: Story = { args: { columns: 2 } }
export const ThreeColumns: Story = { args: { columns: 3 } }
export const FourColumns: Story = { args: { columns: 4 } }
export const FiveColumns: Story = { args: { columns: 5 } }

export const ByWindowWidth: Story = {
  name: 'Columns from the grid width',
  args: { columns: undefined },
}
/** A wide page (about 1220 px, 1366 px window with the rail collapsed): five 220 px columns, no cap. */
export const WidePage: Story = {
  args: { columns: undefined },
  decorators: [
    (Story) => (
      <div className="w-[1218px]">
        <Story />
      </div>
    ),
  ],
}

export const ReorderByKeyboard: Story = {
  name: 'Reorder by keyboard (focus a ⠿ handle, then arrow keys)',
  render: (args) => <LiveQueueGrid {...args} />,
}

export const ReorderByDrag: Story = {
  name: 'Reorder by drag (mouse or touch on ⠿)',
  render: (args) => <LiveQueueGrid {...args} />,
}

export const SwitchSides: Story = {
  name: 'Switch sides (drag a player across, or ← / →)',
  render: (args) => <LiveQueueGrid {...args} />,
}

export const WithoutSwitchSides: Story = { args: { onSwapSides: undefined } }

const WAIT_CYCLE: PlayerWait[] = [
  { kind: 'minutes', minutes: 3 },
  { kind: 'minutes', minutes: 12 },
  { kind: 'minutes', minutes: 17 },
  { kind: 'on-court' },
  { kind: 'playing', courtLabel: 'Court 1', minutes: 4 },
  { kind: 'not-here' },
]

const waitingWithWaits = waiting.map((m, mi) => {
  const stamp = (players: QueueGridMatch['teamA'], offset: number) =>
    players.map((p, i) => ({
      ...p,
      wait: WAIT_CYCLE[(mi + offset + i) % WAIT_CYCLE.length] ?? { kind: 'minutes', minutes: 3 },
    }))
  return { ...m, teamA: stamp(m.teamA, 0), teamB: stamp(m.teamB, m.teamA.length) }
})

/** 3 / 12 / 17 min waits plus On court, Playing, and Not here on the same grid. */
export const WaitTimers: Story = {
  args: { matches: waitingWithWaits, columns: 3 },
}

export const Phone: Story = {
  args: { columns: 1, matches: waiting.slice(0, 4) },
  render: (args) => <LiveQueueGrid {...args} />,
  globals: { viewport: { value: 'phone' } },
}

export const Desktop: Story = {
  args: { columns: 5 },
  render: (args) => <LiveQueueGrid {...args} />,
  globals: { viewport: { value: 'desktop' } },
}

export const SearchHit: Story = { args: { searchText: waiting[0]?.teamA[0]?.name ?? '' } }
export const SearchMiss: Story = { args: { searchText: 'No such player' } }
export const SearchHitLight: Story = { ...SearchHit, globals: { theme: 'light' } }
export const SearchMissLight: Story = { ...SearchMiss, globals: { theme: 'light' } }

export const InteractiveSearch: Story = {
  render: (args) => {
    const [text, setText] = useState('')
    return (
      <div className="flex flex-col gap-3">
        <QueueSearchField
          value={text}
          onChange={setText}
          matchCount={args.matches.filter((match) => matchHasPlayer(match, text)).length}
        />
        <QueueGrid {...args} searchText={text} />
      </div>
    )
  },
}
export const InteractiveSearchLight: Story = { ...InteractiveSearch, globals: { theme: 'light' } }

const slideDecorators: Story['decorators'] = [
  (Story) => (
    <div className="w-[1100px] max-w-full">
      <Story />
    </div>
  ),
]

/** Slide mode (the default): one row, scroll snap per card, 450 px cards; the right edge fades while more cards wait. */
export const Slide: Story = {
  args: { mode: 'slide', columns: undefined },
  decorators: slideDecorators,
  render: (args) => <LiveQueueGrid {...args} />,
}

const scrollSlideTo =
  (position: 'middle' | 'end') =>
  async ({ canvasElement }: { canvasElement: HTMLElement }) => {
    const el = canvasElement.querySelector<HTMLElement>('[role="region"]')
    if (!el) return
    el.style.scrollBehavior = 'auto'
    el.scrollLeft = position === 'end' ? el.scrollWidth : (el.scrollWidth - el.clientWidth) / 2
  }

/** Scrolled to the middle: both edges fade. */
export const SlideMiddle: Story = { ...Slide, play: scrollSlideTo('middle') }
/** Scrolled to the end: only the left edge fades. */
export const SlideEnd: Story = { ...Slide, play: scrollSlideTo('end') }
export const SlideLight: Story = { ...Slide, globals: { theme: 'light' } }

/** One card: no fade, no scrolling. */
export const OneCard: Story = {
  args: { mode: 'slide', columns: undefined, matches: waiting.slice(0, 1) },
  decorators: slideDecorators,
}

export const SlidePhone: Story = {
  ...Slide,
  decorators: [],
  globals: { viewport: { value: 'phone' } },
}

/** Grid mode: tiles of 450 px or more, 2 columns on a 1000 px page, 1 column below. */
export const Grid: Story = {
  args: { mode: 'grid', columns: undefined },
  decorators: [
    (Story) => (
      <div className="w-[1000px] max-w-full">
        <Story />
      </div>
    ),
  ],
  render: (args) => <LiveQueueGrid {...args} />,
}
export const GridLight: Story = { ...Grid, globals: { theme: 'light' } }

/** The switch picks the view and keeps it on this device. */
export const SwitchKeptPerDevice: Story = {
  args: { mode: undefined, columns: undefined },
  decorators: slideDecorators,
  render: (args) => <LiveQueueGrid {...args} />,
}

/** Prepared matches (#1218): no status line, no Put on court, and no “marked ready” in the help. */
export const BeforeStart: Story = {
  args: {
    beforeStart: true,
    matches: waiting.slice(0, 3).map((m) => ({
      ...m,
      status: { kind: 'blocked' as const, reason: '' },
      onStart: undefined,
    })),
  },
}
export const BeforeStartLight: Story = { ...BeforeStart, globals: { theme: 'light' } }
