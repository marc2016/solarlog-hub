## ADDED Requirements

### Requirement: Facts about the plant from base_vars.js
The service SHALL read these facts from `base_vars.js`, each only when it is there: installed power (`AnlagenKWP` in W, otherwise the number in `HPLeistung`), module text (`HPModul`), inverter text (`HPWR`), orientation (`HPAusricht`), commissioning (`HPInbetrieb`), site (`HPStandort`), model and firmware of the Solar-Log, and per inverter its name, type, module power and named strings. Missing or unreadable facts SHALL NOT make an import fail.

#### Scenario: Complete description
- **WHEN** the file has `AnlagenKWP=75150`, `HPLeistung="75,15 kWp"` and `HPInbetrieb="29.06.2010"`
- **THEN** the installed power is 75.15 kWp and the commissioning date is 2010-06-29

#### Scenario: Empty description
- **WHEN** all `HP…` texts are empty
- **THEN** only the installed power and the inverters are known

### Requirement: Number of modules
The number of modules and their power SHALL be taken from the module text when it names them. A number that does not fit the installed power SHALL be ignored. A missing number SHALL be estimated from the installed power and the power per module, and marked as an estimate. When the text names several different values, the service SHALL derive nothing.

#### Scenario: Number in the text
- **WHEN** the text is `ABC 2100, 225Wp_334 Module` and the power is 75.15 kWp
- **THEN** there are 334 modules of 225 W, not marked as an estimate

#### Scenario: Only the type
- **WHEN** the text is `OKTOLON 190M36V1` and the power is 103.76 kWp
- **THEN** there are 546 modules of 190 W, marked as an estimate

#### Scenario: Two module types
- **WHEN** the text is `100 x 225 Wp, 50 x 230 Wp`
- **THEN** neither a number of modules nor a power per module is given
