# Design

## Decisions

- **The facts are kept in memory.** Every import reads `base_vars.js`, also when there is no new data, and enabled installations import right after a start. Storing them would need a new config version for values that the source always has.
- **`AnlagenKWP` wins over the text `HPLeistung`.** The Solar-Log calculates with the number. A text that says something else is shown next to it.
- **Module texts are free text,** such as `sunpro PSE2100, 225Wp_334 Module` or `OKTOLON 190M36V1`. The text itself is always shown. A number of modules is only taken from it when it fits the installed power (50 to 800 W per module).
- **Estimates are marked.** Without a number of modules, it is the power divided by the watts of a module. Without watts, a single three-digit number from 100 to 750 in the type counts as watts. With several different values, for example two module types, nothing is derived.
- **Nothing is taken over by itself.** The power feeds comparison, forecast and warnings, so a person confirms it. Entered values are never replaced.
- **Orientation stays a text.** `Süd, 25°` cannot be told safely from `35 Grad; 18 Grad von süd nach west`, and wrong angles would spoil the forecast.
- **Operator and e-mail address are not returned.** They are personal data and say nothing about the plant. Public links do not show any of these facts.
