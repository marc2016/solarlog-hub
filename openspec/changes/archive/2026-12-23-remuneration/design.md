# Design

## Decisions

- **Computed from the stored daily yields, nothing new is stored in the databases.** Changing the tariff corrects all amounts at once, also for the past.
- **One tariff per installation.** Plants with tiered rates or several sections enter the average rate. A list of rates would complicate the form for everyone.
- **Self-consumption is an assumed share.** A Solar-Log yield file has no feed-in meter, so the page labels such amounts as an estimate.
- **Forecast only after a year of data,** because the seasons differ. It is the average per day since the first stored yield, without degradation or changing prices.
- **"12.500" is refused** instead of guessed: it could mean 12.5 or 12500.
- The facts are one optional object, so an installation without them looks exactly like before.
