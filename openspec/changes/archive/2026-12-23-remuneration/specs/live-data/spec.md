## ADDED Requirements

### Requirement: Revenue
`GET /api/installations/:id/revenue` SHALL return the revenue in euros for today, the current month, the current year and all stored days, computed from the daily yields of all inverters. The self-consumed share SHALL count with the electricity price and the rest with the feed-in tariff. Without a tariff, the revenue SHALL be `null` and no database SHALL be queried.

#### Scenario: Full feed-in
- **WHEN** the tariff is 10 ct and today's yield is 30 kWh
- **THEN** today's revenue is 3.00 euros

#### Scenario: Yields start late
- **WHEN** the plant was commissioned more than 31 days before the first stored daily yield
- **THEN** the answer marks the total as incomplete

### Requirement: Payback
With a purchase cost, the answer SHALL include the share already earned. Once the stored yields cover at least 365 days, it SHALL include the expected payback date, extrapolated from the average so far.

#### Scenario: Forecast after a year
- **WHEN** the yields of exactly one year earned half of the cost
- **THEN** the share is 50 % and the expected payback date is one year from today
