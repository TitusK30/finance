// The theme system: what is saved becomes one finished theme, older saved themes look the same as before, every built-in theme
// reads well, and no color is written anywhere but in theme-tokens.js.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const themes = require("../src/theme-tokens.js");
const icons = require("../src/theme-icons.js");

const sourceFolder = path.join(__dirname, "..", "src");
const read = (name) => fs.readFileSync(path.join(sourceFolder, name), "utf8");
const everyLook = Object.keys(themes.BUILT_IN_THEMES).flatMap((name) => ["dark", "light"].flatMap((mode) => ["playful", "classic"].map((style) => ({ name, mode, style }))));

test("a phone with no theme, or a damaged one, shows Midnight, dark and playful", () => {
  for (const settings of [null, {}, { theme: null }, { theme: { mode: "purple", style: 5, name: "constructor", changes: { dark: { background: "red;}" }, look: { font: "evil" } } } }]) {
    const look = themes.shownLook(settings, true);
    assert.deepStrictEqual([look.mode, look.style, look.isMidnight], ["dark", "playful", true]);
    assert.deepStrictEqual(themes.tokensOf(look), themes.tokensOf(themes.themeLook({}, "midnight", "dark")));
  }
});

test("the theme saved by older versions keeps its look: mode and style only", () => {
  const colorsOf = (theme, phoneIsLight) => { const tokens = themes.tokensOf(themes.shownLook({ theme }, phoneIsLight)); return [tokens["--page-background"], tokens["--tile-background"], tokens["--main-text"], tokens["--accent-two"] !== undefined]; };
  assert.deepStrictEqual(colorsOf({ mode: "dark", style: "playful" }, true), ["#0d0e11", "#1a1c21", "#ececf0", true]);
  assert.deepStrictEqual(colorsOf({ mode: "light", style: "playful" }, false), ["#f2f3f7", "#ffffff", "#15171c", true]);
  assert.deepStrictEqual(colorsOf({ mode: "light", style: "classic" }, false), ["#f4f5f7", "#ffffff", "#15171c", true]);
  assert.deepStrictEqual(colorsOf({ mode: "auto", style: "playful" }, true), ["#f2f3f7", "#ffffff", "#15171c", true]);
  assert.deepStrictEqual(colorsOf({ mode: "auto", style: "playful" }, false), ["#0d0e11", "#1a1c21", "#ececf0", true]);
  const classic = themes.shownLook({ theme: { mode: "dark", style: "classic" } }, false).look;
  assert.deepStrictEqual([classic.font, classic.boxes, classic.icons], ["business", "flat", "line"]);
  const playful = themes.shownLook({ theme: { mode: "dark", style: "playful" } }, false).look;
  assert.deepStrictEqual([playful.font, playful.boxes, playful.icons, playful.corners, playful.density, playful.text_size, playful.glow], ["system", "tinted", "emoji", "soft", "comfortable", "normal", "none"]);
});

test("the default theme's category colors are exactly the colors they are named after", () => {
  const tokens = themes.tokensOf(themes.themeLook({}, "midnight", "dark"));
  for (const name of themes.PALETTE_COLORS) assert.strictEqual(tokens["--c-" + name], "#" + name);
});

test("style.css starts with the same tokens the default theme has", () => {
  const css = read("style.css"), block = css.slice(css.indexOf(":root {"), css.indexOf("\n}", css.indexOf(":root {")));
  const written = Object.fromEntries([...block.matchAll(/^ {2}(--[\w-]+): (.+?);/gm)].map((match) => [match[1], match[2]]));
  assert.deepStrictEqual(written, themes.tokensOf(themes.themeLook({}, "midnight", "dark")));
});

