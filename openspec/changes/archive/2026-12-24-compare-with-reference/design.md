# Design

## Decisions

- **Open-Meteo for each day, PVGIS for the season.** Both are free without a key. PVOutput needs a key and its terms for other people's plants could not be checked, so it is left out. Real neighbours come through #7.
- **Expected yield = irradiation on the tilted surface x 0.8.** The performance ratio covers heat, wiring, inverter and dirt. It is a guide value and labelled as such.
- **Only complete days.** Today and days with long gaps would look like a bad yield. The satellite data lacks an hour or two on many summer days, so short gaps are interpolated.
- **The location is rounded to two decimals** before it is sent, about one kilometre. That is enough for the weather and does not reveal the address.
- **Answers are cached** (irradiance 6 hours, monthly averages 30 days, failures 10 minutes), far below the limits of the services.
- **A failed service does not hide the plants.** The page shows a warning instead.
- One direction per plant. East-west roofs are not covered by a single azimuth; such plants can still be compared with others.
