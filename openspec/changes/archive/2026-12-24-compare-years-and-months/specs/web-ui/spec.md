## ADDED Requirements

### Requirement: Comparison of years
The installation page SHALL show a chart with one bar for every year from the first to the last one with data. The user SHALL be able to choose between the whole year and one month, which then shows that month of every year. A year without data for the choice SHALL have no bar.

#### Scenario: Every June
- **WHEN** the user selects "Juni"
- **THEN** the chart shows the yield of June for each year

### Requirement: Comparison of months
The installation page SHALL show a chart with the twelve months and one bar per selected year in each. At first the newest three years with data SHALL be selected. The user SHALL be able to select one to five years, and a year SHALL keep its colour while other years are switched.

#### Scenario: Add an older year
- **WHEN** 2024, 2025 and 2026 are shown and the user switches 2022 on
- **THEN** every month shows four bars, and the first three years keep their colours

### Requirement: Incomplete periods in the comparison
Bars of incomplete and running periods SHALL differ from complete ones in more than colour, and a note SHALL explain it. Pointing at or tapping a bar SHALL show the yield and, when days are missing, the number of stored days. Both charts SHALL also be available as tables with the same information.

#### Scenario: Month with a gap
- **WHEN** January 2026 has yields of 23 days
- **THEN** its bar is hatched and the tooltip says "23 von 31 Tagen"

#### Scenario: No data
- **WHEN** no daily yields are stored
- **THEN** both sections say that there is no data yet
