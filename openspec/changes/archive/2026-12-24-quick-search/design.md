# Design

## Decisions

- **The search sits in the header, not in the overview.** It then works from every page, also to go from one plant to the next. The overview keeps showing all plants.
- **It is a native popover like the warning bell.** The browser closes it on Escape and on a click outside and returns the focus.
- **It filters in the browser.** The list of installations is small and is loaded each time the search opens, so a new or renamed plant is found at once. No new API is needed.
- **Umlauts match in both spellings.** `Müller`, `Muller` and `Mueller` find each other. Every typed word must occur in the name. Names that begin with the typed text come first, otherwise the order of the overview is kept.
- **Before anything is typed, all plants are listed**, so the search is also a quick switch between plants.
- **The shortcut `/` is ignored in input fields, and both are ignored while a confirmation is open.** Typing a path or a password must not open the search.

## Risks

- Ctrl+K is used by some browsers for their address bar. The page takes it over; `/` and the button remain as alternatives.
