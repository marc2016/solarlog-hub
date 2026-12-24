# Design

## Decisions

- **Files first, no JSON interface yet.** The files bring the history and strings and use the existing parser. The JSON interface of firmware 3 only gives current totals and must be enabled by the owner.
- **Minute files are searched by date, newest first.** HTTP has no directory listing, and a device keeps an unknown number of days. The search ends after 31 days in a row without a file, so a first import does not send thousands of requests.
- **One request at a time,** because a Solar-Log is a small device and may belong to someone else.
- **GET instead of HEAD,** and a body that starts with `<` counts as a missing file. The content type is not used: small devices may send `text/html` for everything.
- **A server error ends the import.** Skipping the file could leave a gap that later imports do not fill.
- **No password support.** An address with user and password is refused, because it would appear in the UI and in logs.
- The observed flag is independent of the source: a plant with FTP access can be someone else's too.
