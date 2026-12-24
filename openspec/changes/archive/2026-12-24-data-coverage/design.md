# Design

## Decisions

- **Days are the unit, hours the resolution.** The database returns the hours that hold a minute record of any inverter. That is enough to find missing days and longer interruptions, and small enough for decades of data. UTC hours are mapped to local days in the service, so no database needs time zone support.
- **Night is never a gap.** A day counts as recorded with one record. Within a day only the time between its first and last record is judged, so short winter days need no sun calculation. A plant that starts late or stops early on one day is therefore not reported.
- **An interruption is at least two full clock hours without a record.** Single missing files or a restart of the Solar-Log would otherwise fill the list.
- **Today is left out** because it is not over. Days between the last record and today do count: missing data at the end is a gap, too.
- **Daily yields are judged separately.** The Solar-Log keeps daily yields for longer than minute values, so older years often have nothing else. These days are named as such and not as missing.
- **The plant is judged as a whole.** A single silent inverter is a matter for the warnings.
- **InfluxDB counts per hour in the storage engine** (`aggregateWindow` with `count`), then removes duplicates over the inverters with `distinct`. Grouping by time instead took 60 times as long.
- **The page for all plants asks for one plant after the other**, so a small server does not get all queries at once. It is linked from the overview and not in the navigation, which has no room left on a phone.

## Risks

- A plant without any record on a day, for example under snow, looks like missing data. The interface shows only that nothing is stored, not why.
