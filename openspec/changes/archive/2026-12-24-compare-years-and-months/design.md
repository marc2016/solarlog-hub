# Design

## Decisions

- **Sums from the stored daily yields.** `LiveData.allYields` already reads and caches them for the revenue and the coverage, so the new route needs no query of its own.
- **Completeness is counted in days with a daily yield.** A month is complete when every calendar day has one. A year may lack three days (under 1 %), otherwise a single lost day would mark a whole year that is still comparable. The current month and year are always "running".
- **Incomplete periods are shown, not hidden or extrapolated.** The bar keeps the measured sum, is hatched instead of filled, and its tooltip gives the stored days. An extrapolation would invent yields: missing winter days weigh less than missing summer days.
- **A day counts when any inverter has a yield**, like in the coverage.
- **At most five years side by side, the newest three at first.** Twelve groups with more bars are unreadable on a phone. All years are in the first chart, where a single month can be selected too.
- **A year keeps its colour** while others are switched on or off.
- **HTML bars instead of uPlot.** uPlot has a time axis; these charts have categories, groups and hatched bars.
