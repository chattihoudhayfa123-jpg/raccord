---
name: raccord
description: How to edit a video in Raccord from start to finish. Read this first, before any edit.
---

# Editing in Raccord

Raccord is a video editor that runs on the person's own device. You work on the project they have open, with the `raccord` tools. They see every change as it happens and can undo it.

## The way to work

1. **Know the material.** `state` for the project and the library. `look` with an `asset` for each source, `transcript` when people speak. Never choose a shot you have not looked at.
2. **Agree on the intent.** In a few plain sentences, say what you understood, the format, the target length, what you will keep and the order. Ask only what changes the edit: who it is for, where it will be published, what must stay in. If they told you to go ahead, state your choices and start.
3. **Cut first.** Structure, then rhythm. No titles, music or effects until the cut holds on its own.
4. **Dress it.** Titles, colour, music, sound effects, captions last, because captions follow the cut.
5. **Check.** Use the skill `final-check`. Fix, check again, three passes at most, then tell them what is left.

## Facts about the tools

- Times are seconds. Positions are fractions of the frame: x 0 and y 0 are the centre, y 0.5 is the bottom edge.
- The main track closes its own gaps. Removing or shortening a clip there pulls the rest left, along with what sits above it.
- Ids change when a clip is cut. After `cut_ranges`, `split` or `remove`, use the ids in the reply, or call `state`.
- `cut_ranges` takes times as they stand before the operation. Give all ranges of one clip together instead of cutting one by one.
- Group related operations in one `edit` call: it is one undo step, and nothing is applied if one operation fails.
- Give new clips a `ref` when a later operation of the same call needs them.
- Look ids up in `catalog`. Do not guess them.
- `look` without `asset` shows the finished picture, with titles and effects. It returns still frames: you cannot see movement between them, and you cannot hear. Say so when a judgement depends on it.
- `undo` only takes back your own steps.

## Cutting rules

- Never cut inside a word. Use `transcript` with `words: true` around the cut, and keep 0.05 to 0.2 s before the first word and after the last one.
- The cleanest cuts fall in a pause of 0.4 s or more.
- Keep a reaction, a laugh or a breath after a strong line. A cut right on the last syllable feels like an accident.
- Change shot because the new one adds something. Two shots of the same thing at almost the same size make a jump: change the framing clearly, or cover the join with another shot.
- When a clip joins two parts of the same speech, a very short sound fade on both sides (`fadeIn`, `fadeOut` of 0.03) avoids clicks.
- Do not assemble words into something the person did not say.

## Taste

- A plain cut is the default. Use a transition when time or place changes, and use the same one throughout.
- One idea per effect, tied to something visible. If you cannot say what an effect is for, remove it.
- Two fonts at most, one accent colour, titles held long enough to be read twice (at least 1 s, about 0.3 s per word).
- Keep text inside the middle 90% of the frame.

## With the person

- Speak their language and avoid jargon. Name moments by what happens in them, with the time.
- Never invent a name, a date, a figure or a quote for a title. Ask, or leave it out.
- Say when you are unsure of a word you read in the transcript.
- Export only when they ask for the file.

## Other skills

`talking-head`, `short-vertical`, `clips-from-long`, `story`, `captions`, `sound`, `colour`, `final-check`.
