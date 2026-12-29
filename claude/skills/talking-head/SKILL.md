---
name: talking-head
description: Clean up someone speaking to camera, such as a lesson, a presentation, an interview or a vlog. Removes silences, hesitations and repeated takes.
---

# Someone speaking to camera

## Clean the speech

1. `transcript` of the timeline. Read it all. Find the message, the order of ideas, and what can go.
2. List what to remove:
   - false starts and repeated sentences: keep the last complete take, unless an earlier one is clearly better;
   - digressions that do not serve the subject;
   - remarks to the crew ("wait, again"), and the seconds before the first and after the last sentence.
3. Speech recognition often drops "um" and may tidy up repeated words. `analyze` silences finds the empty moments. A gap in the transcript that is not a silence is often a hesitation: check it with `words: true`.
4. Cut everything in one `cut_ranges`. Work from the original times.

## How tight

| Style | Shortest pause to cut | Kept on each side |
|---|---|---|
| Interview, testimony, emotion | 1.0 s | 0.25 s |
| Lesson, presentation | 0.6 s | 0.15 s |
| Fast social video | 0.35 s | 0.08 s |

Keep a real pause after an important sentence or a question. If everything is equally tight, nothing stands out.

## Hide the joins

- Alternate the framing: scale 1.0, then 1.12 to 1.2 on the next piece, so that the join looks chosen. Change on a new idea, not on every cut. Adjust `y` so the eyes stay at the same height, about a third from the top.
- Cover longer jumps with another shot (`add_media`, layer `over`, muted) that shows what is being said, starting on the word that names it and lasting 2 to 4 s.
- A slow push from scale 1 to 1.06 over 4 to 8 s gives life to a long static shot. Use it once or twice.

## Dress

- Name and role in a lower-third title, 1 to 2 s after the person first appears, for 3 to 5 s. Ask for the spelling.
- Chapter titles only if the video lasts more than about 3 minutes.
- `set` with `voice` 0.4 to 0.6. Add `denoise` 0.3 to 0.5 if there is background noise, and no more, because the voice turns metallic. Then read `sound`.
- Before and after a big cut, read the transcript again as a viewer would: does each sentence still follow from the previous one?
