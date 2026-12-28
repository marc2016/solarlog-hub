## ADDED Requirements

### Requirement: Sums of all own installations
`GET /api/totals` SHALL return the sum over all installations that are not observed: the current power, and the yield of today, the current month and the current year in `TIMEZONE`. Current values from an earlier day SHALL NOT count. The yield of today SHALL be the larger one of the current values and the stored daily yield, and SHALL be part of the month and the year. The answer SHALL name the installations without values of today.

#### Scenario: Two own plants and an observed one
- **WHEN** `Dach` delivers 3000 W, `Scheune` 2000 W and the observed `Nachbar` 1000 W
- **THEN** the power is 5000 W

#### Scenario: Values of yesterday
- **WHEN** the newest values of `Scheune` are from yesterday evening
- **THEN** they count neither as power nor as yield of today, its stored daily yields count for the month and the year, and the answer names `Scheune`

#### Scenario: Daily yield not stored yet
- **WHEN** the current values of today show 12 kWh and no daily yield is stored for today
- **THEN** today, the month and the year include these 12 kWh

### Requirement: Revenue of all own installations
The sums SHALL include the revenue of today, the current month and the current year of the own installations with a feed-in tariff, the number of these installations, and whether it rests on an assumed self-consumption. Without any tariff, the revenue SHALL be `null`.

#### Scenario: Only some have a tariff
- **WHEN** one of two plants has a tariff of 10 ct and yielded 30 kWh today
- **THEN** today's revenue is 3.00 euros from one installation

### Requirement: Failed installations in the sums
When the values of some installations cannot be read, the sums SHALL cover the others and the answer SHALL name the failed ones. When none can be read, the response SHALL be `502` with the error message.

#### Scenario: One plant fails
- **WHEN** the query for `Scheune` fails and the one for `Dach` succeeds
- **THEN** the answer has the values of `Dach` and names `Scheune` as failed
