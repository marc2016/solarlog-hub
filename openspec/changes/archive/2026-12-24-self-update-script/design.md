# Design

## Decisions

- **Before anything else**, even the check for Docker, so that fixes there arrive as well.
- **Compare contents, not versions.** `main` is the released state, and there is no number to forget.
- **Replace the file as a whole** with `mv`. The shell reads a script while it runs, so overwriting it in place could mix both versions.
- **A download counts only when it is whole**: first line, last line `main` and a syntax check. Every future version has to keep these two lines.
- **The hub is not updated.** That stays a choice in the menu.

## Risks / Trade-offs

- GitHub may serve the previous version for some minutes after a merge.
- Local changes to the script are lost, unless it is tracked by git or `HUB_UPDATE=no` is set.
