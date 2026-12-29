# web-ui Specification

## Purpose

What the user can see and set in the web interface.

## Requirements

### Requirement: Served by the hub
The service SHALL serve the web interface from `/` on `HTTP_PORT`, with no separate web server. Deep links to UI pages SHALL load the interface.

#### Scenario: Open the UI
- **WHEN** the user opens `http://<host>:8080/` in a current desktop or mobile browser
- **THEN** the login page is shown, or the overview when a session exists

#### Scenario: Reload on a sub page
- **WHEN** the user reloads `http://<host>:8080/installations/abc`
- **THEN** the interface loads and shows that installation

### Requirement: Login page
The UI SHALL show a form for user name and password until the user is logged in. It SHALL say that `ADMIN_PASSWORD` belongs to the user `admin`. It SHALL show an error for a wrong user name or password and a waiting hint on `429`. It SHALL offer logout on every page.

#### Scenario: Wrong password
- **WHEN** the user submits a wrong password
- **THEN** the form shows "Benutzername oder Passwort falsch" and stays on the login page

### Requirement: First-run guidance
When no enabled database or no installation exists, the overview SHALL guide the user to set up a database first and then add an installation.

#### Scenario: Fresh install
- **WHEN** a logged-in user opens the UI with an empty configuration
- **THEN** the overview shows steps linking to the database page and to "Add installation"

### Requirement: Overview page
The overview SHALL list all installations. For each one it SHALL show:
- the name and whether it is enabled
- the current total power and today's yield from `live-data`, with the age of the data
- without values from the last 24 hours, the time and age of the last stored data instead, or that nothing is stored yet
- the result and time of the last import, any error message, and the next planned import

The page SHALL refresh this data at least every 30 s while it is open.

#### Scenario: Failed import visible
- **WHEN** the last import of `Scheune` failed
- **THEN** its entry is highlighted as failed and shows the error message and time

#### Scenario: Solar-Log stopped uploading
- **WHEN** imports succeed but the newest stored record is from 2026-01-23 08:20
- **THEN** the entry shows "Letzte Daten vom 23.01.2026, 08:20" with its age

### Requirement: Installation management
The UI SHALL let the user add, edit, enable/disable and delete installations with every field from `installation-config`. It SHALL show the API's per-field validation errors next to the fields. Password fields SHALL show only whether a password is set, and SHALL keep it unless the user types a new one or clears it explicitly. Deleting SHALL require confirmation that names the installation and says that its stored data stays.

#### Scenario: Add installation
- **WHEN** the user fills in name `Scheune`, host, credentials and directory, and saves
- **THEN** the installation appears in the overview and its first import starts

#### Scenario: Validation error
- **WHEN** the user saves interval 10
- **THEN** the interval field shows the error from the API and nothing is saved

#### Scenario: Rename warning
- **WHEN** the user changes the name of an existing installation and saves
- **THEN** a confirmation explains that new data goes to the new `system` tag before the change is saved

### Requirement: Connection test buttons
The installation form and the database form SHALL each have a "Test connection" button that calls the matching test endpoint with the values currently in the form, and shows the result without saving. For FTP, the result SHALL include whether `base_vars.js` was found and the number of inverters.

#### Scenario: Test before saving
- **WHEN** the user enters FTP settings and clicks "Test connection"
- **THEN** the form shows "Connected – base_vars.js found, 11 inverters" or the error, and nothing is stored

### Requirement: Installation detail page
For each installation, the UI SHALL show:
- its import status, with a manual "Import now" button that is disabled while an import runs
- the current values per inverter
- a line chart of today's power per inverter, with a date picker for other days
- a bar chart of daily yield over the last 30 days

#### Scenario: Import now
- **WHEN** the user clicks "Import now" on an idle installation
- **THEN** the status switches to running, and after the import finishes it shows the new result without a page reload

#### Scenario: Earlier day
- **WHEN** the user picks 2024-06-21 in the date picker
- **THEN** the power chart shows the curve of that day

#### Scenario: No data yet
- **WHEN** an installation has no stored data
- **THEN** the charts show "No data yet" instead of an empty chart

### Requirement: Language and layout
The UI SHALL be in German, SHALL format numbers, dates and times for the `de-DE` locale in `TIMEZONE`, and SHALL be usable on screens 360 px wide and up.

#### Scenario: Phone
- **WHEN** the overview is opened on a 390 px wide phone
- **THEN** all content is readable without horizontal scrolling

### Requirement: Database page
The UI SHALL list the configured databases and let the user add, edit, enable/disable, test and delete them. The form SHALL be built from the driver's field description, with the same validation display and secret handling as the installation form. It SHALL mark the database that live values are read from.

