# Design

## Decisions

- **Existing routes, own schedule.** The charts load when a plant has new data, on a new day and every 5 minutes, not with the 30 s refresh. With eleven plants, the 30 s refresh would otherwise add 22 requests each time, for data that only changes with an import.
- **No queries for plants without data in the current month.** `lastRecordAt` already tells that both charts would be empty.
- **Plain SVG and CSS instead of uPlot.** The charts are about 140 px wide and need no axes or grid. The value under the pointer replaces the summary above the chart, because a tooltip would cover most of it.
- **Each chart has its own scale.** The shape of the day matters here; plants are compared on their pages. The peak and the sum are written above the charts.
- **The curve covers at least 06:00 to 20:00**, and more when there is power outside of it. So the curve grows from left to right during the day.
- **Today's bar falls back to the current values** when no daily yield is stored for today yet, so that it matches the number above it.
