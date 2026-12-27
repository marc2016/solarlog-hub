# Proposal

## Why

Issue #49. Whoever wants to look at a plant needs a user in the hub and then sees all plants. The owner wants to release public links that expire, so that others can look at one plant or at all own plants without a login.

## What Changes

- A user with `write` can create public links for one installation or for all own installations, each with an expiry and an optional name
- Links are listed per installation and for all installations, can be copied again and revoked early
- The link opens a page without login that shows the name, values and yields of the released installations
- Separate public API routes answer only with these values, everything else keeps needing a session
- Deleting an installation removes its links

## Capabilities

### New Capabilities

- `public-links`: creating, expiring and revoking links and what they give access to

### Modified Capabilities

- `admin-auth`: the public routes need no session, readers cannot see or change links
- `web-ui`: dialog for the links of one or all installations, list of all links, public page

## Impact

New file `shares.json` in the data directory. `config.json` stays as it is.