#### Scenario: Change bucket
- **WHEN** the user changes the bucket and saves
- **THEN** a confirmation is shown, and the next imports write to the new bucket

#### Scenario: Delete a database
- **WHEN** the user deletes a database
- **THEN** a confirmation names it and says that its data stays

### Requirement: Result per database
When more than one database took part in an import, the installation page SHALL show the result for each of them.

#### Scenario: One database failed
- **WHEN** the last import failed for one of two databases
- **THEN** the page shows the error next to that database and the points written to the other one

### Requirement: Logo
The UI SHALL show the Solarlog Hub logo, a honeycomb of six cells around a sun-coloured core, in the header, on the login page and as the browser icon. It SHALL be a vector file that needs no background.

#### Scenario: Browser tab
- **WHEN** the user opens the interface
- **THEN** the browser tab and the header show the logo

### Requirement: Pictures for the README
The README SHALL show the main pages of the web interface. The pictures SHALL be generated by one command from made-up data and SHALL NOT contain data, addresses or credentials of real installations.

#### Scenario: The interface changes
- **WHEN** a developer runs `npm run screenshots`
- **THEN** all pictures in `docs/` are rendered again with the current interface

### Requirement: Phone layout
On a screen 360 px wide the navigation SHALL be fully readable and no page SHALL scroll sideways.

#### Scenario: Navigation on a phone
- **WHEN** the user opens an installation on a screen 360 px wide
- **THEN** all navigation entries, the search, the bell and the logout button are fully visible

### Requirement: Revenue section
The installation form SHALL offer the plant facts in a section that is closed until one of them is set. The installation page SHALL show the revenue, and the payback when the cost is known, only when a feed-in tariff is set. It SHALL say when amounts are estimated from an assumed self-consumption and when yields before the first stored day are missing.

#### Scenario: No tariff
- **WHEN** an installation has no feed-in tariff
- **THEN** its page shows no revenue section and no empty fields

#### Scenario: Payback
- **WHEN** the plant earned 43 % of its cost of 12,500 euros
- **THEN** the page shows a progress bar with "43 % von 12.500 € eingespielt"

### Requirement: Observed plants in the overview
The overview SHALL show observed installations in their own section below the own ones. Without observed installations the section SHALL NOT appear.

#### Scenario: One observed plant
- **WHEN** `Nachbar` is marked as observed and `Hausdach` is not
- **THEN** `Nachbar` appears under "Beobachtete Anlagen" and `Hausdach` above it

### Requirement: Comparison section
The installation page SHALL show the comparison as a chart and a table when the installation's power is known, and SHALL name the sources of the reference values. The form SHALL say that the rounded location is sent to these services.

#### Scenario: No power entered
- **WHEN** an installation has no installed power
- **THEN** its page shows no comparison

### Requirement: Warnings page
The UI SHALL have a page with the current warnings and the settings of e-mail and Pushover. Each channel SHALL have a button that sends a test message with the values in the form. The monthly report SHALL have its own switch below e-mail and a button that sends the last report with the values in the form. A failed delivery SHALL be shown there.

#### Scenario: Test before saving
- **WHEN** the user enters a token and a user key and sends a test message
- **THEN** the result is shown and nothing is stored

#### Scenario: Only the report
- **WHEN** the user switches on only the monthly report
- **THEN** the fields for the mail server and the recipients appear

### Requirement: Warnings next to the plants
The installation page SHALL show the current warnings of its installation. Without warnings, nothing SHALL be shown there. The overview SHALL NOT list warnings, so that it starts with the plants.

#### Scenario: Failed inverter
- **WHEN** a warning for `WR 1` of `Dach` is active
- **THEN** the page of `Dach` shows it, and the overview shows it only in the bell

### Requirement: Stored data of an installation
The installation page SHALL show the first and last record, the share of days with data and the number of missing days. It SHALL show every month since the first stored day in a grid of years and months that tells complete months, months with gaps, months with daily yields only and empty months apart, not by colour alone. It SHALL list the gaps with their dates.

#### Scenario: Gap in May
- **WHEN** 2 to 4 May 2024 are missing
- **THEN** the grid marks May 2024 with 3 affected days, and the list shows the range

#### Scenario: Complete data
- **WHEN** nothing is missing
- **THEN** the section says that there are no gaps

### Requirement: Stored data of all installations
The UI SHALL have a page, linked from the overview, that lists for every installation since when and until when data is stored, the share of days with data and the missing days. For an installation whose last record is at least 24 hours old, it SHALL show for how many full days there has been no data. A failed query SHALL be shown in the row of its installation and SHALL NOT hide the others.

