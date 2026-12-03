# Tutorials

**Single source for the Queue Tutorials section.** The mockup's Tutorials block, and later the Queue app, read the Markdown in this folder; nothing about a tutorial is written anywhere else. Audience: the Queue Master. English only. Still images only.

A tutorial that contradicts a business module is a bug in the tutorial. The business modules under `docs/business_logic/product/queue/modules/` are the only source of rules; the screen docs and the app's own copy give the exact control names. Every **Tap**, **Happens** and **Check** sentence traces to a line in a module or to a control that exists in the app. Where a module and the app disagree, the tutorial follows the module and carries a `Note:` line under the step saying what differs.

## Folders

```text
docs/tutorials/
  README.md                 this file
  queue/
    faq.md                  one FAQ page, grouped by the five groups, each entry linking to its tutorial
    players/<slug>.md
    sessions/<slug>.md
    queues/<slug>.md
    skill/<slug>.md
    money/<slug>.md
```

## Groups and index order

The index order is the reading order; each tutorial's `Next:` is the slug that follows it here. The last tutorial of one group points to the first of the next.

| Group | Slugs, in order |
|---|---|
| players | add-saved-players · player-kinds · set-player-unclaimed · invite-to-claim · edit-player-profile · manage-players |
| sessions | set-up-session · manage-roster · reserve-slots · run-session |
| queues | manage-queues · main-queue-vs-generate · bagging-mode · exclude-and-free-player · match-requests |
| skill | skill-levels · set-handicaps · leaderboards |
| money | financials · inventory |

FAQ groups, in order: "Players and your club", "Sessions", "Queues and matches", "Skill, balance and standings", "Money and inventory".

## Tutorial file format

A script parses these files, so keep this shape exactly.

```
# <Title>

Group: players
Slug: add-saved-players
Audience: Queue Master
Summary: <one sentence, what the reader can do after this>
Next: <next slug in index order>
Status: published
Sources: docs/business_logic/product/queue/modules/players/README.md#<anchor>, <more paths#anchors>

<Optional one or two sentences of context, product words.>

## 1. <Step title: the action, imperative, ≤ 60 chars>

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`<playwright selector>`; setup=`fill:<selector>=<text>`; highlight=`<playwright selector>`

- **Tap:** <one sentence: what to tap, naming the control exactly as the app labels it>
- **Happens:** <one sentence: what the app does>
- **Check:** <one sentence: what the reader should see to know it worked>

## 2. ...
```

Field rules:

- `Screen` is a `Q-…` id from `docs/screens/product/modules/queue/` (the surface inventory in `docs/screens/product/navigation.md`).
- `Route` is the real Queue app route (`apps/queue/src/app/(operator)/…`). Session routes use the mock fixture session ids from `packages/data/src/fixtures` (`s-tonight`, `s-next-partial`, `s-next-reserved`); pick the one whose state fits the step and name it in the tutorial's context line, for example `/sessions/s-next-reserved/preparation?tab=roster`.
- `Capture` tells the capture script how to reach the state of the picture. `setup=` actions run in order from the previous step's end state: a bare selector means click, `fill:<selector>=<text>` types, `wait:<selector>` waits. `highlight=` is the control the **Tap** line tells the reader to tap; the picture is taken **before** that tap, and the next step's first setup action is normally that tap. Selectors are Playwright text or role selectors derived from the real copy (`role=button[name="Add player"]`, `text=Saved players`); best effort is fine, the capture ticket fixes them against the app.
- Three to eight steps per tutorial. Steps are numbered from 1 without gaps.
- `Status` is `published`; a tutorial not ready to show is not in this folder.
- Words from `docs/product-terms.md` only: Queue (never "Que"), Queue Session, Queue Master, Main Queue, Generate matches, unclaimed, invalid (never "void"), ROTRA in caps, Match done ≠ Session done. Short sentences, second person ("Tap Add player.").
- Nothing that is not v1: no MMR, EXP, peer reviews, Umpire, tournaments or Facebook login.

## Images

One image per step is implied, at two widths: `tutorials/<slug>/<nn>-375.webp` and `tutorials/<slug>/<nn>-1280.webp`, where `<nn>` is the two-digit step number (`01`, `02`, …). The capture script takes them from the `Route` and `Capture` fields; a step with no picture yet still has its fields.

## FAQ format

```
# FAQ

## Players and your club
### <Question?>
<Answer: 2–5 sentences, traced to a module, product words.>
See: [<Tutorial title>](players/<slug>.md)
```

Every entry links to one tutorial. A group with no entries yet keeps its heading.

## Recapture and Higgsfield pass

Written by #1226.
