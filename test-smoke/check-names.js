// Pure modules get their helpers two ways: require() in Node tests, a hand-written list of names in the browser:
//   const tools = typeof module !== "undefined" ? require("./other.js") : { helperOne, helperTwo };
// A name missing from that list only breaks on the phone. This checks every list without opening a browser.
// Run: node test-smoke/check-names.js
const fs = require("fs");
const path = require("path");

const sourceFolder = path.join(__dirname, "..", "src");
const sources = fs.readdirSync(sourceFolder).filter((name) => name.endsWith(".js"))
  .map((fileName) => ({ fileName, text: fs.readFileSync(path.join(sourceFolder, fileName), "utf8") }));

const topLevelNames = new Set(sources.flatMap(({ text }) =>
  [...text.matchAll(/^(?:async )?(?:function\*?|const|let|var) (\w+)/gm)].map((match) => match[1])));

const namesInList = (listText) => listText.split(",").map((part) => part.trim()).filter(Boolean);
const problems = [];
let listsChecked = 0;

for (const { fileName, text } of sources) {
  const fallbackLists = [...text.matchAll(/^const (\w+) = typeof module !== "undefined" \? [^:]+: \{([^}]*)\}/gm)];
  const listsExpected = (text.match(/typeof module !== "undefined" \?/g) || []).length;
  if (fallbackLists.length !== listsExpected) problems.push(`${fileName}: a browser fallback list is written in a way this check cannot read`);
  for (const [, helperObject, listText] of fallbackLists) {
    listsChecked += 1;
    const entries = namesInList(listText).map((entry) => entry.split(":").map((part) => part.trim()));
    const provided = entries.map(([name]) => name);
    for (const [name, globalName = name] of entries) if (!topLevelNames.has(globalName)) problems.push(`${fileName}: ${helperObject} lists ${globalName}, which no script defines`);
    const used = new Set([...text.matchAll(new RegExp(`\\b${helperObject}\\.(\\w+)`, "g"))].map((match) => match[1]));
    for (const name of used) if (!provided.includes(name)) problems.push(`${fileName}: ${helperObject}.${name} is used but missing from the browser fallback list`);
  }
  // The other style: names pulled in with require() in Node only, so the browser needs them as globals.
  for (const [, listText] of text.matchAll(/^if \(typeof require !== "undefined"[^{]*\{ var \{([^}]*)\} = require/gm)) {
    listsChecked += 1;
    for (const name of namesInList(listText)) if (!topLevelNames.has(name)) problems.push(`${fileName}: needs ${name}, which no script defines`);
  }
}

if (!listsChecked) problems.push("No fallback lists found: the check no longer matches the code");
for (const problem of problems) console.error("FAIL " + problem);
if (problems.length) process.exit(1);
console.log(`Names OK: ${listsChecked} lists checked.`);
