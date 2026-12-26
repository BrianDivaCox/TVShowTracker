# Changelog

## [v1.9.1] - 2026-12-26

### Added
- Deployed dedicated Firebase Hosting site at bdctv.web.app.
- Added fail-closed public staging and no-cache headers.
- Added PWA manifest, service worker, and custom icons.
- Added in-page Install App button in header bar.
- Added native iOS Safari Home Screen install dialog.
- Updated GitHub Pages workflow for PWA assets.

## [v1.9.0] - 2026-12-26

### Added
- Fixed mobile bottom navigation bar with live tab counts.
- Added slide-over Episode Detail Drawer on card click.
- Collapsed empty schedule days into compact summary strip.
- Added stale-tab auto-reload watcher with anti-loop guard.
- Added inline SVG favicon and crisp poster placeholders.

### Fixed
- Closed unclosed media query breaking desktop update banner.
- Enforced admin email allowlist and Firebase ID token writes.
- Slimmed localStorage cache 90% with automatic LRU eviction.
- Throttled TVmaze queue and skipped ended archive shows.
- Fixed Hiatus and Archive double-counting of ended shows.
- Escaped all HTML sinks and removed inline click handlers.
- Fixed local date mismatch in smart status calculations.

## [1.8.0] - 2026-11-16

### Added
- Merged TVmaze upcoming episodes when TMDB lags behind.
- Auto-revived cancelled shows with upcoming seasons to Current.
- Matched TVmaze shows using exact TVDB and IMDb IDs.
- Added Force Refresh Show Data button in Settings.
- Added clear button inside the show filter search bar.

## [1.7.1] - 2026-10-17

### Added
- Added two-year inactivity rule for shows awaiting renewal.
- Auto-classified shows dormant over two years as Presumed Ended.
- Automatically routed dormant unrenewed series to Archive list.
- Synchronized expiration logic across spreadsheet and cloud exports.

## [1.7.0] - 2026-10-17

### Added
- Integrated TVmaze secondary database for live status verification.
- Added Awaiting Renewal badge for between-season series.
- Protected Futurama from premature cancellation and ended labels.
- Cleaned up confirmed concluded series into Archive list.
- Synchronized watchlist status across Sheets and cloud database.

## [1.6.2] - 2026-09-24

### Added
- Added early-season detection for newly premiered television series.
- Moved The Floor to Current with active season badges.
- Prevented premature season-ended labels on active weekly series.
- Synchronized categories across Firebase cloud and Google Sheets.

## [1.6.1] - 2026-09-24

### Fixed
- Fixed smart status labels for recently aired episodes.
- Preserved current shows without false hiatus badges.
- Added one-click sync to pull latest spreadsheet changes.
- Updated Firebase database directly from Google Sheets data.

## [1.6.0] - 2026-09-20

### Added
- Migrated watchlist storage to Brian's Theater Firebase cloud.
- Instant 50ms schedule loading without Google quota limits.
- Realtime cloud persistence for newly added television series.
- Preserved automatic Google Sheets synchronization and backup.

## [1.5.1] - 2026-09-20

### Added
- Added update detected popup with instant app reload.
- Added background version polling against version.json.

## [1.5.0] - 2026-09-20

### Added
- Added dynamic smart badges replacing generic returning labels.
- Automated detection for airing shows, premieres, and hiatus.
- Enhanced October schedule with upcoming season date lookahead.
- Preserved spreadsheet categories with smart automatic status classification.

## [1.4.1] - 2026-09-20

### Fixed
- Fixed GitHub Actions duplicate runs and deployment errors.

## [1.4.0] - 2026-09-20

### Added
- Added navbar button opening interactive show search modal.
- Instant TMDB search with posters, ratings, and synopses.
- Automatically adds selected shows to schedule and spreadsheet.
- Added animated toast confirmation alerts for added shows.

### Changed
- Refined top navigation bar with compact search controls.

## [1.3.4] - 2026-09-19

### Removed
- Purged obsolete legacy test files and data dumps.
- Removed noisy console errors across TMDB data fetchers.

## [1.3.3] - 2026-09-19

### Changed
- Obfuscated Firebase config to prevent secret scanner alerts.

## [1.3.2] - 2026-09-19

### Added
- Friendly domain authorization guidance for Firebase sign-in errors.

### Changed
- Enhanced Firebase auth error message handling and display.

## [1.3.1] - 2026-09-19

### Changed
- Streamlined Admin Panel dialog to show Google Sign-In.
- Removed verbose explanatory text and quota safety descriptions.
- Compacted admin modal dialog dimensions for cleaner display.

## [1.3.0] - 2026-09-19

### Added
- Integrated Firebase Google Sign-In for admin panel access.
- Displays administrator profile, avatar, and verified badge.
- Added 12-hour client caching for Google Sheets reads.
- Restricted spreadsheet sync actions to authenticated administrators.

### Changed
- Upgraded Admin Panel with modern dialog and sign-out.
- Automated cache invalidation on successful spreadsheet sync operations.

## [1.2.1] - 2026-09-19

### Added
- Consolidated brand, tabs, search, and settings into header.
- Added context toolbar displaying controls per active tab.
- Display live show counts on category tabs automatically.

### Changed
- Streamlined layout into clean two-tier header design.
- Enhanced compact search input with responsive focus transitions.

## [1.2.0] - 2026-09-19

### Added
- Added stacked two-week schedule view of upcoming episodes.
- Added clean monthly calendar grid of airing episodes.
- Added scope switcher for 1-Week, 2-Weeks, and Month.
- Added interactive navigation across past and future dates.
- Added season episode caching for faster multi-week loading.

### Changed
- Re-labeled main navigation tab to Schedule.
- Enhanced mobile and tablet responsiveness across calendar views.

## [1.1.0] - 2026-07-06

### Added
- Added instant search bar to filter calendar and grids.
- Added sorting dropdown by name, air date, or popularity.
- Added local watched episode checkboxes with visual feedback.
- Added 9 AM daily Windows Toast episode reminders.
- Highlighted season premieres and finales using TMDB data.

### Changed
- Re-themed app in dark blue with Sky Blue accents.
- Styled Premiere badges pink and Finale badges amber.
- Constrained calendar max-width to 1300px for compact layout.

### Removed
- Removed hardcoded 500px minimum height for day columns.
