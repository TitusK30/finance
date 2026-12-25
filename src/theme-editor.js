// The Theme sheet (pick a theme) and the editor behind Make it yours. Every tap applies right away. The themes, the math and what is
// saved are in theme-tokens.js; opened with openThemeSheet() from Settings, or by holding the title at the top of any page.

const THEME_MODES = [["dark", "Dark"], ["light", "Light"], ["auto", "Match phone"]];
const THEME_STYLES = [["playful", "Playful"], ["classic", "Classic"]];

const themeAttributes = (look) => Object.entries(tokensOf(look)).map(([token, value]) => `${token}:${value}`).join(";").replace(/"/g, "'");
const roundnessOf = (look) => LOOK_CHOICES.corners.find(([key]) => key === look.look.corners)[2] * (look.style === "classic" ? 0.5 : 1);
const shownModeNow = () => document.documentElement.dataset.mode;

// One row of choices where exactly one is on.
function themeChoicesHtml(name, options, current) {
  return `<div class="theme-choices" role="radiogroup">${options.map(([value, title]) => `<button role="radio" aria-checked="${value === current}" class="${value === current ? "is-on" : ""}" data-${name}="${value}">${title}</button>`).join("")}</div>`;
}

function saveTheme(settings, toastText = "") {
  const iconsBefore = document.documentElement.dataset.icons;
  saveSettings(settings);
  fadeToTheme(settings);
  if (document.documentElement.dataset.icons !== iconsBefore) showEverything(); // the menu has its own icons
  else showSettingsSummary();
  if (toastText) showToast(toastText);
}

// A sheet that draws itself again after every tap, and keeps its place and the focused button.
function openThemeSheetWith(className, htmlOf, onClick) {
  const cover = document.createElement("div");
  cover.className = `date-cover category-picker filter-sheet ${className}`;
  const draw = () => {
    const box = cover.querySelector(".date-box"), scrolled = box ? box.scrollTop : 0, focused = cover.contains(document.activeElement) ? [...cover.querySelectorAll("button, summary, input")].indexOf(document.activeElement) : -1;
    cover.innerHTML = `<div class="date-box">${htmlOf()}</div>`;
    cover.querySelector(".date-box").scrollTop = scrolled;
    if (focused >= 0) { const again = cover.querySelectorAll("button, summary, input")[focused]; if (again) again.focus({ preventScroll: true }); }
  };
  draw();
  cover.addEventListener("click", (event) => {
    if (event.target === cover || event.target.closest("[data-theme-done]")) cover.remove(); else onClick(event, draw);
  });
  document.body.appendChild(cover);
  return { cover, draw };
}

// ---- The Theme sheet ----
function themeCardHtml(settings, name, mode, isOn) {
  const mine = myThemesOf(settings).find((theme) => theme.id === name), look = themeLook(settings, name, mode);
  const title = themeNameOf(settings, name, mode);
  return `<button class="theme-card${isOn ? " is-on" : ""}" role="radio" aria-checked="${isOn}" data-theme-pick="${escapeHtml(name)}">
    <span class="theme-swatch" aria-hidden="true" style="${themeAttributes(look)};--swatch-corner:${8 * roundnessOf(look)}px"><i><b></b><u></u></i><i><em></em><s></s></i></span>
    <span class="theme-card-name"><b>${escapeHtml(title)}</b><small>${mine ? "Yours" : look.style === "classic" ? "Classic" : "Playful"}</small></span></button>`;
}

function openThemeSheet() {
  if (!loadSettings()) { showToast("Start set-up first."); return; }
  let forLight = false; // picking a theme for light only
  const html = () => {
    const settings = loadSettings(), saved = savedThemeOf(settings), mode = forLight ? "light" : saved.mode === "auto" ? (saved.light_name ? "dark" : shownModeNow()) : saved.mode;
    const current = forLight ? nameOfHalf(settings, "light") : saved.mode === "light" ? nameOfHalf(settings, "light") : saved.name;
    const cards = (names) => `<div class="theme-cards" role="radiogroup">${names.map((name) => themeCardHtml(settings, name, mode, name === current)).join("")}</div>`;
    const myThemes = myThemesOf(settings);
    return `<div class="date-question sheet-title">${settingsIconHtml("palette", " theme-title-icon")}<span>${forLight ? "Theme for light" : "Theme"}</span></div>
      ${forLight ? `<div class="sheet-note">Used when the phone is in light mode.</div>` : themeChoicesHtml("theme-mode", THEME_MODES, saved.mode)}
      ${myThemes.length ? `<div class="filter-label">Yours</div><div class="theme-mine-list">${myThemes.map((theme) => `<div class="swipe-item theme-mine${theme.id === current ? " is-on" : ""}">${themeCardHtml(settings, theme.id, mode, theme.id === current)}
        <button class="theme-more" data-theme-mine="${escapeHtml(theme.id)}" aria-label="More for ${escapeHtml(theme.name)}">&#8943;</button><button class="remove-link" data-remove-theme="${escapeHtml(theme.id)}">Delete</button></div>`).join("")}</div><div class="filter-label">Built in</div>` : ""}
      ${cards(Object.keys(BUILT_IN_THEMES))}
      ${forLight ? "" : `<div class="theme-links">${saved.mode === "auto" ? `<button data-theme-for-light><b>Theme for light</b><span>${saved.light_name ? escapeHtml(themeNameOf(settings, saved.light_name, "light")) : "Same as dark"}</span></button>` : ""}</div>`}
      <div class="choice-list filter-actions theme-actions">${forLight ? `<button class="choice-button is-wide is-apply" data-theme-back><b>Back</b></button>`
        : `<button class="choice-button is-wide is-apply" data-theme-edit><b>Make it yours</b></button><button class="choice-button is-wide" data-theme-done><b>Done</b></button>`}</div>`;
  };
  openThemeSheetWith("theme-sheet", html, async (event, draw) => {
    const settings = loadSettings(), target = event.target, data = (name) => { const found = target.closest(`[data-${name}]`); return found && found.getAttribute(`data-${name}`); };
    if (target.closest("[data-theme-edit]")) return openThemeEditor(draw);
    if (target.closest("[data-theme-for-light]")) { forLight = true; return draw(); }
    if (target.closest("[data-theme-back]")) { forLight = false; return draw(); }
    if (data("theme-mode")) { settings.theme = { ...settings.theme, mode: data("theme-mode") }; saveTheme(settings, `Theme: ${THEME_MODES.find(([value]) => value === settings.theme.mode)[1]}.`); return draw(); }
    if (data("remove-theme")) return deleteMyTheme(data("remove-theme"), draw);
    if (data("theme-mine")) return openMyThemeSheet(data("theme-mine"), draw);
    const picked = data("theme-pick");
    if (!picked || !await mayLeaveChanges()) return;
    const settingsNow = loadSettings();
    const onlyLight = forLight || (savedThemeOf(settingsNow).mode === "light" && Boolean(savedThemeOf(settingsNow).light_name));
    pickTheme(settingsNow, picked, onlyLight);
    saveTheme(settingsNow, `Theme: ${themeNameOf(settingsNow, picked, forLight ? "light" : shownModeNow())}.`);
    draw();
  });
}

// Changes that have no name yet would be gone with another theme, so ask first.
async function mayLeaveChanges() {
  if (!hasChanges(savedThemeOf(loadSettings()).changes)) return true;
  const answer = await askChoice("Keep your changes?", [{ title: "Save them as my theme", detail: "Then pick another one", value: "save", wide: true }, { title: "Leave them behind", detail: "", value: "drop", wide: true }], "category-picker");
  if (answer === "save") askThemeName("Save as my theme", "", saveNewTheme);
  return answer === "drop";
}

function askThemeName(title, name, afterName) {
  let typedName = "";
  openSetupItemSheet({ title, icon: "&#127912;", accent: "var(--accent)", fields: [{ id: "name", label: "Name", value: name, placeholder: "for example: Evening" }],
    save: (values) => { typedName = values.name.slice(0, 30); return typedName ? "" : "Give it a name."; } }, () => afterName(typedName));
}

const newThemeId = () => `mine-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
function saveNewTheme(name) {
  const settings = loadSettings();
  saveAsMyTheme(settings, newThemeId(), name, shownModeNow());
  saveTheme(settings, `Saved: ${name}.`);
  for (const sheet of openThemeSheets) if (sheet.cover.isConnected) sheet.draw();
}

// ---- One of your own themes: rename, duplicate, delete ----
async function openMyThemeSheet(id, draw) {
  const theme = myThemesOf(loadSettings()).find((one) => one.id === id);
  const answer = await askChoice(theme.name, [{ title: "Rename", detail: "", value: "rename", wide: true }, { title: "Duplicate", detail: "A copy to play with", value: "copy", wide: true }, { title: "Delete", detail: "Or swipe the row left", value: "delete", wide: true }], "category-picker");
  if (answer === "delete") return deleteMyTheme(id, draw);
  if (answer === "copy") return changeMyThemes((themes) => [...themes, { ...theme, id: newThemeId(), name: `${theme.name.slice(0, 25)} copy` }], "Copied.", draw);
  if (answer === "rename") askThemeName("Rename", theme.name, (name) => changeMyThemes((themes) => themes.map((one) => (one.id === id ? { ...one, name } : one)), `Renamed: ${name}.`, draw));
}
function changeMyThemes(change, toastText, draw) {
  const settings = loadSettings();
  settings.my_themes = change(myThemesOf(settings));
  saveTheme(settings, toastText);
  draw();
}
async function deleteMyTheme(id, draw) {
  const { name } = myThemesOf(loadSettings()).find((one) => one.id === id);
  if (await askChoice(`Delete ${name}?`, [{ title: "Delete it", detail: "This cannot be undone", value: "yes", wide: true }, { title: "Keep it", detail: "", value: "no", wide: true }], "category-picker") !== "yes") return draw();
  const settings = loadSettings();
  removeMyTheme(settings, id);
  saveTheme(settings, `${name} deleted.`);
  draw();
}

// ---- Make it yours: a preview that follows every tap, then four short lists that open in place ----
const THEME_EDITOR_PARTS = [
  { key: "colors", title: "Colors", icon: "palette", hint: "Background, boxes, letters, buttons" },
  { key: "shape", title: "Shape", icon: "pages", hint: "Corners, buttons, spacing", fields: [["corners", "Corners"], ["button_shape", "Button shape"], ["button_style", "Button look"], ["boxes", "Boxes"], ["density", "Spacing"]] },
  { key: "letters", title: "Letters and icons", icon: "file", hint: "Font, size, emoji or line icons", fields: [["font", "Font"], ["text_size", "Size"], ["icons", "Icons"]] },
  { key: "light", title: "Glow and motion", icon: "sparkle", hint: "Glow, shadows, movement", fields: [["glow", "Background glow"], ["shadow", "Shadows"], ["motion", "Movement"]] },
  { key: "advanced", title: "Advanced", icon: "more", hint: "Every color by its code" },
];
const EASY_COLORS = [["background", "Background"], ["background_end", "Background fades to"], ["box", "Boxes"], ["text", "Letters"], ["accent", "Accent"], ["button", "Buttons"]];

function themePreviewHtml(look) {
  const corner = roundnessOf(look), density = LOOK_CHOICES.density.find(([key]) => key === look.look.density)[2], size = LOOK_CHOICES.text_size.find(([key]) => key === look.look.text_size)[2];
  const buttonCorner = { soft: 12 * corner, pill: 999, square: 4 }[look.look.button_shape], icon = look.look.icons === "line" ? lineIconSvg("goals") : `<span class="keeps-emoji">&#127919;</span>`;
  return `<div class="theme-preview" aria-hidden="true" data-boxes="${look.look.boxes}" data-buttons="${look.look.button_style}" style="${themeAttributes(look)};--preview-corner:${16 * corner}px;--preview-button-corner:${buttonCorner}px;--preview-space:${14 * density}px;--preview-size:${15 * size}px">
    <div class="theme-preview-box"><div class="theme-preview-top"><i>${icon}</i><span><b>Vacation</b><small>$1,250 to go</small></span><em>62%</em></div>
      <div class="theme-preview-bar"><u></u></div><div class="theme-preview-foot"><span class="is-good">+$150</span><span class="is-bad">\u2212$40</span><strong>Add money</strong></div></div></div>`;
}

