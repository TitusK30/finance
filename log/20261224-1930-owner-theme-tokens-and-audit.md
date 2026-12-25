# One token system behind every color, and Classic and Light made whole (20261224r)
- Every color now comes from src/theme-tokens.js; a public test fails when one is written anywhere else. docs/THEMES.md lists the tokens.
- Classic: boxes that turned black keep their fill, the empty dots are real line icons (goals, loans, sheets, lists), the menu's three lines and stars stay, and switching back to Playful brings every emoji back without a reload.
- Light: the small category colors keep their hue but read as letters; washes, shadows and pop-ups follow the theme.
- The default look is the same except where letters were too faint: quiet gray letters are a touch lighter, and main buttons in pop-ups have dark letters like the other main buttons.
- New: test-smoke/theme-audit.js dresses about 160 screens and pop-ups in every theme and fails on unreadable letters, empty icon spots and colors that ignore the theme.
- Checked: public tests, names check, smoke, first-run and backup tests, the audit. Private tests not run (not on disk). Not tried on a real iPhone.
- Next: a theme picker and an editor.
