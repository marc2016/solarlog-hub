# Design

## Decisions

- **A fixed limit of 3 per server.** It stays far below the usual limits of 5 to 10 and leaves room for other programs behind the same address, while a long first import does not block all others. A setting would need explaining without a known need for it.
- **A server is its resolved addresses and port**, not the configured name or user. Installations commonly share one server with a user each, and may reach it by different names. When the name cannot be resolved, the name itself is used and connecting reports the error. An address that differs although the server is the same (e.g. IPv4 for one name, IPv6 for another) is left to the retry.
- **The limit holds for the whole import**, since one connection is used for all its files. Waiting imports are served in order of arrival and count as running, so they are not started twice.
- **Refusals are told apart by their text.** Code 530 also means a wrong password, which must be reported at once, and repeated failed logins can get an address banned. Only 421 and 530 replies about too many connections, clients, sessions or users are tried again.
- **A waiting retry keeps its place.** The next import would be refused as well.
- **The connection test neither waits nor retries.** The user is looking at it, and it has 15 seconds in total.
- **`QUIT` waits at most 2 seconds.** Without it, some servers count the connection until they notice that it is gone.

## Risks

- Several installations hanging on the same server delay the others on it. Each network operation ends after 30 s, and other servers are not affected.
