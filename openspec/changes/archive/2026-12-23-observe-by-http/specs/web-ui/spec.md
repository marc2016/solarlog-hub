## ADDED Requirements

### Requirement: Observed plants in the overview
The overview SHALL show observed installations in their own section below the own ones. Without observed installations the section SHALL NOT appear.

#### Scenario: One observed plant
- **WHEN** `Nachbar` is marked as observed and `Hausdach` is not
- **THEN** `Nachbar` appears under "Beobachtete Anlagen" and `Hausdach` above it
