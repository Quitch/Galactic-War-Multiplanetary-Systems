# CHANGELOG

## Unreleased

- Requires Mod Changelogs, which Community Mods installs with this mod

## v3.0.2 - 2026-11-28

- Fixed Planetary Annihilation's systems missing from the Galactic War tabs for some install orders
- Fixed tabs listing a Planetary Annihilation system twice when a map pack also ships it
- The Galactic War seed no longer changes once map pack systems finish sorting

## v3.0.1 - 2026-10-01

- The Galactic War setup screen no longer freezes while map pack systems are sorted, after its first visit

## v3.0.0 - 2026-08-04

- Include Planetary Annihilation's own systems in the Galactic War tabs
- A Galactic War tab no longer offers systems another selected source already provides
- Avoid user systems being dropped due to a race condition
- Fixed your saved systems potentially being lost on a new profile
- Fixed a tab going missing when no installed map pack had systems of that kind
- Fixed the two systems added to Planetary Annihilation since 2022 being absent
- Fixed one malformed system stopping every premade and user system appearing
- Fixed Galactic War hanging when a tab matched no map pack systems
- Systems with no planets are no longer listed
- Improved loading speed
- Log map pack files which cannot be read

## v2.3.0 - 2023-08-15

- Removed Shared Systems for Galactic War as a dependency

## v2.2.0 - 2022-12-31

- Added System Sharing for Titans & Classic as a mod dependency
- Added a Single Planet Systems tab
- Fix Shared Systems for Galactic War not counting systems in this mod's tabs until the Systems selection was changed

## v2.1.0 - 2022-07-08

- Include premade and user systems in the multiplanetary map tabs - does not affect Galactic War

## v2.0.0 - 2022-07-07

- Build map list dynamically
- Add map list for multiplanetary systems with only one starting planet
- Changed mod name from Galactic War Multiplanetary Systems to Multiplanetary System Tabs

## v1.0.3 - 2021-12-04

- Fixed Team Burning Systems' Omega Belt potentially being loaded twice

## v1.0.2 - 2021-07-22

- Much cleaner implementation under the hood

## v1.0.1 - 2021-05-09

- Fixed map count sometimes being shown as 0, causing an infinite load

## v1.0.0 - 2021-05-04

- Initial release
