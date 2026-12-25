// The theme system's one source of truth: every built-in theme, every token, and the math between them. Loaded in <head>,
// before anything is drawn, so the page never flashes the wrong colors. Pure except the last part (paintTheme), which writes the
// tokens on <html>. The sheets are in theme-editor.js, the icons in themes.js. The readable list of tokens is docs/THEMES.md.
//
// Saved in settings.theme = { mode, style, name, light_name, light_style, changes } (every part optional):
//   mode: "dark" (default), "light" or "auto" (follows the phone)     style: "playful" (default) or "classic"
//   name: a built-in theme or one of settings.my_themes               light_name, light_style: another one for light, when they differ
//   changes: { dark: {colors}, light: {colors}, look: {shape, font...} } on top of the theme, not saved under a name yet
// settings.my_themes = [{ id, name, base, style, changes }]

// Midnight's own color names: "--c-4ade80" is the color that is #4ade80 in Midnight and its match in every other theme.
const PALETTE_COLORS = ["4a9eff", "5aa2ff", "7aa7e8", "38bdf8", "22d3ee", "2dd4bf", "5eead4", "34d399", "4ade80", "4cd37f", "5fdcaa", "7fe3bb", "86efac",
  "facc15", "fbbf24", "f59e0b", "e6b85c", "f1d08f", "d4a574", "fb923c", "ff6b6b", "f87171", "ef4444", "fb7185", "e88b8b", "f0a3a3", "f472b6", "f9a8d4",
  "a78bfa", "c4b5fd", "d4c6fd", "818cf8", "8b9cf7", "b8c2fb", "c7cffc", "94a3b8", "9ca3af", "64748b"];

// The choices the editor offers. The first of each list is what a theme gets when it says nothing.
const LOOK_CHOICES = {
  corners: [["soft", "Soft", 1], ["round", "Round", 1.35], ["crisp", "Crisp", 0.5], ["square", "Square", 0]],
  density: [["comfortable", "Comfortable", 1], ["compact", "Compact", 0.84], ["roomy", "Roomy", 1.15]],
  text_size: [["normal", "Normal", 1], ["small", "Small", 0.94], ["large", "Large", 1.12]],
  font: [["system", "Standard", "-apple-system, sans-serif"], ["business", "Business", "\"Helvetica Neue\", Helvetica, Arial, sans-serif"],
    ["rounded", "Rounded", "ui-rounded, \"SF Pro Rounded\", \"Arial Rounded MT Bold\", -apple-system, sans-serif"], ["modern", "Modern", "\"Avenir Next\", Avenir, \"Century Gothic\", -apple-system, sans-serif"],
    ["serif", "Book", "ui-serif, \"New York\", Georgia, serif"], ["mono", "Typewriter", "ui-monospace, \"SF Mono\", Menlo, monospace"]],
  boxes: [["tinted", "Tinted"], ["flat", "Flat"], ["outlined", "Outlined"]],
  button_shape: [["soft", "Like the boxes"], ["pill", "Pill"], ["square", "Square"]],
  button_style: [["filled", "Filled"], ["tinted", "Tinted"], ["outlined", "Outlined"]],
  icons: [["emoji", "Emoji"], ["line", "Line icons"]],
  glow: [["none", "None", 0], ["soft", "Soft", 0.14], ["strong", "Strong", 0.24]],
  shadow: [["normal", "Normal", 1], ["none", "None", 0], ["strong", "Strong", 1.7]],
  motion: [["full", "Full"], ["calm", "Calm"]],
};
// What each style starts from. A theme, then your own changes, go on top.
const STYLE_LOOKS = { playful: {}, classic: { font: "business", boxes: "flat", icons: "line" } };

// The colors a theme can set for dark and for light. Only the first five are needed; the rest are worked out from them.
const THEME_COLOR_NAMES = { background: "Background", box: "Boxes", text: "Letters", accent: "Accent", accent_two: "Second accent", background_end: "Background fades to", button: "Buttons",
  button_text: "Button letters", muted: "Quiet letters", line: "Lines and tracks", raised: "Raised boxes", sheet: "Pop-ups", input: "Typing boxes", switch_on: "Switches", good: "Good", warning: "Warning", bad: "Bad" };

