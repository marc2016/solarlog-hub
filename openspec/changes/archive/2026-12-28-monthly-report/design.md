# Design

## Decisions

- **Off until switched on.** The report contains the revenue, and an address that receives warnings today may belong to somebody who should not see it.
- **One mail server and one list of recipients** for warnings and report, each with its own switch. The settings must be complete when either is on. The existing `enabled` keeps its meaning (warnings), so nothing changes after the upgrade.
- **E-mail only.** Pushover allows 1024 characters, too few for several plants.
- **Sent from 8 o'clock on the first**, so that the Solar-Log has uploaded the last day by then. A failed delivery is repeated every hour until the end of the seventh; the same window covers a hub that was off on the first. Later the report is no longer news.
- **All or nothing:** when the database does not answer, the report waits for the next attempt instead of going out with holes.
- **The comparison uses only days that have a yield in both years.** Otherwise a gap would look like a bad month. The report says so when days were left out. Years have a different number of days in February; the 29th alone is not worth a remark.
- **Problems are the warnings of the hub.** So far `alerts.json` forgot them once their end was delivered. It now keeps ended ones for 100 days, and the time since when it does so. The first report can thus say from when on problems were recorded instead of claiming that there were none. Equal problems are listed once with all their periods. Days without a yield are named as well, because they lower the sum.
- **Text and HTML:** the HTML part shows a table, the text part has the same content.
- **The button sends the last report with the values in the form** and does not count as the monthly delivery.

## Risks

- The revenue uses the remuneration entered now, like the UI does.
- Older images do not read version 9; the copy `config.v8.json` is the way back.
