---
name: colour
description: Correct exposure and white balance, match shots, and give a video a consistent look.
---

# Colour

Correct first, then match, then style.

## Correct

`look` at each shot. Judge skin, white objects and the darkest areas.

| What you see | Adjust |
|---|---|
| Too dark or too bright | `exposure` 10 to 30, then `highlights` or `shadows` |
| Grey and flat (log footage) | `contrast` 20 to 40, `saturation` 15 to 30 |
| Burnt sky | `highlights` -30 to -60 |
| Blocked shadows | `shadows` 15 to 35 |
| Orange indoor light | `temperature` -10 to -30 |
| Blue shade | `temperature` 10 to 25 |
| Green neon light | `tint` 5 to 15 |

Small values. If the correction is visible, it is too strong. Skin should stay believable, whatever the light.

## Match

Choose the best shot of a scene as the reference. Bring the others to it, one at a time: brightness, then white balance, then saturation. Put them side by side with `look` and `times`.

## Style

- One `filter` for the whole video, amount 0.3 to 0.6, on an `add_adjust` layer that covers the timeline. It is easy to change later.
- Choose it for the subject: soft and warm for a family memory, neutral for a product or a lesson, contrasted for sport. Look at skin again afterwards.
- `vignette`, `grain` and `fade` under 20, and only if the style calls for it.
- Never recolour a product whose real colour matters.
