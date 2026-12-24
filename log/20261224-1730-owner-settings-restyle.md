# Settings: one short screen, and a page behind each button (20261224m)
- Settings is now the bank card with Refresh, Set up, and six buttons (Bank and sync, Look and feel, Notifications, Security, Backups, About). Each opens its own page with a Back arrow; a swipe from the left edge follows the finger back. Every old button, id and saved value is unchanged; docs/SETTINGS-MAP.md says where each one went.
- New: src/settings-nav.js (pages, line icons, status lines, page slide), and one "Settings restyle" block in style.css (colors are names a theme can change).
- Every pop-up in the app: rises and sinks smoothly, stays still when it redraws (it used to rise again on every tap), dimmed page fades with the finger, rounder, solid buttons, stays above the keyboard, and messages show at the top while one is open. Reduced motion only fades.
- Checked: 68 public tests, names check, smoke test with the new test-smoke/settings-walk.js (every page and pop-up, both switches, both swipes, with and without motion), first-run and backup tests. Private tests not run (not on disk). Not tried on a real iPhone, including the keyboard part.
- Next: the Set up page in the same style.
