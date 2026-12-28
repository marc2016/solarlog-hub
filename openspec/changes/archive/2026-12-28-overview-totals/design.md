# Design

## Decisions

- **The server adds up.** Tariffs, the local day and the cached queries are there already. The browser would need a year of daily yields of every plant.
- **Only values of today count as current power and today's yield.** The current values of a plant reach back 24 hours. Before sunrise they are those of the evening before, which must not be added to the values of today.
- **Today's yield is the larger one of the current values and the stored daily yield.** Either can be missing or older than the other, and the yield never falls during a day. Month and year include it, so that the three numbers fit together.
- **Revenue counts only plants with a feed-in tariff**, and the answer says how many these are. A plant without a tariff is not worth 0 euros, its value is unknown.
- **A plant that cannot be read is named and left out.** One failure must not hide the others. When none can be read, the request fails like the other live-data routes.
- **Loaded for new data and every 5 minutes, not with the 30 s refresh**, like the small charts.
- **Shown from two own plants on.** With one, the sum would repeat its card.