#### Scenario: Eleven plants
- **WHEN** the user opens the page
- **THEN** the plants are queried one after the other and each row fills as soon as its answer is there

#### Scenario: Plant that stopped
- **WHEN** the last record of `Dach` is 10 days and 3 hours old and the one of `Scheune` 14 hours
- **THEN** the column "Keine Daten seit" shows "10 Tagen" for `Dach` and "–" for `Scheune`

### Requirement: Warning bell
The header SHALL show a bell on every page. With current warnings it SHALL show their number. A click SHALL open a list with the installation, text and start of each warning, where the installation links to its page. Without warnings the list SHALL say so. The list SHALL close on Escape, on a click outside and when a link in it is followed. When the warnings cannot be loaded, the list SHALL show the error.

#### Scenario: Four warnings
- **WHEN** four warnings are active and the user opens any page
- **THEN** the bell shows 4, and a click lists all four

#### Scenario: Go to the plant
- **WHEN** the user follows the link of `Dach` in the list
- **THEN** the page of `Dach` opens and the list closes

#### Scenario: Nothing wrong
- **WHEN** no warning is active
- **THEN** the bell shows no number, and the list says that there are no warnings

### Requirement: Users page
The UI SHALL have a page for users with write access that lists all users with their role and lets them add, change and delete users. A deletion SHALL be confirmed first. `admin` SHALL be listed with a note that its password comes from `ADMIN_PASSWORD`.

#### Scenario: Add a reader
- **WHEN** the user enters a name and a password and saves with "Lesen"
- **THEN** the list shows the new user with that role

### Requirement: Read-only view
For a user with the role `read` the UI SHALL show the same pages without anything that changes the hub: no buttons to add, edit, import or test, no settings of the recipients and no users page. A direct link to a form SHALL explain that write access is missing.

#### Scenario: Reader opens a plant
- **WHEN** a user with `read` opens the page of an installation
- **THEN** values and charts are shown, and neither "Jetzt importieren" nor "Bearbeiten"

### Requirement: Small charts in the overview
For each installation with data in the current month, the overview SHALL show a curve of today's power, summed over the inverters, with its peak, and a bar chart with one bar per day of the current month and the sum of the month. Pointing at or tapping a chart SHALL show the time or day and its value.

#### Scenario: Current data
- **WHEN** `Hausdach` has data of today and of the days before
- **THEN** its entry shows today's curve with the peak, and the bars of the month with the sum

#### Scenario: Read a day
- **WHEN** the user points at the bar of 3 June
- **THEN** the date and the yield of that day are shown

#### Scenario: Nothing recorded today
- **WHEN** the newest data of an installation is from an earlier day of this month
- **THEN** the month chart is shown, and the curve says that there is no data today

### Requirement: Queries for the small charts
The small charts SHALL be reloaded when new data of the installation is stored, and SHALL NOT be reloaded with every refresh of the overview. An installation without data in the current month SHALL show no charts and SHALL NOT cause queries for them.

#### Scenario: Refresh without new data
- **WHEN** the overview refreshes after 30 s and no installation has new data
- **THEN** no chart is loaded again

#### Scenario: Solar-Log stopped uploading
- **WHEN** the newest stored record is 11 months old
- **THEN** the entry shows the time of that record and no charts

### Requirement: Weather next to the power curve
For an installation with a location, the installation page SHALL show radiation and cloud cover of the selected day below the power curve, on the same time axis, and as a table. It SHALL name Open-Meteo as the source. When the weather cannot be loaded or stored, a message SHALL say so and the power curve SHALL stay.

#### Scenario: Weak day
- **WHEN** the user selects a day with little yield
- **THEN** the page shows the clouds and the radiation of that day

### Requirement: Forecast on the installation page
With location, tilt, azimuth and power, the installation page SHALL show the expected yield of today and tomorrow and draw the expected power into today's curve of all inverters together. The form SHALL say which facts are needed for what, and that the rounded location is sent to the services.

#### Scenario: Before the first import of the day
- **WHEN** today has no stored values yet
- **THEN** the curve of today shows the forecast alone

### Requirement: Quick search
The header SHALL offer a search for installations on every page. It SHALL open with a click, with Ctrl+K or Cmd+K, and with `/` outside of input fields. The arrow keys SHALL move the selection, and Enter or a click SHALL open the page of the installation. The search SHALL close on Escape, on a click outside and when an installation is opened.

#### Scenario: Find a plant by a few letters
- **WHEN** the user presses `/` on any page, types `sch` and presses Enter
- **THEN** the page of `Scheune` opens and the search closes

