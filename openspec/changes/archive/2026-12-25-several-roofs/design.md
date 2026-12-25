# Design

## Decisions

- **`roofs` is only stored for two or more roofs.** One roof stays in `peakPower`, `tilt` and `azimuth`, so released keys keep their meaning and existing plants need no conversion.
- **`peakPower` is always the power of the whole plant.** With roofs the hub sets it to their sum. Everything that calculates per kWp stays as it is, and the total cannot contradict the roofs.
- **The forecast adds the power of the roofs; values per kWp are weighted by it.** Both follow from the same formula, irradiance x 0.8 x power, applied to each roof.
- **All or nothing:** if the irradiance of one roof is missing for a day, that day has no expected value. A sum without one roof would look like a low forecast.
- **One request per roof.** The services take one tilt and azimuth per request. Equal roofs share a cached answer. At most 10 roofs keep the number of requests small.
- **Every roof needs all three values.** The yield of a roof without its angles cannot be estimated.

## Limits

The forecast does not know the limit of an inverter. Stored values are per inverter, not per roof, so they are not compared roof by roof.
