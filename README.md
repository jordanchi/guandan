# Guandan

A browser multiplayer version of Guandan (掼蛋). Four players sit in two partnerships, share a table over WebSockets, and play an authoritative hand: the server deals, checks every combination, and never sends another player's cards.

## Run locally

```bash
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000).

1. Enter a name and create a table.
2. Share the four-letter room code so others can join and pick **Red** or **Blue** in the table lobby, or click **Watch** to spectate any live table without taking a seat.
3. The host can choose bot difficulty (**Easy**, **Medium**, or **Hard**) and starts the match. Any empty seat is filled with a bot, so one person can try a full hand. Real players can join before the start and take those seats. Any player can leave a table at any time (in an active match, a bot takes over their seat so the remaining players can continue).

Play proceeds counterclockwise. Select cards, then **Play** (or **Deselect all** to clear your selection). **Pass** is allowed only when following. Switch between **Row** and **Stacked** (Solitaire-style columns) hand views at any time, and drag cards to reorder them or stack them into custom columns; your arrangement stays in this browser for the current hand and does not change what the server accepts.

## Rules implemented

This table follows the public Guandan rules summarized on [Wikipedia](https://en.wikipedia.org/wiki/Guandan):

- Two decks, 108 cards, 27 cards each
- Partners sit opposite
- Level cards rank above aces and below jokers, and may also be used at their natural rank (`2`–`A`) inside straights, straight flushes, tubes, and steel plates
- The two hearts of the current level are wild in combinations, and count as ordinary level cards when played alone
- Combinations: single, pair, triple, full house, straight, tube (three consecutive pairs), plate (two consecutive triples)
- Bombs: four or more of a kind, straight flush, four jokers
- Follow the led combination or bomb; three passes (or every remaining player passing) ends the trick
- First player out wins the hand for their team; play continues until places are known
- Level gains: partner 2nd = +3, partner 3rd = +2, partner last = +1, capped at Ace
- Tribute after the first hand, including double tribute and resistance when a dweller holds both red jokers
- Other players' card counts are hidden until they have 10 or fewer cards remaining
- A team reaching Ace begins at `A1` and wins the match by finishing 1st with their partner 2nd or 3rd on their declaring Ace hand; failing an Ace attempt (finishing 1–4 or losing the hand) advances `A1` → `A2` → `A3`, and failing `A3` resets that team back to level `2`

## Deliberate simplifications

- The first lead of a match is chosen at random instead of the cut-and-count ritual
- The server chooses the combination interpretation for the selected cards
- If a tribute receiver has no card of 10 or lower, any card may be returned
- Bots play a simple legal strategy; they are for filling seats, not for strong partnership play

## Tests

```bash
npm test
```

## Multiplayer notes

The Node server is the authority. Clients send seat, play, pass, and tribute-return actions. Each player receives only their own hand. Room state lives in memory and resets if the server restarts.

Clients use WebSockets when the host allows the upgrade. If the WebSocket handshake is refused, the browser falls back to HTTP messages and long polling, which is what the published app uses.