// name: a second word = the light half has its own name. palette: how strong the small category colors are (1 = as in Midnight).
const BUILT_IN_THEMES = {
  midnight: { name: "Midnight", light_name: "Daylight", style: "playful",
    dark: { background: "#0d0e11", box: "#1a1c21", text: "#ececf0", accent: "#5aa2ff", accent_two: "#a78bfa", muted: "#a0a4ae", line: "#2c2f37", raised: "#26282e", sheet: "#1c1c1e", good: "#4ade80", warning: "#fbbf24", bad: "#ff6b6b", classic: { accent: "#7ba0f0" } },
    light: { background: "#f2f3f7", box: "#ffffff", text: "#15171c", accent: "#1f53c5", accent_two: "#6d33d1", muted: "#555b67", line: "#e2e5eb", raised: "#f3f4f7", sheet: "#ffffff", classic: { accent: "#1f4fb8", background: "#f4f5f7" } } },
  graphite: { name: "Graphite", style: "classic", palette: 0.55, look: { corners: "soft" },
    dark: { background: "#121314", box: "#1d1f21", text: "#eceded", accent: "#9fb4c7", accent_two: "#c2b8a3" },
    light: { background: "#eceeef", box: "#ffffff", text: "#1b1d1f", accent: "#3d5366", accent_two: "#675942" } },
  ledger: { name: "Ledger", style: "classic", palette: 0.7, look: { boxes: "outlined", shadow: "none", corners: "crisp" },
    dark: { background: "#10140f", box: "#191e18", text: "#ece8dc", accent: "#8fc79a", accent_two: "#d9b872", line: "#323a30" },
    light: { background: "#f6f1e4", box: "#fffdf6", text: "#22261f", accent: "#22633a", accent_two: "#794f10", line: "#ddd4bd" } },
  ocean: { name: "Ocean", style: "playful", look: { glow: "soft" },
    dark: { background: "#06141f", background_end: "#0a2233", box: "#10273a", text: "#e6f3fa", accent: "#53cbf1", accent_two: "#5eead4" },
    light: { background: "#e6f3f8", background_end: "#d3ebf3", box: "#ffffff", text: "#0c2636", accent: "#0a6288", accent_two: "#0d6861" } },
  forest: { name: "Forest", style: "playful", look: { glow: "soft" },
    dark: { background: "#0b150f", background_end: "#10211a", box: "#17281e", text: "#e9f3ea", accent: "#7bd88f", accent_two: "#e6c36a" },
    light: { background: "#edf4ea", background_end: "#e0ecdb", box: "#ffffff", text: "#17271c", accent: "#256538", accent_two: "#7f5311" } },
  sunset: { name: "Sunset", style: "playful", look: { glow: "soft", corners: "round" },
    dark: { background: "#1a0f1c", background_end: "#331722", box: "#2c1a2b", text: "#fbeee9", accent: "#ff9b71", accent_two: "#f894be" },
    light: { background: "#fff1e8", background_end: "#ffe0dc", box: "#ffffff", text: "#331a1c", accent: "#9d3514", accent_two: "#a2255f" } },
  rose: { name: "Rose", style: "playful", look: { corners: "round" },
    dark: { background: "#190f14", box: "#281a21", text: "#f9ebf0", accent: "#f590b3", accent_two: "#d9a5f5" },
    light: { background: "#fcf0f3", box: "#ffffff", text: "#33191f", accent: "#a52453", accent_two: "#8435a8" } },
  sand: { name: "Sand", style: "playful", palette: 0.8,
    dark: { background: "#17130d", box: "#241f17", text: "#f3ebdd", accent: "#e3b67a", accent_two: "#9cc3a5" },
    light: { background: "#f5eee2", box: "#fffcf6", text: "#2e2619", accent: "#804f14", accent_two: "#366245" } },
  slateblue: { name: "Slate Blue", style: "classic", palette: 0.8, look: { corners: "soft" },
    dark: { background: "#11151f", box: "#1b2230", text: "#e8ecf5", accent: "#9cb4f6", accent_two: "#7fd0d6" },
    light: { background: "#ebeef5", box: "#ffffff", text: "#182033", accent: "#34519f", accent_two: "#1a626a" } },
  mono: { name: "Mono", style: "classic", palette: 0, look: { boxes: "outlined", shadow: "none", corners: "square" },
    dark: { background: "#000000", box: "#0f0f0f", text: "#f5f5f5", accent: "#ffffff", accent_two: "#bdbdbd", line: "#333333", good: "#a8d8b0", warning: "#e0cf9a", bad: "#f0a5a5" },
    light: { background: "#ffffff", box: "#fafafa", text: "#0a0a0a", accent: "#000000", accent_two: "#4a4a4a", line: "#d6d6d6", good: "#2c5e39", warning: "#6b5210", bad: "#8f2a2a" } },
  contrast: { name: "High Contrast", style: "playful", strongest: true, look: { boxes: "outlined", shadow: "none", text_size: "large" },
    dark: { background: "#000000", box: "#000000", text: "#ffffff", accent: "#ffe14a", accent_two: "#6fe7ff", muted: "#d9d9d9", line: "#8f8f8f", good: "#5cff9d", warning: "#ffd23f", bad: "#ff9c9c" },
    light: { background: "#ffffff", box: "#ffffff", text: "#000000", accent: "#0033a8", accent_two: "#6a0080", muted: "#333333", line: "#6b6b6b", good: "#00501f", warning: "#6b3d00", bad: "#9b0000" } },
  aurora: { name: "Aurora", style: "playful", look: { glow: "strong", corners: "round", button_shape: "pill" },
    dark: { background: "#0a0f1e", background_end: "#0d2a2b", box: "#161f35", text: "#ebf2ff", accent: "#64e3c0", accent_two: "#b3a7ff" },
    light: { background: "#eaf5f5", background_end: "#e8e4fb", box: "#ffffff", text: "#161c33", accent: "#0c6754", accent_two: "#5b45c4" } },
  candy: { name: "Candy Pop", style: "playful", palette: 1.15, look: { corners: "round", button_shape: "pill", font: "rounded", glow: "soft", shadow: "strong" },
    dark: { background: "#1c1030", background_end: "#331447", box: "#2c1b47", text: "#fdf0ff", accent: "#ff98d9", accent_two: "#8be3ff" },
    light: { background: "#ffeefa", background_end: "#e6f0ff", box: "#ffffff", text: "#371446", accent: "#a21a76", accent_two: "#4b46cf" } },
  arcade: { name: "Arcade", style: "playful", palette: 1.2, look: { corners: "crisp", glow: "strong", font: "mono", boxes: "outlined" },
    dark: { background: "#07060f", box: "#12101f", text: "#eef0ff", accent: "#3dffb5", accent_two: "#ff5fd2", line: "#37325c" },
    light: { background: "#eeedfb", box: "#ffffff", text: "#17123a", accent: "#5a2fd6", accent_two: "#a21370", line: "#cbc6ee" } },
};

