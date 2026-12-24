## ADDED Requirements

### Requirement: Time of the last stored record
`GET /api/installations/:id/live` SHALL also return the time of the installation's newest stored `solarlog_min` point as `lastRecordAt`, however old it is, or `null` when nothing is stored.

#### Scenario: Solar-Log stopped uploading
- **WHEN** the newest `solarlog_min` point of the installation is 11 months old
- **THEN** the response has `dataTime: null` and that point's time as `lastRecordAt`

#### Scenario: Nothing stored
- **WHEN** the installation has no `solarlog_min` points at all
- **THEN** `dataTime` and `lastRecordAt` are both `null`
