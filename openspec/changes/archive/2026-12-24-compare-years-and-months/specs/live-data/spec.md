## ADDED Requirements

### Requirement: Yields per month and year
`GET /api/installations/:id/history` SHALL return the sum of all stored daily yields over all inverters for every month and every year with data, oldest first. Each entry SHALL have the number of days with a daily yield and the number of calendar days, and a state:
- `running` for the current month and year in `TIMEZONE`
- `partial` for a past month with a missing day, and for a past year with more than three missing days
- `complete` otherwise

#### Scenario: Plant stops in January
- **WHEN** the last daily yield is from 23 January 2026 and it is December 2026
- **THEN** January 2026 is `partial` with 23 of 31 days, and there is no entry for February 2026

#### Scenario: Current month
- **WHEN** it is 24 December and every day of December so far has a yield
- **THEN** December and the year are `running`

#### Scenario: One lost day
- **WHEN** 5 May 2024 is the only day of 2024 without a yield
- **THEN** May 2024 is `partial` and 2024 is `complete` with 365 of 366 days
