# UI refresh — 8 December 2026

This update extends the existing Aurora Glass / sage-green visual language across the app without changing application behavior or backend/ML code.

- Unified typography, spacing, surface treatments, borders, shadows, and focus states.
- Refined sidebar and floating controls.
- Applied consistent styling to dashboard stats, cards, profile panels, forms, Taste Lab, AI Lab, modals, request surfaces, and data tables.
- Improved tablet/mobile layout rules and reduced-motion handling.
- Preserved the existing light/dark theme variables, chat features, and hidden-but-scrollable scrollbars.

Validation performed: JavaScript syntax checks and `npm test` (all smoke tests passed).

## Follow-up polish — 2026-12-08
- Replaced the previous house-only brand mark with a distinct RoomieMatch icon and cache-busted the favicon reference.
- Added a first-load brand animation: the centered logo travels to the navigation brand position, then the app content reveals from the center. Reduced-motion preferences are respected.
- Rebuilt the Messages view with a searchable inbox, clearer conversation identity rows, improved thread header, and responsive mobile behavior.
- Hardened profile avatars against broken/expired photo URLs and fixed sizing/cropping in the inbox.
- Restyled Discover's “Looking for a place” / “Has a place” label as a high-contrast badge so it remains readable over profile cover photos.
- Verified JavaScript syntax and the full Node smoke-test suite.
