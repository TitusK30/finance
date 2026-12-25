# Themes

One file holds every color and the math between them: `src/theme-tokens.js`. It turns what is saved (`settings.theme`, `settings.my_themes`) into CSS variables on `<html>` before the page is drawn. `src/style.css` and the screens only ever use those variables.

**The rule:** never write a color anywhere else. `test-public/themes.test.js` fails when one appears in `src/*.js` or `src/style.css`. Need a color? Take one below.

## Tokens

| Token | What it is for |
|---|---|
| `--page-background`, `--page-wash` | The page, and the gradient or glow over it (`none` in most themes) |
| `--tile-background`, `--raised-background`, `--sheet-background` | Boxes, boxes on boxes, pop-ups |
| `--chip-background`, `--segment-track` | Behind chips, small boxes and typing boxes in pop-ups; the groove of a switcher |
| `--main-text`, `--soft-text`, `--muted-text` | Letters: normal, quiet on a colored wash, quiet |
| `--bar-track`, `--box-line`, `--input-line` | Lines and bar tracks, the line around an outlined box, around a typing box |
| `--ink` | Three numbers: `rgb(var(--ink) / 0.06)` is a faint wash or line that suits the mode |
| `--accent`, `--accent-two`, `--accent-text`, `--on-accent` | The accent as a fill, a second one, the accent as letters, letters on the accent |
| `--good`, `--warning`, `--bad`, `--bad-text`, `--on-good`, `--on-warning`, `--on-bad` | Meaning, and letters on each |
| `--good-background`, `--warning-background` | Whole boxes in that mood |
| `--button-background`, `--button-text`, `--button-line` | Main buttons |
| `--input-background` | Typing boxes |
| `--switch-on`, `--switch-off`, `--knob` | Switches and slider knobs |
| `--delete-background`, `--on-delete` | The swipe's Delete |
| `--shadow-ink`, `--shadow` | `rgb(var(--shadow-ink) / calc(0.3 * var(--shadow)))` is a shadow that follows the theme's strength |
| `--sheet-dim`, `--status-strip`, `--logo-background`, `--on-color`, `--shade`, `--lift` | The dimmed page, the strip behind the iPhone status bar in light, behind logos, letters on a `--c-` color, what to mix in for a darker or a brighter tint |
| `--app-font` | The font (phone fonts only) |
| `--c-4ade80` and the like | Category and icon colors, named after how they look in Midnight. Every theme has its own match that reads as letters too |

The `--hue-` names (Settings) and `--hsa-` names (HSA) are nicknames for these.

`<html>` also carries `data-mode` (dark, light), `data-style` (playful, classic), `data-icons` (emoji, line), `data-boxes` (tinted, flat, outlined), `data-button-shape`, `data-button-style`, `data-font`, `data-motion` and `data-wash`.

**Corners, spacing and text size** have no token. They are px values all over `style.css`, and `scaleShapes` multiplies the loaded style sheet, so a new rule follows the theme by itself. In the default look nothing is touched.

**Line icons** (`src/theme-icons.js`): with them on, an emoji that stands alone becomes a drawing, and one inside a sentence is left out. A new emoji needs a line in `EMOJI_ICONS` (a test checks).

## Picking and changing one

Settings > Look and feel > Theme, or hold the title at the top of any page. Pick Dark, Light or Match phone, then a theme. With Match phone, light can have a theme of its own.

**Make it yours** opens the editor: a live preview, then Colors, Shape, Letters and icons, Glow and motion, and Advanced (every color by its code). A change shows right away and stays; give it a name to keep it as a theme of yours, or reset it. When letters get hard to read it says so and offers to fix it. Your own themes can be renamed, copied and deleted.

## What is saved

`settings.theme = { mode, style, name, light_name, changes }`, every part optional. Older versions saved only `mode` and `style`; that still means Midnight, looking as it did. `settings.my_themes` holds themes saved under your own names. Both stay on the phone (never in household sync) and travel in backups. Anything damaged falls back to Midnight.

## Built-in themes

Midnight (called Daylight in light; the default), Graphite, Ledger, Ocean, Forest, Sunset, Rose, Sand, Slate Blue, Mono, High Contrast, Aurora, Candy Pop, Arcade. Each has a dark and a light half.

**To add one:** a new entry in `BUILT_IN_THEMES`. `dark` and `light` need `background`, `box`, `text`, `accent` and `accent_two`; everything else is worked out from them, or set by hand (`THEME_COLOR_NAMES` lists what can be). `look` picks from `LOOK_CHOICES`. Then run the tests and the audit.

## The audit

`node test-smoke/theme-audit.js` opens every page and every pop-up it can reach with made-up data and dresses each in every theme, dark and light, Playful and Classic. It fails on page errors, letters below WCAG AA contrast, an icon spot left empty, and any color that does not follow the theme. It also saves a picture of each (`THEME_SHOTS=folder`; `none` is much faster). `THEMES=ocean SCREENS=bills` narrows it down.