#### Scenario: Slash in a field
- **WHEN** the user types `/` into the directory field of the installation form
- **THEN** the character is entered and the search stays closed

### Requirement: Quick search results
The search SHALL list all installations at first and, while the user types, only those whose name contains every typed word, regardless of case and of the spelling of umlauts. Names that begin with the typed text SHALL come first. Observed installations SHALL be marked. Without a match the search SHALL say so, and when the installations cannot be loaded it SHALL show the error.

#### Scenario: Umlauts
- **WHEN** the user types `mueller` or `muller`
- **THEN** the installation `Müller` is listed

#### Scenario: No match
- **WHEN** no name contains the typed text
- **THEN** the search says that no installation was found

### Requirement: Comparison of years
The installation page SHALL show a chart with one bar for every year from the first to the last one with data. The user SHALL be able to choose between the whole year and one month, which then shows that month of every year. A year without data for the choice SHALL have no bar.

#### Scenario: Every June
- **WHEN** the user selects "Juni"
- **THEN** the chart shows the yield of June for each year

### Requirement: Comparison of months
The installation page SHALL show a chart with the twelve months and one bar per selected year in each. At first the newest three years with data SHALL be selected. The user SHALL be able to select one to five years, and a year SHALL keep its colour while other years are switched.

#### Scenario: Add an older year
- **WHEN** 2024, 2025 and 2026 are shown and the user switches 2022 on
- **THEN** every month shows four bars, and the first three years keep their colours

### Requirement: Incomplete periods in the comparison
Bars of incomplete and running periods SHALL differ from complete ones in more than colour, and a note SHALL explain it. Pointing at or tapping a bar SHALL show the yield and, when days are missing, the number of stored days. Both charts SHALL also be available as tables with the same information.

#### Scenario: Month with a gap
- **WHEN** January 2026 has yields of 23 days
- **THEN** its bar is hatched and the tooltip says "23 von 31 Tagen"

#### Scenario: No data
- **WHEN** no daily yields are stored
- **THEN** both sections say that there is no data yet

### Requirement: Roofs in the form
The form of an installation SHALL show power, tilt and azimuth of one roof and SHALL let the user add and remove roofs. With several roofs it SHALL show these fields for each roof and the power of all roofs together. The installation page SHALL show the forecast for plants with several roofs too.

#### Scenario: Add a roof
- **GIVEN** a plant with power, tilt and azimuth
- **WHEN** the user adds a roof
- **THEN** the stored values are those of the first roof, and the second one is empty

#### Scenario: Remove a roof
- **WHEN** the user removes one of two roofs
- **THEN** the form shows the remaining one as that of a plant with a single roof

### Requirement: Dialog for public links
The installation page and the overview SHALL offer users with `write` a dialog that creates public links and lists them, on the installation page those of the installation and on the overview those for all installations. It SHALL say what visitors see.

#### Scenario: Reader
- **WHEN** a user with `read` opens the installation page or the overview
- **THEN** there is no button for the dialog

### Requirement: Creating and copying links
The form SHALL offer an optional name and an expiry: fixed periods, a date of choice or unlimited, with 30 days selected at first. Each link SHALL show its name and expiry and SHALL offer to copy it and to revoke it. Revoking SHALL be confirmed. Copying SHALL work without HTTPS too.

#### Scenario: Create and copy
- **WHEN** the user opens the dialog of `Dach`, enters the name `Oma`, creates the link and clicks "Kopieren"
- **THEN** the list shows `Oma` with a date 30 days ahead, and the full address of the public page is in the clipboard

### Requirement: List of all public links
The users page SHALL list all public links with the installation or "Alle Anlagen", name and expiry, and SHALL let the user copy and revoke them. Expired links SHALL be marked.

#### Scenario: Oversight
- **WHEN** `Dach` and `Scheune` have one link each
- **THEN** the users page shows both with their installation

### Requirement: Public overview
A link for all installations SHALL first show the total power and today's yield and a card per installation, which leads to the page of that installation.

#### Scenario: Link for all
- **WHEN** a visitor opens a link for all installations and follows `Scheune`
- **THEN** the values of `Scheune` are shown with a way back to all installations

### Requirement: Public page
`/share/<token>` SHALL show the installation of the link without a login: name, current values, power curve with a choice of the day, daily yields, comparison of years and months, and values per inverter. It SHALL contain no navigation and no links to other pages of the hub. For a link that does not work it SHALL say that the link is not valid. Its response SHALL ask search engines not to list it.

#### Scenario: Visitor on a phone
- **WHEN** somebody without a user opens the link on a screen 360 px wide
- **THEN** the page shows the plant, asks for no login and does not scroll sideways