test("every theme sets the same tokens, and every token used in the app exists", () => {
  const names = Object.keys(themes.tokensOf(themes.themeLook({}, "midnight", "dark"))).sort();
  for (const { name, mode, style } of everyLook) assert.deepStrictEqual(Object.keys(themes.tokensOf(themes.themeLook({}, name, mode, { style }))).sort(), names);
  const everything = fs.readdirSync(sourceFolder).map(read).join("\n");
  const usedColors = new Set([...everything.matchAll(/var\((--c-[0-9a-f]{6})/g)].map((match) => match[1]));
  for (const color of usedColors) assert.ok(names.includes(color), `${color} is used but is not in PALETTE_COLORS`);
});

test("letters, quiet letters, the accent and buttons read in every built-in theme", () => {
  for (const { name, mode, style } of everyLook) {
    const look = themes.themeLook({}, name, mode, { style });
    assert.deepStrictEqual(themes.contrastProblems(look).map((problem) => problem.text), [], `${name} ${mode} ${style}`);
    const tokens = themes.tokensOf(look);
    for (const token of themes.PALETTE_COLORS.map((color) => "--c-" + color).concat("--good", "--warning", "--bad", "--accent-text", "--soft-text")) for (const surface of ["--tile-background", "--page-background", "--sheet-background"]) {
      assert.ok(themes.contrastBetween(tokens[token], tokens[surface]) >= (token === "--c-64748b" && name === "midnight" ? 3 : 4.5), `${name} ${mode} ${style}: ${token} on ${surface}`);
    }
  }
});

test("the color math", () => {
  assert.strictEqual(themes.contrastBetween("#000000", "#ffffff"), 21);
  assert.strictEqual(themes.contrastBetween("#777777", "#777777"), 1);
  assert.strictEqual(themes.blendColors("#000000", "#ffffff", 0.5), "#808080");
  assert.strictEqual(themes.readableOn("#ffe14a"), "#0d0e11");
  assert.ok(themes.contrastBetween(themes.readableColor("#333333", ["#111111", "#222222"]), "#222222") >= 4.5);
  assert.strictEqual(themes.readableColor("#ffffff", ["#000000"]), "#ffffff");
  assert.strictEqual(themes.scalePx("12px 0 999px calc(24px + 1px) -8px", 0.5), "6px 0 499.5px calc(12px + 1px) -4px");
});

test("Fix it for me repairs any mix of colors, however bad", () => {
  const shades = ["#000000", "#ffffff", "#808080", "#ff0000", "#1a1c21", "#ffe14a", "#0033aa"];
  for (const mode of ["dark", "light"]) for (const background of shades) for (const box of shades) for (const text of shades) {
    const changes = { [mode]: { background, box, text, accent: box, button: text, button_text: text, muted: box } };
    const fixes = themes.readableChanges(themes.themeLook({}, "midnight", mode, { changes }));
    const repaired = themes.themeLook({}, "midnight", mode, { changes: { [mode]: { ...changes[mode], ...fixes } } });
    assert.deepStrictEqual(themes.contrastProblems(repaired).map((problem) => problem.text), [], JSON.stringify([mode, background, box, text]));
  }
});

test("picking, changing, saving, and deleting a theme of your own", () => {
  const settings = { theme: { mode: "dark", style: "playful" } };
  themes.pickTheme(settings, "ledger");
  assert.deepStrictEqual(settings.theme, { mode: "dark", style: "classic", name: "ledger" });
  themes.changeTheme(settings, "dark", "accent", "#ff0000");
  themes.changeTheme(settings, "look", "corners", "round");
  assert.strictEqual(themes.tokensOf(themes.shownLook(settings, false))["--accent"], "#ff0000");
  const before = themes.tokensOf(themes.shownLook(settings, false));
  themes.saveAsMyTheme(settings, "mine-1", "Evening", "dark");
  assert.deepStrictEqual([settings.theme.name, settings.theme.changes, settings.my_themes.length, themes.themeNameOf(settings, "mine-1", "dark")], ["mine-1", undefined, 1, "Evening"]);
  assert.deepStrictEqual(themes.tokensOf(themes.shownLook(settings, false)), before, "a saved theme looks like it did in the editor");
  themes.changeTheme(settings, "dark", "accent", "#00ff00");
  themes.changeTheme(settings, "look", "corners", null);
  themes.saveIntoMyTheme(settings, "dark");
  assert.deepStrictEqual([settings.my_themes[0].changes.dark.accent, settings.my_themes[0].changes.look.corners], ["#00ff00", "round"]);
  themes.removeMyTheme(settings, "mine-1");
  assert.deepStrictEqual([settings.theme.name, settings.my_themes], ["ledger", undefined]);
  themes.pickTheme(settings, "midnight");
  assert.deepStrictEqual(settings.theme, { mode: "dark", style: "playful" }, "back to what a phone starts with");
});

test("light can have a theme of its own", () => {
  const settings = { theme: { mode: "auto", style: "playful", name: "rose" } };
  themes.pickTheme(settings, "sand", true);
  assert.deepStrictEqual([themes.nameOfHalf(settings, "dark"), themes.nameOfHalf(settings, "light")], ["rose", "sand"]);
  assert.strictEqual(themes.shownLook(settings, true).colors.background, themes.BUILT_IN_THEMES.sand.light.background);
  assert.strictEqual(themes.shownLook(settings, false).colors.background, themes.BUILT_IN_THEMES.rose.dark.background);
  themes.pickTheme(settings, "rose", true);
  assert.strictEqual(settings.theme.light_name, undefined, "the same theme for both needs no second name");
});

test("a saved theme can only hold real colors and known choices", () => {
  const settings = { theme: { name: "mine-x" }, my_themes: [{ id: "mine-x", name: "<img>", base: "nope", changes: { dark: { accent: "url(x)", box: "#123456", odd: "#123456" }, look: { corners: "blob", font: "mono" } } }, { id: "ocean", name: "Not mine" }, null] };
  assert.deepStrictEqual(themes.myThemesOf(settings), [{ id: "mine-x", name: "<img>", base: "midnight", style: "playful", changes: { dark: { box: "#123456" }, light: {}, look: { font: "mono" } } }]);
});

test("every emoji in the app has a line icon", () => {
  const files = fs.readdirSync(sourceFolder).filter((name) => name.endsWith(".js")).map(read).concat(fs.readFileSync(path.join(sourceFolder, "..", "index.html"), "utf8"));
  const text = files.join("\n").replace(/&#(\d+);/g, (match, code) => String.fromCodePoint(Number(code))).replace(/\\u\{([0-9a-f]+)\}/gi, (match, code) => String.fromCodePoint(parseInt(code, 16)));
  const missing = new Set([...text.matchAll(/\p{Emoji_Presentation}|\p{Extended_Pictographic}(?=\uFE0F)/gu)].map((match) => match[0]).filter((emoji) => !icons.EMOJI_ICONS[emoji] && !/\p{Emoji_Modifier}/u.test(emoji)));
  assert.deepStrictEqual([...missing], []);
  for (const name of Object.values(icons.EMOJI_ICONS)) assert.ok(icons.LINE_ICON_PATHS[name], name);
});

// Colors belong in theme-tokens.js. Anywhere else they would not follow the theme. The few that may stay, and why:
const FIXED_COLORS_ALLOWED = [
  /mask(-image)?: [^;]*/g, // a mask only uses how see-through a color is
  /&#\d+;/g, // letters and emojis written as numbers
];
test("no color is written outside theme-tokens.js", () => {
  const found = [];
  for (const name of fs.readdirSync(sourceFolder).filter((one) => /\.(js|css)$/.test(one) && one !== "theme-tokens.js")) {
    let text = read(name);
    if (name === "style.css") text = text.replace(/:root \{[\s\S]*?\n\}/, (block) => block.replace(/[^\n]/g, "")); // the default theme's tokens, checked above
    text.split("\n").forEach((line, position) => {
      let rest = line;
      for (const allowed of FIXED_COLORS_ALLOWED) rest = rest.replace(allowed, "");
      const inCode = name.endsWith(".js") ? /["'`(:, ]#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})(?=["'`;,) ])/i : /[:, (]#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b(?=[;,) }])/i;
      const match = rest.match(inCode) || rest.match(/\b(?:rgba?|hsla?)\(\s*\d[^)]*\)/i) || (name === "style.css" && rest.match(/(?<![\w-])(?:color|background|background-color|border[\w-]*|fill|stroke|box-shadow)\s*:[^;}]*(?<![\w-])(?:white|black|red|green|blue|gold|gray|grey|orange|yellow|purple|pink)(?![\w-])/i));
      if (match) found.push(`${name}:${position + 1} ${match[0].trim()}`);
    });
  }
  const page = fs.readFileSync(path.join(sourceFolder, "..", "index.html"), "utf8");
  for (const [color] of page.slice(page.indexOf("<body>")).matchAll(/(?<![&\w])#[0-9a-f]{6}\b/gi)) found.push("index.html: " + color);
  assert.deepStrictEqual(found, [], "use a token from docs/THEMES.md instead");
});
