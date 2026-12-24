# Design

## Decisions

- **Three outcomes per rule: problem, fine, unknown.** Night, a failed weather service or an unreachable database say nothing about the plant, so "unknown" keeps the state as it is. Only "fine" ends a warning.
- **Yield rules look at the last three days that can be judged**, within the last 14 complete days. Days with an expected yield below 0.5 kWh/kWp are skipped: in dark winter weather small absolute differences are large shares. One good day ends the warning, so a value near the threshold does not flip every day.
- **A day counts once a newer day has data.** Otherwise a plant whose import stopped at noon would seem to have a bad day.
- **One threshold per plant** (default 60 %) for both yield rules. More settings would not be understood without the design in hand.
- **Inverters are judged within the day**, over the newest two hours of data. Every other inverter being well awake (100 W on average) for that long rules out dawn and east-west roofs. Inverters without any yield in 30 days are ignored, as retired ones stay in the Solar-Log's list.
- **"No new data" allows 24 hours plus the poll interval**, because a plant that is read once a day always has old data shortly before the next import.
- **State per warning and channel** in `alerts.json`, apart from `config.json`, since it changes without the user. A channel is noted once it accepted the message, so a failed delivery is repeated at the next check, for that channel only.
- **One message per check and channel** that lists everything new. Five inverters behind one fuse are one problem.
- **Observed plants do not warn by default.** Their owner has to act, not the user.
- **nodemailer for SMTP.** Node has no mail client, and STARTTLS, authentication and encoding are easy to get wrong. Pushover is one HTTP request and needs no package.

## Risks

- Snow and shading look like a defect. The rules need several days, the threshold is adjustable, and the messages name the numbers they are based on.
- A crash between sending and saving the state repeats a message. That is better than losing it.
