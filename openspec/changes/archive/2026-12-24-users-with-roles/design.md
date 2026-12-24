# Design

## Decisions

- **`admin` with `ADMIN_PASSWORD` always works.** It cannot be deleted, renamed or restricted. The update locks nobody out, and a forgotten password can always be reset by whoever runs the container. The API still accepts a login without a user name as `admin`, because existing scripts send only a password.
- **Users live in their own file `users.json`** (mode 0600, written atomically like `config.json`). `config.json` keeps its version, so going back to an older image still works. The file appears with the first user.
- **Passwords are stored as scrypt hashes** (N=2^14, r=8, p=5, own salt per user). scrypt is part of Node.js, so no dependency is needed, and 16 MB per login suit a small NAS. The parameters are stored with each hash so that they can change later.
- **An unknown name costs the same hash as a known one**, so the answer time does not tell which names exist.
- **Everything that is not reading needs `write`.** The check sits in the one hook that also checks the session: readers may send `GET` and log out, all else is `403`. A new route is protected without anyone remembering to do it. `/api/users` is closed to readers entirely.
- **The matched route decides, not the raw path.** The router decodes `%61` to `a`, a comparison with the raw path does not.
- **A session holds the user id, not the role.** Role changes and deletions work at the next request. A new password ends the user's other sessions.
- **An attempt counts before the password is checked** and is given back on success. Otherwise many parallel attempts would pass while the first hash is computed. A success only clears the failures of that user, so a reader cannot reset the counter while guessing the password of `admin`.
- **Nobody can delete or restrict their own account**, which avoids doing so by accident.

## Risks

- Readers see user names and addresses of the sources and databases and the recipients of warnings, but no secrets, as before.
- Readers cannot change their own password; a user with `write` sets it.
