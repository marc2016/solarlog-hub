## ADDED Requirements

### Requirement: Curves per string
`GET /api/installations/:id/strings?date=YYYY-MM-DD` SHALL return DC power (`Pdc`) and voltage (`Udc`) from `solarlog_min_strings` per inverter and string for that local day in `TIMEZONE`, aggregated as means over 10-minute windows. Without `date`, it SHALL return today's series. An invalid date SHALL return `400`.

#### Scenario: Inverter with two strings
- **WHEN** `WR 01` has the strings `String 1` and `String 2` with data on the requested day
- **THEN** the answer has one series for each, with `[time, power, voltage]` entries, oldest first

#### Scenario: Invalid date
- **WHEN** the UI requests `date=2024-13-40`
- **THEN** the response is `400`