// ---- Color math ----
const isHexColor = (value) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
const rgbOf = (hex) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
const hexOf = (rgb) => "#" + rgb.map((part) => Math.round(Math.min(255, Math.max(0, part))).toString(16).padStart(2, "0")).join("");
// share 0 = all of the first color, 1 = all of the second.
const blendColors = (first, second, share) => { const secondRgb = rgbOf(second); return hexOf(rgbOf(first).map((part, position) => part + (secondRgb[position] - part) * share)); };
function luminanceOf(hex) {
  const [red, green, blue] = rgbOf(hex).map((part) => (part /= 255) <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
// WCAG contrast, 1 (the same) to 21 (black on white). 4.5 is the AA rule for normal text.
function contrastBetween(first, second) {
  const [darker, lighter] = [luminanceOf(first), luminanceOf(second)].sort((a, b) => a - b);
  return (lighter + 0.05) / (darker + 0.05);
}
const readableOn = (background, dark = "#0d0e11", light = "#ffffff") => contrastBetween(background, dark) >= contrastBetween(background, light) ? dark : light;
function hslOf(hex) {
  const [red, green, blue] = rgbOf(hex).map((part) => part / 255), most = Math.max(red, green, blue), least = Math.min(red, green, blue), spread = most - least, lightness = (most + least) / 2;
  const hue = !spread ? 0 : most === red ? ((green - blue) / spread + 6) % 6 : most === green ? (blue - red) / spread + 2 : (red - green) / spread + 4;
  return [hue * 60, spread ? spread / (1 - Math.abs(2 * lightness - 1)) : 0, lightness];
}
function hexOfHsl(hue, saturation, lightness) {
  const reach = saturation * Math.min(lightness, 1 - lightness), partAt = (offset) => { const place = (offset + hue / 30) % 12; return 255 * (lightness - reach * Math.max(-1, Math.min(place - 3, 9 - place, 1))); };
  return hexOf([partAt(0), partAt(8), partAt(4)]);
}
// Makes a color darker or lighter, a little at a time and without fading its hue, until it reads on every one of these backgrounds.
function readableColor(color, backgrounds, wanted = 4.5) {
  const worst = (candidate) => Math.min(...backgrounds.map((background) => contrastBetween(candidate, background)));
  const end = worst("#ffffff") >= worst("#000000") ? 1 : 0, [hue, saturation, lightness] = hslOf(color);
  for (let share = 0; share < 1; share += 0.03) { const candidate = share ? hexOfHsl(hue, saturation, lightness + (end - lightness) * share) : color; if (worst(candidate) >= wanted) return candidate; }
  return end ? "#ffffff" : "#000000";
}
function withSaturation(hex, strength) {
  const rgb = rgbOf(hex), gray = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
  return hexOf(rgb.map((part) => gray + (part - gray) * strength));
}

// ---- From what is saved to one finished theme ----
const choiceOf = (field, value) => LOOK_CHOICES[field].find(([key]) => key === value) || LOOK_CHOICES[field][0];
const onlyColors = (colors) => Object.fromEntries(Object.entries(colors || {}).filter(([name, value]) => THEME_COLOR_NAMES[name] && isHexColor(value)));
const onlyLooks = (look) => Object.fromEntries(Object.entries(look || {}).filter(([field, value]) => LOOK_CHOICES[field] && LOOK_CHOICES[field].some(([key]) => key === value)));

// Anything unknown or damaged falls back to Midnight, dark, playful: what a phone without a saved theme shows.
function savedThemeOf(settings) {
  const saved = (settings && settings.theme) || {}, myThemes = myThemesOf(settings);
  const isKnown = (name) => typeof name === "string" && (Object.hasOwn(BUILT_IN_THEMES, name) || myThemes.some((theme) => theme.id === name));
  return { mode: ["light", "auto"].includes(saved.mode) ? saved.mode : "dark", style: saved.style === "classic" ? "classic" : "playful",
    name: isKnown(saved.name) ? saved.name : "midnight", light_name: isKnown(saved.light_name) ? saved.light_name : null, light_style: saved.light_style === "classic" ? "classic" : saved.light_style === "playful" ? "playful" : null, changes: cleanChanges(saved.changes) };
}
const cleanChanges = (changes) => ({ dark: onlyColors(changes && changes.dark), light: onlyColors(changes && changes.light), look: onlyLooks(changes && changes.look) });
const hasChanges = (changes) => ["dark", "light", "look"].some((part) => Object.keys((changes && changes[part]) || {}).length > 0);
function myThemesOf(settings) {
  const list = settings && Array.isArray(settings.my_themes) ? settings.my_themes : [];
  return list.filter((theme) => theme && typeof theme.id === "string" && theme.id.startsWith("mine-")).map((theme) => ({ id: theme.id, name: String(theme.name || "My theme").slice(0, 30),
    base: Object.hasOwn(BUILT_IN_THEMES, theme.base) ? theme.base : "midnight", style: theme.style === "classic" ? "classic" : "playful", changes: cleanChanges(theme.changes) }));
}

// One theme in one mode: { colors, look, style, ... }, before it becomes CSS tokens. `name` may be yours or built in.
function themeLook(settings, name, shownMode, extra = {}) {
  const mine = myThemesOf(settings).find((theme) => theme.id === name);
  const builtIn = BUILT_IN_THEMES[mine ? mine.base : name] || BUILT_IN_THEMES.midnight;
  const style = extra.style || (mine || builtIn).style;
  const layers = [mine && mine.changes, extra.changes].filter(Boolean);
  // A theme's own shapes belong to the style it was made for; in the other style only that style's shapes count (High Contrast keeps its lines).
  const look = { ...STYLE_LOOKS[style], ...(style === builtIn.style ? builtIn.look : { glow: (builtIn.look || {}).glow, text_size: (builtIn.look || {}).text_size, ...(builtIn.strongest ? { boxes: "outlined" } : null) }), ...Object.assign({}, ...layers.map((layer) => layer.look)) };
  const { classic, ...builtInColors } = builtIn[shownMode]; // Midnight has a calmer accent in Classic
  // With your own background, boxes or letters, the in-between shades are worked out again to match.
  if (layers.some((layer) => layer[shownMode].background || layer[shownMode].box || layer[shownMode].text)) for (const shade of ["muted", "line", "raised", "sheet"]) delete builtInColors[shade];
  const colors = { ...builtInColors, ...(style === "classic" ? classic : null), ...Object.assign({}, ...layers.map((layer) => layer[shownMode])) };
  return { mode: shownMode, style, colors, palette: builtIn.palette ?? 1, strongest: Boolean(builtIn.strongest),
    isMidnight: builtIn === BUILT_IN_THEMES.midnight && !layers.some((layer) => Object.keys(layer[shownMode]).length),
    look: Object.fromEntries(Object.keys(LOOK_CHOICES).map((field) => [field, choiceOf(field, look[field])[0]])) };
}
// What this phone should show now. When light has its own theme, that theme's style comes with it.
function shownLook(settings, phoneIsLight) {
  const saved = savedThemeOf(settings);
  const shownMode = saved.mode === "auto" ? (phoneIsLight ? "light" : "dark") : saved.mode;
  return lookOfHalf(settings, shownMode);
}
// The dark or the light half of the theme on this phone, with your changes. Light may have a theme of its own.
function lookOfHalf(settings, mode) {
  const saved = savedThemeOf(settings), hasOwnTheme = mode === "light" && saved.light_name;
  return themeLook(settings, hasOwnTheme ? saved.light_name : saved.name, mode, { style: hasOwnTheme ? saved.light_style : saved.style, changes: saved.changes });
}

// Every color a screen may use, worked out from a theme's few colors.
function finishedColors(themeLookNow) {
  const { mode, colors, look, strongest } = themeLookNow, isDark = mode === "dark", ratio = strongest ? 7 : 4.5;
  const { background, box, text } = colors;
  const raised = colors.raised || blendColors(box, text, isDark ? 0.07 : 0.045), sheet = colors.sheet || blendColors(box, background, isDark ? 0.25 : 0);
  const accent = colors.accent, accentTwo = colors.accent_two || accent;
  const glow = glowShares(themeLookNow), glowing = [[background, accent], [colors.background_end || background, accentTwo]].map(([color, light], position) => blendColors(color, light, glow[position]));
  const surfaces = [background, colors.background_end || background, box, sheet, raised, ...glowing];
  const statusOf = (name, midnightDark, midnightLight) => colors[name] || readableColor(withSaturation(isDark ? midnightDark : midnightLight, Math.max(0.6, themeLookNow.palette)), tintedSurfaces(isDark ? midnightDark : midnightLight, surfaces), ratio + (isDark ? 0.4 : 1.2));
  const good = statusOf("good", "#4ade80", "#15803d"), warning = statusOf("warning", "#fbbf24", "#a35a05"), bad = statusOf("bad", "#ff6b6b", "#c81e1e");
  const button = colors.button || accent;
  const buttonTint = blendColors(box, button, 0.18);
  const buttonLook = { filled: [button, colors.button_text || readableOn(button), button], tinted: [buttonTint, colors.button_text || readableColor(button, [buttonTint]), buttonTint],
    outlined: [box, colors.button_text || readableColor(button, surfaces), button] }[look.button_style];
  return { background, background_end: colors.background_end || background, box, text, raised, sheet, accent, accent_two: accentTwo, good, warning, bad,
    muted: colors.muted || readableColor(blendColors(text, box, 0.4), surfaces.map((surface) => blendColors(surface, text, 0.1)).concat(blendColors(box, text, 0.13), blendColors(box, accent, 0.18)), Math.max(ratio, 4.7)),
    // The accent as letters: the accent itself, or its nearest shade that reads on a wash of itself.
    accent_text: themeLookNow.isMidnight && isDark ? accent : readableColor(accent, tintedSurfaces(accent, surfaces), ratio), line: colors.line || blendColors(box, text, isDark ? 0.13 : 0.12),
    on_accent: readableOn(accent), button: buttonLook[0], button_text: buttonLook[1], button_line: buttonLook[2],
    input: colors.input || background, chip: themeLookNow.isMidnight ? colors.line : blendColors(box, text, isDark ? 0.12 : 0.08), switch_on: colors.switch_on || good, surfaces };
}
// How much of the accent and the second accent shine through the background.
const glowShares = ({ mode, look }) => { const glow = choiceOf("glow", look.glow)[2]; return mode === "dark" ? [glow, glow * 0.8] : [glow * 0.6, glow * 0.5]; };
// Colored text often sits on a wash of its own color, so it has to read there too.
const tintedSurfaces = (color, surfaces) => surfaces.concat(blendColors(surfaces[2], color, 0.28), blendColors(surfaces[3], color, 0.28));

function paletteFor(themeLookNow, surfaces) {
  const isDark = themeLookNow.mode === "dark", ratio = themeLookNow.strongest ? 7 : 4.5;
  return Object.fromEntries(PALETTE_COLORS.map((name) => {
    const original = "#" + name;
    if (themeLookNow.isMidnight && isDark) return [name, original];
    const color = withSaturation(original, themeLookNow.palette);
    return [name, readableColor(color, tintedSurfaces(color, surfaces), ratio + (isDark ? 0.4 : 1.2))];
  }));
}

// The finished CSS variables. This is the whole contract with style.css: nothing there names a color of its own.
function tokensOf(themeLookNow) {
  const { mode, look, strongest } = themeLookNow, isDark = mode === "dark";
  const colors = finishedColors(themeLookNow), palette = paletteFor(themeLookNow, colors.surfaces);
  const numberOf = (field) => choiceOf(field, look[field])[2];
  const [firstGlow, secondGlow] = glowShares(themeLookNow), washes = [];
  if (firstGlow) washes.push(`radial-gradient(120% 60vh at 12% -8vh, ${colors.accent}${alphaHex(firstGlow)}, transparent 70%)`, `radial-gradient(110% 55vh at 105% 8vh, ${colors.accent_two}${alphaHex(secondGlow)}, transparent 70%)`);
  if (colors.background_end !== colors.background) washes.push(`linear-gradient(180deg, ${colors.background}, ${colors.background_end})`);
  const tokens = {
    "--page-background": colors.background, "--page-wash": washes.join(", ") || "none", "--tile-background": colors.box, "--raised-background": colors.raised, "--sheet-background": colors.sheet,
    "--main-text": colors.text, "--muted-text": colors.muted, "--soft-text": blendColors(colors.muted, colors.text, 0.4), "--bar-track": colors.line, "--ink": isDark ? "255 255 255" : rgbOf(colors.text).join(" "),
    "--accent": colors.accent, "--accent-two": colors.accent_two, "--accent-text": colors.accent_text, "--on-accent": colors.on_accent, "--good": colors.good, "--warning": colors.warning, "--bad": colors.bad, "--bad-text": blendColors(colors.bad, colors.text, 0.3),
    "--good-background": blendColors(colors.box, colors.good, 0.1), "--warning-background": blendColors(colors.box, colors.bad, 0.1),
    "--on-color": isDark ? "#111111" : "#ffffff", "--on-good": readableOn(colors.good), "--on-warning": readableOn(colors.warning), "--on-bad": readableOn(colors.bad),
    "--button-background": colors.button, "--button-text": colors.button_text, "--button-line": colors.button_line,
    "--input-background": colors.input, "--input-line": strongest ? colors.text : colors.line, "--box-line": strongest ? colors.text : colors.line,
    "--chip-background": colors.chip, "--switch-off": blendColors(colors.box, colors.text, isDark ? 0.16 : 0.2), "--switch-on": colors.switch_on, "--knob": "#ffffff",
    "--delete-background": "#cf3a32", "--on-delete": "#ffffff", "--logo-background": "#ffffff", "--status-strip": isDark ? colors.background : blendColors(colors.text, "#000000", 0.3), "--segment-track": isDark ? "0 0 0 / 0.25" : `${rgbOf(colors.text).join(" ")} / 0.07`, "--shade": isDark ? "#000000" : colors.box, "--lift": isDark ? "#ffffff" : colors.text,
    "--shadow-ink": isDark ? "0 0 0" : rgbOf(colors.text).join(" "), "--shadow": String(numberOf("shadow") * (isDark ? 1 : 0.45)), "--sheet-dim": isDark ? "rgb(4 6 12 / 0.58)" : `rgb(${rgbOf(colors.text).join(" ")} / 0.36)`,
    "--app-font": choiceOf("font", look.font)[2],
    ...Object.fromEntries(Object.entries(palette).map(([name, color]) => ["--c-" + name, color])),
  };
  // The default look stays exactly what it always was.
  if (themeLookNow.isMidnight && isDark) Object.assign(tokens, { "--good-background": "#112218", "--warning-background": "#2a1517", "--switch-off": "#3a3d45" });
  return tokens;
}
const alphaHex = (share) => Math.round(Math.min(1, share) * 255).toString(16).padStart(2, "0");

// Pairs that must read, in plain words. The editor warns with these and "Fix it for me" repairs them.
function contrastProblems(themeLookNow) {
  const colors = finishedColors(themeLookNow);
  const pairs = [["text", "Letters", colors.text, colors.box, "boxes"], ["text", "Letters", colors.text, colors.background, "the background"], ["text", "Letters", colors.text, colors.background_end, "the background"], ["text", "Letters", colors.text, colors.sheet, "pop-ups"],
    ["muted", "Quiet letters", colors.muted, colors.box, "boxes"], ["muted", "Quiet letters", colors.muted, colors.background, "the background"], ["muted", "Quiet letters", colors.muted, colors.background_end, "the background"],
    ["accent", "The accent", colors.accent, blendColors(colors.box, colors.accent, 0.2), "boxes"], ["accent", "The accent", colors.accent, colors.background, "the background"], ["accent", "The accent", colors.accent, colors.background_end, "the background"],
    ["button_text", "Button letters", colors.button_text, colors.button, "buttons"]];
  return pairs.filter(([, , front, back]) => contrastBetween(front, back) < 4.5).map(([field, what, front, back, where]) => ({ field, where, front, back, text: `${what} are hard to read on ${where}`.replace("accent are", "accent is") }));
}
// The smallest change that makes every pair read: first the letters, and the boxes only when no letter color could do it.
function readableChanges(themeLookNow) {
  const fixes = {}, colorsNow = () => finishedColors({ ...themeLookNow, colors: { ...themeLookNow.colors, ...fixes } });
  const { background, background_end: backgroundEnd } = colorsNow();
  const isDark = themeLookNow.mode === "dark", farEnd = isDark ? "#ffffff" : "#000000";
  for (const field of ["background", "background_end", "box", "sheet"]) {
    if (!themeLookNow.colors[field] && field !== "background" && field !== "box") continue;
    const surface = { background, background_end: backgroundEnd, box: themeLookNow.colors.box, sheet: themeLookNow.colors.sheet }[field];
    // A dark theme needs dark surfaces (and light needs light), or nothing could read on all of them.
    if (contrastBetween(surface, farEnd) < 10) fixes[field] = readableColor(surface, [farEnd], 10);
  }
  const { surfaces } = colorsNow();
  fixes.text = readableColor(themeLookNow.colors.text, surfaces, 7);
  if (themeLookNow.colors.muted) fixes.muted = readableColor(themeLookNow.colors.muted, surfaces);
  // The accent also sits on a wash of itself, which moves along with it, so step until both read.
  fixes.accent = themeLookNow.colors.accent;
  for (let step = 0; step < 12 && Math.min(...surfaces.concat(blendColors(surfaces[2], fixes.accent, 0.2)).map((surface) => contrastBetween(fixes.accent, surface))) < 4.5; step += 1) fixes.accent = blendColors(readableColor(fixes.accent, surfaces), farEnd, step / 12);
  const finished = colorsNow();
  if (contrastBetween(finished.button_text, finished.button) < 4.5) fixes.button_text = readableOn(finished.button);
  return Object.fromEntries(Object.entries(fixes).filter(([field, color]) => color !== themeLookNow.colors[field]));
}

// ---- Changing what is saved (each changes the settings it is given; the caller saves them) ----
const themeNameOf = (settings, name, mode) => { const mine = myThemesOf(settings).find((theme) => theme.id === name); return mine ? mine.name : (mode === "light" && BUILT_IN_THEMES[name].light_name) || BUILT_IN_THEMES[name].name; };
const nameOfHalf = (settings, mode) => { const saved = savedThemeOf(settings); return (mode === "light" && saved.light_name) || saved.name; };
const mergedChanges = (first, second) => ({ dark: { ...first.dark, ...second.dark }, light: { ...first.light, ...second.light }, look: { ...first.look, ...second.look } });
function writeTheme(settings, theme) {
  settings.theme = Object.fromEntries(Object.entries({ ...savedThemeOf(settings), ...theme }).filter(([part, value]) => value !== null && !(part === "changes" && !hasChanges(value)) && !(part === "name" && value === "midnight")));
}
// A picked theme starts clean and brings its own style. forLight: only the light half changes.
function pickTheme(settings, name, forLight = false) {
  const mine = myThemesOf(settings).find((theme) => theme.id === name), { style } = mine || BUILT_IN_THEMES[name];
  if (forLight) writeTheme(settings, { light_name: name === savedThemeOf(settings).name ? null : name, light_style: null, changes: null });
  else writeTheme(settings, { name, style, changes: null });
}
// part: "dark", "light" or "look". value null = back to the theme's own.
function changeTheme(settings, part, field, value) {
  const { changes } = savedThemeOf(settings);
  if (value === null) delete changes[part][field]; else changes[part][field] = value;
  writeTheme(settings, { changes });
}
// Your changes become a theme of yours and that theme is put on. mode: the half you are looking at, when light has its own theme.
function saveAsMyTheme(settings, id, name, mode) {
  const from = nameOfHalf(settings, mode), { base = from, changes = cleanChanges(null) } = myThemesOf(settings).find((theme) => theme.id === from) || {};
  const saved = savedThemeOf(settings), forLight = mode === "light" && saved.light_name;
  settings.my_themes = [...myThemesOf(settings), { id, name, base, style: lookOfHalf(settings, mode).style, changes: mergedChanges(changes, saved.changes) }];
  writeTheme(settings, { [forLight ? "light_name" : "name"]: id, changes: null });
}
function saveIntoMyTheme(settings, mode) {
  const id = nameOfHalf(settings, mode), { changes } = savedThemeOf(settings), { style } = lookOfHalf(settings, mode);
  settings.my_themes = myThemesOf(settings).map((theme) => (theme.id === id ? { ...theme, style, changes: mergedChanges(theme.changes, changes) } : theme));
  writeTheme(settings, { changes: null });
}
// A phone wearing a deleted theme falls back to the built-in theme it came from.
function removeMyTheme(settings, id) {
  const gone = myThemesOf(settings).find((theme) => theme.id === id), saved = savedThemeOf(settings);
  if (!gone) return;
  if (saved.name === id) writeTheme(settings, { name: gone.base });
  if (saved.light_name === id) writeTheme(settings, { light_name: gone.base === savedThemeOf(settings).name ? null : gone.base });
  settings.my_themes = myThemesOf(settings).filter((theme) => theme.id !== id);
  if (!settings.my_themes.length) delete settings.my_themes;
}

// Ideas the editor shows as color dots. Any other color can be picked too.
const DARK_LETTERS = ["#ffffff", "#ececf0", "#e6f3fa", "#e9f3ea", "#f3ebdd", "#fbeee9", "#f9ebf0", "#cfd3dc"], LIGHT_LETTERS = ["#000000", "#15171c", "#0c2636", "#17271c", "#2e2619", "#33191f", "#371446", "#3a3f4a"];
const DARK_ACCENTS = ["#6eadff", "#4cc9f0", "#64e3c0", "#4ade80", "#c5e06a", "#fbbf24", "#ff9b71", "#ff8a8a", "#ff8ad4", "#b9a5ff", "#ffffff"], LIGHT_ACCENTS = ["#1f53c5", "#0a5e83", "#0c645d", "#22633a", "#55651a", "#7b4c13", "#9d3514", "#a51d2d", "#a21a76", "#5b36c4", "#000000"];
const COLOR_IDEAS = {
  dark: { background: ["#000000", "#0d0e11", "#121314", "#0b1220", "#06141f", "#0b150f", "#17130d", "#1f0f14", "#1c1030", "#2a2d35"], background_end: ["#0d1b3d", "#0a2a3d", "#0d2a2b", "#10301f", "#3a2a10", "#3d1626", "#331447", "#26282e"],
    box: ["#101114", "#1a1c21", "#1d1f21", "#1b2230", "#10273a", "#17281e", "#241f17", "#281a21", "#2c1b47", "#33363f"], text: DARK_LETTERS, accent: DARK_ACCENTS, button: DARK_ACCENTS },
  light: { background: ["#ffffff", "#f2f3f7", "#eceeef", "#ebeef5", "#e6f3f8", "#edf4ea", "#f6f1e4", "#fff1e8", "#fcf0f3", "#f1ecfb"], background_end: ["#dfe8fb", "#d3ebf3", "#d8f0e6", "#e0ecdb", "#f5e6c4", "#ffe0dc", "#e8e4fb", "#e2e5eb"],
    box: ["#ffffff", "#fafafa", "#fffdf6", "#f7f9ff", "#f4fbff", "#f6fbf4", "#fff8f1", "#fff6f9", "#faf6ff", "#e9ebf0"], text: LIGHT_LETTERS, accent: LIGHT_ACCENTS, button: LIGHT_ACCENTS },
};

// ---- Painting: the only part that touches the page ----
function paintTheme(settings, root = document.documentElement) {
  const themeLookNow = shownLook(settings, window.matchMedia("(prefers-color-scheme: light)").matches), { look } = themeLookNow;
  for (const [token, value] of Object.entries(tokensOf(themeLookNow))) root.style.setProperty(token, value);
  Object.assign(root.dataset, { mode: themeLookNow.mode, style: themeLookNow.style, icons: look.icons, boxes: look.boxes, buttonShape: look.button_shape, buttonStyle: look.button_style, font: look.font, motion: look.motion, wash: root.style.getPropertyValue("--page-wash") === "none" ? "off" : "on" });
  scaleShapes({ corners: choiceOf("corners", look.corners)[2], density: choiceOf("density", look.density)[2], text: choiceOf("text_size", look.text_size)[2] });
  return themeLookNow;
}

// Corners, spacing and text size are written in px all over style.css. Rather than a variable in thousands of places, the loaded
// style sheet itself is multiplied, so a new rule follows the theme without knowing about it. At 1, 1, 1 nothing is touched.
const SCALED_PROPERTIES = { "border-radius": "corners", "border-top-left-radius": "corners", "border-top-right-radius": "corners", "border-bottom-left-radius": "corners", "border-bottom-right-radius": "corners",
  "padding": "density", "padding-top": "density", "padding-bottom": "density", "padding-left": "density", "padding-right": "density", "gap": "density", "row-gap": "density", "column-gap": "density", "margin-top": "density", "margin-bottom": "density", "font-size": "text" };
let scaledRules = null; // [style, property, the text it was written with, which factor, priority]
let shownScales = "1|1|1";
const scalePx = (text, factor) => text.replace(/(-?\d*\.?\d+)px/g, (match, number) => Math.abs(number) <= 1 ? match : `${Math.round(number * factor * 100) / 100}px`);
function collectScaledRules(rules, found) {
  for (const rule of rules) {
    if (rule.style && rule.selectorText) for (const [property, factorName] of Object.entries(SCALED_PROPERTIES)) {
      const text = rule.style.getPropertyValue(property);
      if (text.includes("px")) found.push([rule.style, property, text, factorName, rule.style.getPropertyPriority(property)]);
    }
    if (rule.cssRules && rule.cssRules.length) collectScaledRules(rule.cssRules, found);
  }
  return found;
}
function scaleShapes(factors) {
  const scales = `${factors.corners}|${factors.density}|${factors.text}`;
  if (scales === shownScales) return;
  if (!scaledRules) scaledRules = collectScaledRules([...document.styleSheets].filter((sheet) => (sheet.href || "").startsWith(location.origin)).flatMap((sheet) => [...sheet.cssRules]), []);
  for (const [style, property, text, factorName, priority] of scaledRules) style.setProperty(property, factors[factorName] === 1 ? text : scalePx(text, factors[factorName]), priority);
  shownScales = scales;
}

if (typeof module !== "undefined") module.exports = { PALETTE_COLORS, LOOK_CHOICES, STYLE_LOOKS, THEME_COLOR_NAMES, BUILT_IN_THEMES, isHexColor, blendColors, contrastBetween, readableOn, readableColor, savedThemeOf, myThemesOf, cleanChanges, hasChanges, themeLook, shownLook, finishedColors, tokensOf, contrastProblems, readableChanges, scalePx, lookOfHalf, themeNameOf, nameOfHalf, pickTheme, changeTheme, saveAsMyTheme, saveIntoMyTheme, removeMyTheme, COLOR_IDEAS };
