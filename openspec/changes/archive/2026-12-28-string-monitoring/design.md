# Design

## Decisions

- **A string is judged by its own past, not by a nominal value.** Strings differ in size and direction, and the hub knows neither. In the reference days the service learns how strong a string usually is relative to the average string of the plant. What the other strings deliver on a day then gives the expected power of this one. Weather and season affect all strings and mostly cancel out.
- **The whole plant is compared, not one inverter.** Many Solar-Logs report a single string per inverter, so there would be nothing to compare within one.
- **The median of the other strings gives the expectation.** A second broken string or an added inverter then does not distort it.
- **Reference days are the 30 days before the 14 that are judged.** For an active warning both end where it started. Otherwise a lasting defect would become the new normal and end its own warning. They are queried separately, so the cost does not grow with the age of a warning.
- **The existing threshold and switch apply.** A dead string of two in parallel (50 %) is found with the default of 60 %. A separate setting would need a new config version for little gain.
- **Days on which an inverter delivers nothing at all are left out for its strings.** The inverter rule reports that, and one failure must not cause several warnings.
- **Daily means come in 24-hour windows from a given start.** The service passes local midnight, so no database needs time zone support. A change of daylight saving time moves the windows by one hour at night, when there is no power.
- **Power and voltage are two charts with the same time axis,** not one with two scales. Each view holds at most eight strings, the number of distinguishable colours. Inverters stay together and further ones are reached by a selection, because a sum of the remaining strings would make no sense for the voltage.

## Risks

- A string that was already weak when the reference days began is not reported. The curves show it.
- When all strings become weak in the same way, nothing is reported here. That is a matter for the yield rules.
- Snow on one roof or low winter sun behind an obstacle can cause a warning, as with the yield rules.
