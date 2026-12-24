## ADDED Requirements

### Requirement: The script keeps itself up to date
On start the script SHALL compare itself with the version on `main`, replace its own file when they differ, and continue with the new version. It SHALL NOT do so when `HUB_UPDATE=no` is set or its file is tracked by git. It SHALL NOT update the hub without being asked.

#### Scenario: Newer version
- **WHEN** the script starts and `main` holds another version
- **THEN** the file is replaced with the same mode, and the menu is that of the new version

### Requirement: A failed self-update does no harm
When the newest version cannot be loaded, is incomplete or cannot be stored, the script SHALL say so and continue with the present version.

#### Scenario: No network
- **WHEN** the download fails
- **THEN** the file is unchanged and the script continues

#### Scenario: Download cut off
- **WHEN** only a part of the new version arrives
- **THEN** the file is unchanged and the script continues
