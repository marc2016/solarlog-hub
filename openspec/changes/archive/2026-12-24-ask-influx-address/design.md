# Design

## Decisions

- **Ask only where it is open.** An InfluxDB that is a service of the same compose file is used without a question.
- **An invalid token only warns.** It can be corrected in the web interface, and the exporters' variables stay untouched.
- **The token goes to curl through stdin**, so it is not visible in the process list.
- **Without a port**, the exporters' port is tried first, then 8086.
- **Containers are reached by `host.docker.internal` and the published port**, which survives a new IP address. Without one the hub joins the network of the container.
- **The hub image itself tests the connection** before the exporters stop, because a firewall may treat containers differently from the host.

## Risks / Trade-offs

- `localhost` is refused, because it would mean the hub's own container.
