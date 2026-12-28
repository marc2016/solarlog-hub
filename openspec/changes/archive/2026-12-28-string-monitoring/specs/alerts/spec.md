## ADDED Requirements

### Requirement: Weak string
The service SHALL warn for each string whose DC power was below the threshold of the installation on each of the last three days that can be judged. The measure SHALL be the power to be expected from the other strings on that day. Only complete days of the last 14 SHALL be judged. The warning SHALL end when the newest of them reaches the threshold.

#### Scenario: One string loses half of its power
- **WHEN** `String 2` of `WR 01` delivers 40 % of its usual share on three days in a row and the threshold is 60 %
- **THEN** a warning starts that names the string, the inverter, the share and the threshold

#### Scenario: Repaired
- **WHEN** the newest judged day of a string with a warning reaches the threshold
- **THEN** the warning ends

### Requirement: Expected power of a string
The expected power of a string SHALL follow from the power of the other strings on that day and the usual ratio between them. The usual ratio SHALL come from the 30 days before the last 14. While a warning is active, it SHALL come from the 30 days that end 14 days before its start.

#### Scenario: Different sizes and directions
- **WHEN** a string has always delivered half as much as the others
- **THEN** no warning starts

#### Scenario: Defect lasts for months
- **WHEN** a string has been weak for 60 days
- **THEN** its warning is still active

#### Scenario: Plant extended
- **WHEN** a new inverter with strings of its own is added
- **THEN** neither the old nor the new strings cause a warning

### Requirement: Days that say nothing about a string
A day SHALL NOT be judged and SHALL NOT count as a reference day
- for any string, when the strings together delivered less than 20 % of the best day of the period
- for the strings of an inverter that delivered nothing all day

A string SHALL NOT be judged with fewer than five reference days, when it usually delivered less than 5 % of the average string, or when the installation has no other string to compare it with.

#### Scenario: Dark days
- **WHEN** three days are so dark that all strings deliver hardly anything
- **THEN** no warning for a string starts, and an existing one stays

#### Scenario: Inverter fails
- **WHEN** an inverter with two strings delivers nothing for several days
- **THEN** only the warning for the inverter starts

#### Scenario: Unused input
- **WHEN** an inverter reports a second string that never delivers anything
- **THEN** no warning starts for it
