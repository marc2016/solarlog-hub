# Design

## Decisions

- **Several links per installation**, each with an optional name, so that the link of one person can expire or be revoked without the others.
- **A link for all installations** shows the own ones as they are at the time of the visit, so a new plant appears without a new link. Observed plants belong to somebody else and stay out; they can still get a link of their own. In `shares.json` and the API, `installationId: null` stands for all, and a missing value is refused, so that nobody releases everything by accident.
- **The expiry is the last valid day** in `TIMEZONE`, checked on every request. A day is what people agree on, and the date in the list means the same as the one in the form. The form suggests 30 days. Unlimited must be asked for: the API refuses a request without `expiresOn`, and `null` stands for unlimited.
- **Expired links stay in the list** until they are removed, so that the owner sees why somebody asks for a new one. A link cannot be changed afterwards; a new one is quickly made.
- **The list of all links is on the users page**, because both answer who has access, and the navigation has no room for another entry on a phone.
- **The link contains a random token of 256 bits** and nothing about the installation. It cannot be guessed, so there is no throttling. The link of one installation does not reveal its id. A link for all needs the ids to tell the plants apart; without a session they open nothing.
- **The token is stored readable in `shares.json`** (mode 0600, written atomically), unlike passwords, so that a writer can copy the link again later. Only users with `write` get it from the API. It opens nothing but public values. `config.json` keeps its version, so going back to an older image still works.
- **Own routes under `/api/public/:token`** instead of a third role on the existing routes. They choose what they return, so a new field or route is private until somebody adds it here. The session check lets exactly the routes below this path pass, decided by the matched route.
- **Public are** the name, current values, power curves, daily yields, months and years, and the values per inverter. **Not public are** location, revenue and cost, source and database addresses, import status, warnings, stored gaps, weather and forecast (they depend on the location) and the comparison (it names other plants).
- **An unknown, expired or revoked link gets the same `404`**, so an old link tells nothing about the hub.
- **Database errors get a fixed text** in public answers, because the original one contains addresses.
- **The page of the link** is outside the part of the UI that asks for a session. Its answers tell browsers not to pass the address on (`Referrer-Policy`) and search engines not to list it (`X-Robots-Tag`).
- **Copying works without HTTPS.** Browsers offer the clipboard API only on secure pages, and the hub usually runs on plain HTTP, so there is a fallback.

## Risks

- Whoever has the link can pass it on. Expiry and revoking are the answer to that.
- A visitor can cause database queries by asking for many days. Answers are cached for 60 s as for logged-in users, there is no further limit.
- The link only works where the hub can be reached. The dialog says so.