#### Scenario: Expired link
- **WHEN** somebody opens an expired link
- **THEN** the page says "Dieser Link ist nicht gültig"

### Requirement: Strings on the installation page
The installation page SHALL show the DC power and the voltage per string of a day as two line charts with the same time axis and colours, with a date picker, and as a table. At most eight strings SHALL be shown at once. With more, a selection SHALL offer the others by inverter.

#### Scenario: Compare strings
- **WHEN** the user opens the page of an installation with two inverters with two strings each
- **THEN** both charts show four lines, named by inverter and string

#### Scenario: Many inverters
- **WHEN** the installation has ten inverters with one string each
- **THEN** the charts show the first eight, and the selection leads to the other two

#### Scenario: Nothing stored
- **WHEN** no string values are stored for the selected day
- **THEN** a text says so instead of empty charts

### Requirement: Download of yields
The installation page SHALL offer users of every role to download the yields as CSV, with a choice of daily, monthly or yearly values and of all years or one with data. Without stored yields it SHALL say so instead. A failed download SHALL show the error and SHALL save no file.

#### Scenario: Daily values of a year
- **WHEN** the user chooses "Tageswerte" and "2025" and clicks "CSV herunterladen"
- **THEN** the browser saves the file with the daily values of 2025

#### Scenario: Database not reachable
- **WHEN** the query fails
- **THEN** the page shows the message and no file is saved

### Requirement: Sums in the overview
With at least two own installations, the overview SHALL show above them the sum of their current power, and of their yield for today, the current month and the current year. Below each yield it SHALL show the revenue when at least one installation has a feed-in tariff, and SHALL say how many installations it covers when these are not all. It SHALL name installations without values of today and those that could not be read.

#### Scenario: Sum of all plants
- **WHEN** two own plants deliver 3 kW and 2 kW
- **THEN** the overview shows 5,00 kW above their cards

#### Scenario: One plant
- **WHEN** there is one own plant
- **THEN** no sums are shown and none are queried

#### Scenario: Night
- **WHEN** no plant has values of today yet
- **THEN** the overview says so instead of naming every plant, and shows no power

### Requirement: Queries for the sums
The sums SHALL be reloaded when new data of an own installation is stored, and SHALL NOT be reloaded with every refresh of the overview.

#### Scenario: Refresh without new data
- **WHEN** the overview refreshes after 30 s and no installation has new data
- **THEN** the sums are not loaded again

### Requirement: Button to refill gaps
The stored data of an installation SHALL offer users with `write` the button "Lücken nachladen" when there are gaps or interruptions. It SHALL be disabled while an import or a refill is running. After a refill, the section SHALL show on how many days with gaps data was added, how many files could not be read, or why it failed, and SHALL reload the stored data.

#### Scenario: Part of the days is found
- **WHEN** a refill added data on 1 of 3 days
- **THEN** the section shows "An 1 von 3 Tagen mit Lücken wurden Daten ergänzt" and the list of gaps is reloaded

#### Scenario: Reader
- **WHEN** a user with `read` opens the page
- **THEN** there is no button

#### Scenario: No gaps
- **WHEN** nothing is missing
- **THEN** there is no button

### Requirement: Facts from the Solar-Log on the installation page
The installation page SHALL show the facts that the import found about the plant, and the inverters with their module power and strings. Estimates SHALL be marked. Without any facts, the section SHALL be missing.

#### Scenario: Estimated number of modules
- **WHEN** the number of modules is an estimate of 546
- **THEN** the page shows "etwa 546" and says how it was calculated

### Requirement: Take over facts from the Solar-Log
Users with `write` SHALL be offered to take over the installed power and the commissioning date, as far as these are not entered yet. Entered values SHALL stay as they are.

#### Scenario: Power missing
- **WHEN** no power is entered, the Solar-Log names 75.15 kWp and the user clicks "Übernehmen"
- **THEN** 75.15 kWp are stored for the plant, the other plant facts stay, and the button disappears

#### Scenario: Everything entered
- **WHEN** power and commissioning date are entered
- **THEN** there is no button

### Requirement: Backups on the installation page
The installation page SHALL show users with `write` the backups of an installation with source `ftp` or `local` with date, content, name and size, each with a button to download it. It SHALL show the newest five and the others on request. It SHALL say when there are none and SHALL show why a list or a download failed. The list SHALL be loaded once per visit.

#### Scenario: Download
- **WHEN** the user clicks the button of `config_1a2b.dat`
- **THEN** the browser saves the file under that name

#### Scenario: Reader
- **WHEN** a user with `read` opens the page
- **THEN** the section is missing and nothing is loaded for it
