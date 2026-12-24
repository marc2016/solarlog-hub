## ADDED Requirements

### Requirement: Revenue section
The installation form SHALL offer the plant facts in a section that is closed until one of them is set. The installation page SHALL show the revenue, and the payback when the cost is known, only when a feed-in tariff is set. It SHALL say when amounts are estimated from an assumed self-consumption and when yields before the first stored day are missing.

#### Scenario: No tariff
- **WHEN** an installation has no feed-in tariff
- **THEN** its page shows no revenue section and no empty fields

#### Scenario: Payback
- **WHEN** the plant earned 43 % of its cost of 12,500 euros
- **THEN** the page shows a progress bar with "43 % von 12.500 € eingespielt"