const openThemeSheets = new Set(); // so a theme saved from a sheet on top shows its name in the ones below

function openThemeEditor(drawBelow) {
  if (!loadSettings()) return;
  let openPart = "colors", openPicker = "", half = shownModeNow();
  const draftNow = () => { const settings = loadSettings(); return { settings, look: lookOfHalf(settings, half), saved: savedThemeOf(settings) }; };
  const isMineNow = (settings) => nameOfHalf(settings, half).startsWith("mine-");

  const colorRowHtml = (field, title, look, changes) => {
    const finished = finishedColors(look), now = finished[field], isChanged = Boolean(changes[half][field]);
    const ideas = field === "background_end" ? [finished.background, ...COLOR_IDEAS[half][field]] : COLOR_IDEAS[half][field]; // the first one is no fade at all
    const dots = ideas.map((color) => `<button class="theme-dot${color === now ? " is-on" : ""}" style="--dot-color:${color}" data-theme-color="${field}:${color}" aria-label="${title} ${color}" aria-pressed="${color === now}"></button>`).join("");
    return `<div class="theme-color-row"><div class="theme-row-title"><b>${title}</b>${isChanged ? `<button data-theme-clear="${field}" aria-label="Put ${title} back">Put back</button>` : ""}</div>
      <div class="theme-dots"><button class="theme-dot is-any" style="--dot-color:${now}" data-theme-picker="${field}" aria-expanded="${openPicker === field}" aria-label="${title}, any color"><span aria-hidden="true">+</span></button>${dots}</div>${openPicker === field ? pickerHtml(field, now) : ""}</div>`;
  };
  // Three sliders instead of the phone's color popup, so the preview at the top stays in view and changes while the finger moves.
  const pickerHtml = (field, color) => { const [hue, richness, brightness] = hslOf(color);
    const slider = (key, title, value, max, track) => `<label class="theme-slider"><span>${title}</span><input type="range" min="0" max="${max}" value="${Math.round(value)}" data-theme-slider="${field}:${key}" style="--track:${track}" aria-label="${title}"></label>`;
    return `<div class="theme-picker">${slider("h", "Color", hue, 360, `linear-gradient(90deg,${[0, 60, 120, 180, 240, 300, 360].map((stop) => hexOfHsl(stop, 1, 0.5)).join(",")})`)}${slider("s", "Richness", richness * 100, 100, `linear-gradient(90deg,${hexOfHsl(hue, 0, brightness)},${hexOfHsl(hue, 1, brightness)})`)}${slider("l", "Brightness", brightness * 100, 100, `linear-gradient(90deg,${hexOfHsl(hue, richness, 0)},${hexOfHsl(hue, richness, 0.5)},${hexOfHsl(hue, richness, 1)})`)}</div>`; };
  const partBodyHtml = (part, look, changes) => {
    if (part.key === "colors") return EASY_COLORS.map(([field, title]) => colorRowHtml(field, title, look, changes)).join("");
    if (part.key === "advanced") {
      const finished = finishedColors(look);
      return `<div class="sheet-note">Six letters or numbers after the #. Empty puts the theme's own color back.</div>` + Object.entries(THEME_COLOR_NAMES).map(([field, title]) => `<label class="theme-code"><i style="--dot-color:${finished[field]}"></i><span>${title}</span>
        <input data-theme-code="${field}" value="${changes[half][field] || ""}" placeholder="${finished[field]}" maxlength="7" autocapitalize="off" autocomplete="off" spellcheck="false"></label>`).join("");
    }
    return part.fields.map(([field, title]) => `<div class="theme-color-row"><div class="theme-row-title"><b>${title}</b></div>${themeChoicesHtml(`theme-look="${field}" data-value`, LOOK_CHOICES[field], look.look[field])}</div>`).join("");
  };
  const html = () => {
    const { settings, look, saved } = draftNow(), problems = contrastProblems(look), isChanged = hasChanges(saved.changes), name = themeNameOf(settings, nameOfHalf(settings, half), half);
    return `<div class="theme-editor-top">${themePreviewHtml(look)}</div>
      <div class="theme-warning" role="status">${problems.length ? `<span>${problems[0].text}${problems.length > 1 ? `, and ${problems.length - 1} more` : ""}.</span><button data-theme-fix>Fix it for me</button>` : ""}</div>
      <div class="date-question sheet-title theme-editor-title"><span>${escapeHtml(name)}${isChanged ? "<small>changed</small>" : ""}</span></div>
      ${themeChoicesHtml("theme-half", [["dark", "Dark colors"], ["light", "Light colors"]], half)}
      ${themeChoicesHtml("theme-style", THEME_STYLES, look.style)}
      <div class="settings-list theme-parts">${THEME_EDITOR_PARTS.map((part) => `<div class="theme-part"><button class="settings-row" style="--row-color:var(--accent)" aria-expanded="${part.key === openPart}" data-theme-part="${part.key}">${settingsIconHtml(part.icon)}<span class="settings-text"><b>${part.title}</b><span>${part.hint}</span></span></button>
        ${part.key === openPart ? `<div class="theme-part-body">${partBodyHtml(part, look, saved.changes)}</div>` : ""}</div>`).join("")}</div>
      <div class="choice-list filter-actions theme-actions">${isChanged && isMineNow(settings) ? `<button class="choice-button is-wide is-apply" data-theme-save-into><b>Save to ${escapeHtml(name)}</b></button>` : ""}
        ${isChanged ? `<button class="choice-button is-wide${isMineNow(settings) ? "" : " is-apply"}" data-theme-save-new><b>${isMineNow(settings) ? "Save as a new theme" : "Save as my theme"}</b></button><button class="choice-button is-wide" data-theme-reset><b>Reset to ${escapeHtml(name)}</b></button>` : ""}
        <button class="choice-button is-wide${isChanged ? "" : " is-apply"}" data-theme-done><b>Done</b></button></div>`;
  };
  // A color still being dragged in the phone's color picker: paint it, but save and redraw only when the picker closes.
  const tryColor = (field, color) => { const settings = loadSettings(); changeTheme(settings, half, field, color); if (half === shownModeNow()) applyTheme(settings); sheet.cover.querySelector(".theme-editor-top").innerHTML = themePreviewHtml(lookOfHalf(settings, half)); };
  const apply = (change, toastText) => { const settings = loadSettings(); change(settings); saveTheme(settings, toastText); sheet.draw(); };

  const sheet = openThemeSheetWith("theme-editor", html, (event) => {
    const target = event.target, data = (name) => { const found = target.closest(`[data-${name}]`); return found && found.getAttribute(`data-${name}`); };
    if (data("theme-half")) { half = data("theme-half"); return sheet.draw(); }
    if (data("theme-part")) { openPart = openPart === data("theme-part") ? "" : data("theme-part"); return sheet.draw(); }
    if (data("theme-picker")) { openPicker = openPicker === data("theme-picker") ? "" : data("theme-picker"); return sheet.draw(); }
    if (data("theme-color")) { const [field, color] = data("theme-color").split(":"); return apply((settings) => changeTheme(settings, half, field, color)); }
    if (data("theme-clear")) return apply((settings) => changeTheme(settings, half, data("theme-clear"), null));
    if (data("theme-look")) return apply((settings) => changeTheme(settings, "look", data("theme-look"), data("value")));
    if (data("theme-style")) return apply((settings) => { settings.theme = { ...settings.theme, [half === "light" && savedThemeOf(settings).light_name ? "light_style" : "style"]: data("theme-style") }; });
    if (target.closest("[data-theme-fix]")) return apply((settings) => { for (const [field, color] of Object.entries(readableChanges(lookOfHalf(settings, half)))) changeTheme(settings, half, field, color); }, "Fixed. Letters are easy to read again.");
    if (target.closest("[data-theme-save-new]")) return askThemeName("Save as my theme", "", saveNewTheme);
    if (target.closest("[data-theme-save-into]")) return apply((settings) => saveIntoMyTheme(settings, half), "Theme saved.");
    if (target.closest("[data-theme-reset]")) return apply((settings) => { delete settings.theme.changes; }, "Back to how it was.");
  });
  const colorOfSliders = (event) => { const [field] = event.target.dataset.themeSlider.split(":"), values = [...sheet.cover.querySelectorAll(`[data-theme-slider^="${field}:"]`)].map((slider) => Number(slider.value)); return [field, hexOfHsl(values[0], values[1] / 100, values[2] / 100)]; };
  sheet.cover.addEventListener("input", (event) => { if (event.target.dataset.themeSlider) { const [field, color] = colorOfSliders(event); tryColor(field, color); } });
  sheet.cover.addEventListener("change", (event) => {
    const { themeSlider, themeCode } = event.target.dataset;
    if (themeSlider) { const [field, color] = colorOfSliders(event); return apply((settings) => changeTheme(settings, half, field, color)); }
    if (!themeCode) return;
    const typed = event.target.value.trim().replace(/^#?/, "#").toLowerCase();
    if (typed === "#") return apply((settings) => changeTheme(settings, half, themeCode, null));
    if (!isHexColor(typed)) { showToast("A color code looks like #1a2b3c."); return; }
    apply((settings) => changeTheme(settings, half, themeCode, typed));
  });
  openThemeSheets.add(sheet);
  new MutationObserver((changes, watcher) => { if (!sheet.cover.isConnected) { watcher.disconnect(); openThemeSheets.delete(sheet); drawBelow(); } }).observe(document.body, { childList: true });
}
