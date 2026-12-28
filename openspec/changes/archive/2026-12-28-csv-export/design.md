# Design

## Decisions

- **Format for a German spreadsheet:** semicolon, decimal comma, CRLF and UTF-8 with a byte order mark, so that Excel and LibreOffice open the file with a double click. Dates are ISO (`2026-12-28`), which both recognise and which sort correctly.
- **Gaps stay visible.** Between the first and the last stored day every period has a row. Without data its yield is empty, not 0, and months and years say how many of their days are stored. Nothing is extrapolated.
- **The same daily yields as the charts** are the source, so the sums match the page.
- **Revenue is calculated as in the revenue section**, with today's tariff for all years. With a share of self-consumption the heading says that it is estimated. Each row is rounded to cents, so the sum of many days can differ slightly from the month.
- **Yields have three decimals in kWh**, which is exact to the watt-hour.
- **One column per inverter** only with more than one, because otherwise it repeats the total.
- **Names cannot become formulas.** Inverter names come from the device. A cell that starts like a formula gets a leading apostrophe.
- **The page downloads with `fetch`** instead of a plain link, so that a failed query shows a message and is not saved as a file. The server chooses the file name.
- **Not part of public links**, which have their own routes.
