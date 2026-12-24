# Proposal

## Why

Issue #37. One shared password opens the hub, and whoever knows it may change everything. The owner wants to let others look at the plants without letting them change anything, and wants a personal login for each of them.

## What Changes

- Login with user name and password
- Users with the role `read` see everything except the user list and change nothing, users with the role `write` may do everything
- The API enforces the roles, the UI hides what a reader cannot do
- A page to add, change and delete users
- `ADMIN_PASSWORD` stays the password of the built-in user `admin`, so an existing installation works after the update without a new setting
- Access is decided by the matched route instead of the raw request path, so that every spelling of a path is protected

## Capabilities

### Modified Capabilities

- `admin-auth`: users, roles, login with a name
- `web-ui`: login form, users page, read-only view

## Impact

`src/users.ts` (new), `src/http/auth.ts`, `src/http/routes/users.ts` (new), a new file `users.json` in the data directory, login form, header and the pages with changes. `config.json`, stored data and environment variables stay as they are.
