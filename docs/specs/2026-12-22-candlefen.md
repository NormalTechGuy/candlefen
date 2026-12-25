# Candlefen

First-person 3D social deduction for the browser. Friends open a link, join a room and play.

## Intent

A group that loves hidden-role table games wants a night together that a table cannot give them:
being inside the village, afraid of the dark, and arguing over evidence they found with their own eyes.

First person must earn its place. If a round would play the same over a video call, the design has failed.

## Originality rules (binding on every builder)

- Candlefen is an original game. It is not an adaptation of any board, card or video game.
- No names, characters, card names, rules text, art, logos, layouts or music from existing games.
- No real historical people. The village, its folk and its folklore are invented here.
- All geometry, textures, shaders, sound and music are made in this repo. No downloaded assets.
- When a mechanic starts to feel like a known game's signature, change it and say so.

## Setting

Candlefen is a stilt village in a peat fen. Fog never fully lifts. Boardwalks join the buildings, and a
Great Candle burns in the moothouse. Something under the water, the Hush, hollows people out and wears them.

Look: hand-carved, slightly crooked timber; deep teal and peat-brown darkness; amber light as the only
warmth. Stylised, readable silhouettes. Never photoreal, never cartoonish.

Places: Moothouse (centre), Chandlery, Eel Smokehouse, Reed Loft, Peat Kiln, Ferry Landing.

## Players and sides

- 5 to 10 seats. Bots fill empty seats so one person can start a round.
- Fenfolk: the majority. They know only their own side.
- Hollow: 1 at 5-6 seats, 2 at 7-9, 3 at 10. They know each other.

## Round loop

| Phase | Length | What happens |
| --- | --- | --- |
| Day | 120 s | Walk, talk, run errands, inspect traces |
| Moot | 90 s | Everyone is seated in the moothouse; show evidence, argue, vote |
| Night | 75 s | Lanterns burn oil; the Hollow may snuff one person each night |

1. **Errands.** Each player gets one errand per day at a named place. Finishing it adds wax to the Great Candle.
   Each workplace carries a notch for everyone who worked there that day, so a claimed alibi can be checked.
   After 45 s, the bell rings early once most of the living have gathered in the moothouse and nobody outside
   still has an errand to finish.
2. **Residue.** Visiting a place leaves its residue on you: beeswax, eel scale, reed pollen, peat ash or
   river silt. You carry the two most recent.
3. **Traces.** A snuffing leaves a trace at the spot: one residue the culprit carried, plus wet footprints
   showing the direction they left in. A trace narrows suspicion; it never proves guilt alone.
   A trace that has been taken leaves a disturbed spot until the next dawn, without saying who took it.
4. **Evidence.** Fenfolk and Hollow can both pick up a trace. Whoever holds it chooses to show it or hide it.
5. **Moot.** Each living player sets their candle before one suspect, or before the empty chair.
   A strict majority sends that person into the fen and reveals their side. Otherwise nobody goes.
   The moot closes early once every living ballot is set and has not changed for 10 s.
6. **Lanterns.** Light protects: a Hollow cannot snuff someone standing in a lit lamp's radius. Oil is limited
   and refills only by day, so staying lit all night is not possible. At night the living can read a name only
   on someone standing in light; anyone else is a shape in the dark. Five lamps are lit at dusk. Each holds
   18 s of shelter and burns down only while a living person stands in its light, Hollow included, so staying
   put spends it and a Hollow may burn one out on purpose. A lamp gutters before it dies.
7. **Wisps.** The snuffed and the banished become wisps. They fly, see everything, hear the moot, talk only to
   other wisps,
   and may make one lamp flicker each night. In every phase they gather embers drifting over the fen, and at
   night spend them to kindle a dark lamp or draw from a lit one. The living see only the lamps. Nobody sits out.

**Fenfolk win** when every Hollow is banished, or when the Great Candle is complete at dawn.
**Hollow win** when living Hollow equal or outnumber living Fenfolk.

## Architecture

- TypeScript throughout. Three.js and Vite client; Node and `ws` server; one origin in production.
- `shared/`: protocol types, constants, village layout and pure rules. No I/O, no rendering.
- `server/`: rooms, authoritative simulation, bots, WebRTC signalling.
- `client/`: rendering, input, prediction, interface, audio.

### Invariants

- The server decides everything: position limits, reach, oil, votes, deaths, phase changes.
- A client is never sent another player's side until it is revealed. Hollow receive their partners only.
- Collision and lamp positions come from the shared layout, so client and server cannot disagree.
- Rules are deterministic given state, input, clock and seed.
- A dropped player can rejoin the same seat with a private token; a bot holds the seat meanwhile.

### Voice and chat

- Proximity voice over WebRTC, falling back to text whenever microphone or peer connection is unavailable.
- Living players never hear wisps. Voice routing follows the same visibility rule as chat.

## Interface

- WASD and mouse, `E` interact, `F` lantern, `T` chat, `Esc` menu. All rebindable.
- Phones and tablets: left thumb moves, right thumb looks, one action button names what is in reach. Designed for
  landscape; portrait still works, because a phone with rotation locked never turns. Never show a key name on touch.
- Phone and computer players share rooms and rules. Touch gets no aim help beyond the reach rules everyone has.
- Minimal HUD: phase and time, oil, errand, residue carried. The world carries everything else.
- First round teaches itself through short prompts in context. No manual needed.
- Options: mouse sensitivity, field of view, head-bob off, reduced flicker, captions, text size, quality level.
- Side and residue are never shown by colour alone.

## Non-goals

Accounts, public matchmaking, purchases, a store app, more than one map.

## Acceptance

1. One command starts the game locally; a second browser joins by link and sees the first player move.
2. One human and bots can play from lobby to a win screen with no console errors.
3. Every rule above has a test, including ties, a disconnect mid-vote, oil at zero, and both win conditions
   becoming true together (banishing the last Hollow wins for Fenfolk).
4. A captured server message stream for a Fenfolk client contains no hidden side.
5. 60 fps at 1080p on an RTX 4070 laptop, and 30 fps on integrated graphics at low quality.
6. A playtester using only real mouse and keyboard input can join, finish an errand, find a trace, show it at
   the moot, vote and reach the end, with screenshots of each step.
7. The playtester's report covers readability, navigation, dread, clarity of rules and any dull stretch.
   Blocking findings are fixed and retested.
8. Using touch alone at 844x390 and 390x844, a player can join by link, finish an errand, vote, use the lantern,
   chat with the keyboard open, die, fly as a wisp and reach the end. Speed, heat, sound and voice are confirmed on
   a real iPhone, not by emulation.
