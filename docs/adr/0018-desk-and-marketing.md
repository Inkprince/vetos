# 0018. The clinic desk and the marketing pages

**Status:** accepted. Extends [0017](0017-design-system.md).

## Context

Two of the author's other projects solve problems VetOS has. The UNILAG Law Review admin opens on what needs an editor now. The author's
portfolio has the energy a public page needs.

## Decision

**Clinic app: take the structure, keep the VetOS look.**

| From the Law Review admin                  | In VetOS                                                                           |
| ------------------------------------------ | ---------------------------------------------------------------------------------- |
| A desk that answers "what needs me?"       | Today opens with one line, such as "2 animals are waiting", and one primary action |
| Illustrated tiles to the busiest places    | Waiting room, vaccinations, billing (or messages)                                  |
| A pipeline of where every paper stands     | A stage track of the day's visits, which also filters them                         |
| A review queue with assignment in each row | A waiting room with check-in in each row                                           |
| Command-K for pages and records            | The same, for patients, invoices and pages                                         |
| Folded, remembered navigation groups       | Settings starts folded                                                             |
| The next deadline pinned in the sidebar    | The next visit, the vet's own when a vet is signed in                              |
| A three-way theme switch                   | Dark, light, or match the device                                                   |

The Law Review track is vertical with an explanation per stage, because editors visit now and then. Clinic staff look all day, so ours is
one compact row.

**Public pages: take the portfolio's look whole.** Poster heroes, heavy lowercase type with one italic word, blobs, scribbles, die-cut
stickers, fanned cards and a sliding sentence. The stickers and copy are new. A clinic's page uses the clinic's own colour.

**Motion uses scroll timelines and hover, with no script.** The portfolio uses GSAP. Here nothing moves by itself, which meets WCAG 2.2.2
without a pause button, adds no JavaScript, and needs nothing from the content security policy.

## Consequences

- Public pages look the same in light and dark.
- Browsers without scroll timelines get the finished layout.
- Moving a visit on sends its card to another group, so keyboard focus is moved with it.
- `CONTACT_EMAIL` on the portal adds an "Email us" button to the page for clinics.
