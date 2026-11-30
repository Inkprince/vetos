# 0014. Native dialogs, hand-drawn charts, one form pattern

**Status:** accepted

## Decision

- Modals and sheets are `<dialog>`: focus trap, Escape, inert background and focus return come from the browser.
- Charts are small SVG components. Each has a text summary and its data as a table.
- `useMutationForm` is the only form pattern: the shared Zod schema in the browser, the same schema in the API, and server
  errors placed on the matching field.
- Drag and drop on the calendar always has a form equivalent in the appointment panel.
- A clinic's brand colour is corrected to meet AA contrast in both themes before it is used.

## Consequences

No chart, dialog or drag library to update. Storybook (optional in the PRD) was not added; components have tests instead.
