# Design

## Decisions

- **The page asks Open-Meteo, not the database.** Every day can be shown at once, also days the exporters never stored, and the database contract needs no new query. Stored values are for Grafana. Days older than 90 days come from the archive service.
- **Same points as open-meteo-exporter:** tag `system`, `cloud_cover` as integer, `direct_radiation` and `diffuse_radiation` as float, time as delivered (the radiation is the mean of the hour before). InfluxDB rejects a field whose type changes, so the types are fixed. Measurement and `system` can be set per plant, because the exporters had them as free settings.
- **The last 90 days are written after a start, then the last two days each hour.** Writing a point again replaces it. This closes gaps from any outage without asking the database what is there. After a failed write the next one covers the 90 days again.
- **Forecast = irradiance on the tilted surface x 0.8 x power**, the same guide value as in the comparison. It knows nothing about shade or snow.
- **The forecast is returned in 10-minute steps** between the middles of the hours, so that it shares the time axis of the power curve.
- **The weather has its own charts below the power curve.** W/m² and % on the axis of the power would suggest relations that are only a matter of scale.
- **Answers are cached for 30 minutes**; the location is rounded to two decimals as before.
- **The script configures the hub through its API**, with the password of the container's environment. The hub validates the values and stays the only writer of `config.json`. The hub is updated first, because an older one does not know the settings.
- **A weather exporter belongs to the plant** whose name equals `SYSTEM_NAME`, else `SOLAR_LOG_NAME` from its variables, else the plant of the exporter with the same service suffix. One that fits no plant keeps running, and the script prints its coordinates.
- **Coordinates entered in the hub win** over those of the exporter.
