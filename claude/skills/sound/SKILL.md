---
name: sound
description: Balance voices, choose and cut music, place sound effects and reach the right loudness for publishing.
---

# Sound

A viewer forgives an average picture sooner than sound that hurts. You cannot hear: rely on `analyze` and ask the person to listen at the end.

## Voices

1. `auto` even_volume on every clip with speech, so that they match.
2. `voice` 0.4 to 0.6 for clarity, `denoise` 0.3 to 0.5 only if there is constant noise.
3. No speech in a clip and no useful sound: volume 0.

## Music

- `catalog` sounds lists the loops supplied with Raccord, made for it and free of rights. For anything else, ask the person for a file they have the right to use. Never suggest a famous song without saying that platforms may block the video.
- Set `duck: true` on the music: it goes down by itself when someone speaks. Start at volume 0.25 to 0.4 under speech, 0.6 to 0.8 without.
- `analyze` beats gives the times. Put the important cuts on a bar start, not every cut on every beat. Move a cut by 0.2 s at most to reach a beat, and never into a word.
- Fade in 0.5 to 1 s, fade out 2 to 3 s. The end of the music and the end of the picture should fall together.
- No music under a strong confession, or for a second before an important moment: silence draws attention too.

## Sound effects

Two to four in a one-minute video. Put each on the exact picture where the thing happens. An impact for a figure or a reveal, a short whoosh for a real movement on screen, a click for a click. Volume 0.3 to 0.6. No effect on each title.

## Loudness

`analyze` loudness on the whole mix. Aim for about -14 LUFS for the web and video platforms, -16 for a podcast, with peaks under -1 dB. Raise or lower voice and music together to get there. If peaks touch 0 dB, lower first.
