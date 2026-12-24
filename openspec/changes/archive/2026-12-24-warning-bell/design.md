# Design

## Decisions

- **The list is a native popover.** The browser closes it on Escape and on a click outside, returns the focus to the bell and reports the open state to assistive technology. No library and no own event handling is needed.
- **The bell loads the warnings itself**, every 60 seconds, when the page changes and when it is opened. The hub checks once an hour, so this is often enough.
- **The bell is always there**, without a number when nothing is wrong. The header does not jump, and an empty list says that there are no warnings.
- **The installation page keeps its warnings.** There they concern exactly the plant that is shown and do not pile up.

## Risks

- A warning is less noticeable in the overview than before. The coloured number is visible on every page in return.
