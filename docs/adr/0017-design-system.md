# 0017. One design system from two parents

**Status:** accepted

## Context

The brief asks for a system that combines two earlier projects: the "oluwaseunoso" portfolio and "LevyPass". Google Drive held the
LevyPass pitch decks and nothing for the portfolio, so the two local projects were read instead (read-only, design files only).

The portfolio's README says its style follows an existing agency site. Only generic properties came from it (a dark-mode contrast
approach, an italic serif accent, pastel tags, easing). Its layouts, wording and artwork did not. All VetOS artwork is original.

## Decision

| Part                      | From      | Why                                                                                           |
| ------------------------- | --------- | --------------------------------------------------------------------------------------------- |
| Palette                   | LevyPass  | Forest, warm paper and one lime accent are calm and clean. The portfolio's black is not       |
| Type and spacing          | LevyPass  | Plus Jakarta Sans with tight display sizes and tabular money. More polished, easier in tables |
| Layout and navigation     | LevyPass  | Its desk layout (sidebar, top search, hairline tables) was made for dense data                |
| Status colours            | LevyPass  | Already paired as ink on tint. Information blue comes from the portfolio                      |
| Components                | Both      | LevyPass pill buttons and hairline cards, portfolio pastel tags (avatars) and serif accent    |
| Motion                    | Portfolio | Soft and spring easing. Off when the visitor prefers reduced motion                           |
| Dark mode                 | Portfolio | LevyPass had none. Off-white on near-black, tinted with LevyPass night green                  |
| 20px cards, 12px controls | Both      | The parents already agreed                                                                    |

The result is a third thing: forest for actions in light mode, lime in dark mode, hairlines instead of shadows, and Lora italic
for one word where the portal greets a person. The clinic dashboard does not use the serif.

## Consequences

- Every colour is a token in `libs/ui/src/styles/theme.css`. The fixed exceptions stay the same in both themes: the
  logo, the portal's landing hero, and the dark initials on pastel avatars.
- A clinic's own brand colour still replaces the forest. `brandStyles` adjusts it until it meets contrast in each theme.
- The portfolio green failed the chart validator's chroma floor, so charts use a validated neighbour in each theme.
- Axe checks contrast on the main screens in both themes. It cannot see text over artwork: the phone hero passed axe while its
  text crossed the lime shape. That was found by eye, so screens with artwork need looking at.
- Lime is only ever a fill under dark ink in light mode. As text on paper it would fail contrast.
