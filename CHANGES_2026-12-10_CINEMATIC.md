# RoomieMatch cinematic landing and card refinements — 2026-12-10

- Rebuilt the authenticated Home view as an editorial, full-viewport cinematic hero with warm interior imagery, serif headlines, minimal navigation, and two glass information panels.
- Added a three-scene pinned scroll story with scroll-linked crossfades, controlled scale/parallax movement, and progress feedback. Uses requestAnimationFrame and cleans up listeners on route changes.
- Added reduced-motion fallback that presents the scenes as normal stacked content.
- Reworked the authentication split panel from green to a warm burgundy/terracotta editorial photo treatment, retaining all existing login/signup/reset forms and flows.
- Updated roommate cards so the person's name and age are accompanied by a clear “Has a place” or “Looking for a place” label.
- Preserved APIs, database, AI service, profile editor, and unrelated views.
- Uses remote Unsplash photography and Google Fonts; these require an internet connection.
- Validation: `node --check client/js/main.js`, `node --check client/js/components.js`, and `npm test` passed.
