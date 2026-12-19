const trCharacter = (key, options) => globalThis.toolkitI18n.t(key, options);
let isInitialized = false;
let data = null;
let hasCharacterDocument = false;

async function loadConfig(name) {
  return await window.electronAPI.loadConfig(name);
}


let helpTexts;
let fieldPools;
let optionPools;
let legacyKeyMap;

let template;
let groupBreaks;
let sections;

let templateOrdered;
let groupBreaksOrdered;
let sectionsOrdered

let activeTemplate;
let activeGroupBreaks;
let activeSections;

let pendingLoad = null;
// Optional fields whose shown edit is invalid and therefore not in `data`:
// field → the edit as shown, so a rebuilt form shows it again.
let rejectedDrafts = new Map();
// A text field typed into since its last commit.
let uncommittedInput = null;

let availablePopulation = 10;
let followCastlePopulation = true;

async function init() {
  try {
    template = await loadConfig("template.json");
    helpTexts = Object.keys(globalThis.toolkitI18n.engine.getResourceBundle('en', 'help'));
    fieldPools = await loadConfig("fieldPools.json");
    optionPools = await loadConfig("optionPools.json");
    groupBreaks = await loadConfig("groupBreaks.json");
    legacyKeyMap = await loadConfig("legacyKeyMap.json");
    sections = await loadConfig("sections.json");
    templateOrdered = await loadConfig("templateOrdered.json");
    groupBreaksOrdered = await loadConfig("groupBreaksOrdered.json");
    sectionsOrdered = await loadConfig("sectionsOrdered.json");

    data = JSON.parse(JSON.stringify(template));

    activeTemplate = template;
    activeGroupBreaks = groupBreaks;
    activeSections = sections;

    setActiveTemplateButton("standard");

    render();
  } catch (e) {
    console.error("INIT FAILED:", e);
    alert(trCharacter("character:failed_to_load_config_files"));
    throw e;
  }

  if (pendingLoad) {
  const { content, path } = pendingLoad;
  pendingLoad = null;

  try {
    loadFromContent(content, path);
  } catch (err) {
    alert("Error while loading file:\n\n" + err.message);
    console.error(err);
  }
}

  if (savedCharacterSnapshot === null && typeof data !== "undefined") markCharacterSaved();
  isInitialized = true;
}

const characterReady = init();
// Consumers await this promise; retain the initialization error for them.
characterReady.catch(() => {});

function standardTemplate() {
  commitTypedInput();
  activeTemplate = template;
  activeGroupBreaks = groupBreaks;
  activeSections = sections;

  setActiveTemplateButton("standard");

  eachDocument(() => { data = applyTemplateOrder(activeTemplate, data); });
  render();
  updateFilePathDisplay();
}

function orderedTemplate() {
  commitTypedInput();
  activeTemplate = templateOrdered;
  activeGroupBreaks = groupBreaksOrdered;
  activeSections = sectionsOrdered;

  setActiveTemplateButton("ordered");

  eachDocument(() => { data = applyTemplateOrder(activeTemplate, data); });
  render();
  updateFilePathDisplay();
}

function setActiveTemplateButton(type) {
  const standardBtn = document.getElementById("btnStandard");
  const orderedBtn = document.getElementById("btnOrdered");

  standardBtn.classList.remove("active");
  orderedBtn.classList.remove("active");

  if (type === "standard") {
    standardBtn.classList.add("active");
  } else {
    orderedBtn.classList.add("active");
  }
}

document.addEventListener('keydown', event => {
  if (window.appWorkspace?.getActive() !== 'character' || event.defaultPrevented ||
      !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey ||
      event.key.toLowerCase() !== 'f' || document.querySelector('dialog[open]')) return;
  const search = document.getElementById('search');
  event.preventDefault();
  search.focus();
  search.select();
});

let searchQuery = "";
document.getElementById("search").oninput = (e)=>{
  searchQuery = e.target.value.toLowerCase();
  render();
};

let currentFilePath = null;
let AIName = "";
let savedCharacterSnapshot = null;

// Compare view: up to three characters side by side, `null` when off. The
// variables above and `pluginSwitches` hold the active character; its entry
// is `activeDocument`, and each other entry keeps one character's state.
const MAX_COMPARE_COLUMNS = 3;
let compareDocuments = null;
let activeDocument = {};

function characterState() {
  return { data, currentFilePath, AIName, savedCharacterSnapshot, rejectedDrafts, pluginSwitches };
}

function useDocument(entry) {
  Object.assign(activeDocument, characterState());
  ({ data, currentFilePath, AIName, savedCharacterSnapshot, rejectedDrafts, pluginSwitches } = entry);
  activeDocument = entry;
}

// A loaded or new character gets an entry of its own, so a write still
// pending for the character it replaces is not recorded on it.
function replaceActiveDocument() {
  Object.assign(activeDocument, characterState());
  const fresh = {};
  if (compareDocuments) compareDocuments[compareDocuments.indexOf(activeDocument)] = fresh;
  activeDocument = fresh;
}

const documentPath = entry => entry === activeDocument ? currentFilePath : entry.currentFilePath;

// A column's parent folders, e.g. hard/Sultan, with more parent folders
// while another column reads the same, and its file name when all match.
function columnLabel(path) {
  if (!path) return trCharacter("interface:no_character_loaded");
  const parts = String(path).split(/[\\/]/);
  const label = (other, depth) => String(other).split(/[\\/]/).slice(0, -1).slice(-depth).join("/");
  const others = (compareDocuments || []).map(documentPath).filter(other => other && other !== path);
  for (let depth = 2; depth < parts.length; depth++) {
    if (!others.some(other => label(other, depth) === label(path, depth))) return label(path, depth);
  }
  return parts.slice(-3).join("/");
}

// Ends the Library project link unless a compare column shows its character.
function detachProjectUnlessShown() {
  const projectPath = window.ucpLibrary?.getState?.().loadedProject?.characterPath;
  if (projectPath && (compareDocuments || [activeDocument]).some(entry => documentPath(entry)
    && normalizedPath(documentPath(entry)) === normalizedPath(projectPath))) return;
  if (!compareDocuments && !window.castleEditor?.getPath?.()
    && window.ucpLibrary?.attachCharacterProject?.(currentFilePath)) return;
  window.ucpLibrary?.detachCastleProject?.();
}

const columnWithFile = (path, owner = activeDocument) => path && compareDocuments?.find(entry =>
  entry !== owner && documentPath(entry) && normalizedPath(documentPath(entry)) === normalizedPath(path));

// Refuses a file that another compare column has open.
function openInOtherColumn(path, owner = activeDocument) {
  const other = columnWithFile(path, owner);
  if (other) alert(trCharacter("character:file_open_in_column", { column: columnLabel(documentPath(other)) }));
  return Boolean(other);
}

// Runs `apply(index)` with each shown character active in turn.
function eachDocument(apply) {
  if (!compareDocuments) return void apply(0);
  const active = activeDocument;
  compareDocuments.forEach((entry, index) => {
    useDocument(entry);
    apply(index);
  });
  useDocument(active);
}

// The header name and the plugin switches show the active character.
function showActiveCharacter() {
  window.toolkitI18n.bindText(document.getElementById("aiName"), () =>
    AIName || trCharacter("interface:no_character_loaded"));
  for (const id in pluginSwitches) document.getElementById(id).checked = pluginSwitches[id];
}

function showHelp(content) {
  const overlay = document.createElement("div");
  overlay.className = "helpOverlay";

  const box = document.createElement("div");
  box.className = "helpBox";

  const text = document.createElement("div");
  text.className = "helpText";
  text.textContent = String(content || '').replace(/<br\s*\/?>/gi, '\n');

  const close = document.createElement("button");
  close.textContent = trCharacter("common:actions.close");

  const buttonWrap = document.createElement("div");
  buttonWrap.className = "helpButtonWrap";
  buttonWrap.appendChild(close);

  box.appendChild(text);
  box.appendChild(buttonWrap);
  close.onclick = () => document.body.removeChild(overlay);

  overlay.appendChild(box);
  document.body.appendChild(overlay);
  window.toolkitI18n.applyTextDirection(overlay);
}

function mergeDefaults(target, source) {
  for (let key in source) {
    if (target[key] === undefined) {
      target[key] = JSON.parse(JSON.stringify(source[key]));
    } else if (
      typeof source[key] === "object" &&
      source[key] !== null &&
      typeof target[key] === "object"
    ) {
      mergeDefaults(target[key], source[key]);
    }
  }
}

function characterFieldLabel(key) {
  return trCharacter(`fields:${key}`, { defaultValue: key });
}

function createField(key, value, parent) {
  const displayName = characterFieldLabel(key);
  if (searchQuery && !`${key} ${displayName}`.toLowerCase().includes(searchQuery)) return null;

  const div = document.createElement("div");
  div.className = "field";
 if (!searchQuery && activeGroupBreaks.includes(key)) {
  div.classList.add("sectionDivider");
}

  const label = document.createElement("span");
  label.dataset.bidi = 'text';
  if (globalThis.toolkitI18n.engine.exists(`fields:${key}`)) label.dataset.i18n = `fields:${key}`;

  label.title = key;
  if (searchQuery) {
    const idx = displayName.toLowerCase().indexOf(searchQuery);
    if (idx !== -1) {
      const match = document.createElement('span');
      match.className = 'searchMatch';
      match.textContent = displayName.substring(idx, idx + searchQuery.length);
      label.append(
        document.createTextNode(displayName.substring(0, idx)),
        match,
        document.createTextNode(displayName.substring(idx + searchQuery.length))
      );
    } else label.textContent = displayName;
  } else label.textContent = displayName;

  div.appendChild(label);

  let input;
  const target = key === "TargetChoice" && pluginSwitches.toggleTactics ? targetState(parent) : null;

if (target) {
  input = createTargetInput(parent, target);
}
else if (Object.hasOwn(optionalCharacterFields, key)) {
  input = createOptionalCharacterInput(key, value, parent);
}
else if (key.startsWith("AIVTroops_") && fieldPools[key]) {
  input = document.createElement("select");
  input.dataset.aicField = key;
  const choices = optionPools[fieldPools[key]];
  if (!choices.includes(value)) {
    const option = new Option(trCharacter("character:unsupported_value") + String(value), String(value), true, true);
    input.appendChild(option);
  }
  choices.forEach(choice => {
    const option = new Option(choice === "" ? trCharacter("common:state.vanilla") : trCharacter(`options:${choice}`, { defaultValue: choice }), choice, false, choice === value);
    option.dataset.i18n = choice === '' ? 'common:state.vanilla' : `options:${choice}`;
    input.appendChild(option);
  });
  input.onchange = () => { parent[key] = input.value; updateHeaderInfo(); };
}
else if (typeof value === "number") {
  input = document.createElement("input");
  input.type = "text";

  const isDecimal = key === "StrengthMultiplier";
  input.inputMode = isDecimal ? 'decimal' : 'numeric';

  input.value = value;
  const limit = groupCountLimits[key];
  if (limit !== undefined) {
    input.dataset.groupCount = key;
    input.title = `0–${limit}`;
    markInvalid(input, !integerInRange(value, 0, limit));
  }

  input.oninput = () => {

    let val = input.value;

val = val.replace(/[^0-9.-]/g, "");

if (val.includes("-")) {
  val = val.replace(/-/g, "");
  val = "-" + val;
}

if (isDecimal) {
  const firstDot = val.indexOf(".");
  if (firstDot !== -1) {
    val =
      val.substring(0, firstDot + 1) +
      val.substring(firstDot + 1).replace(/\./g, "");
  }
} else {

  val = val.replace(/\./g, "");
}

if (val === "-.") {
  val = "-0.";
}

if (val.startsWith(".")) {
  val = "0" + val;
}

if (val !== input.value) {
  input.value = val;
}
  };

  input.onblur = () => {
  let num = isDecimal ? parseFloat(input.value) : parseInt(input.value);
  if (isNaN(num)) {
    input.value = parent[key];
    return;
  }
  // Leaving a field without a change recalculates nothing; an edit of a
  // group count lands within its limits.
  if (num !== parent[key] && limit !== undefined) num = Math.min(Math.max(num, 0), limit);
  input.value = num;
  if (num === parent[key]) return;
  markInvalid(input, false);
  parent[key] = num;
  updateHeaderInfo();
};
}

  else if (fieldPools[key]) {
    input = document.createElement("select");
    optionPools[fieldPools[key]].forEach(v => {
      const o = document.createElement("option");
      o.value = v;
      o.text = trCharacter(`options:${v}`, { defaultValue: v });
      o.dataset.i18n = `options:${v}`;
      if (v === value) o.selected = true;
      input.appendChild(o);
    });
    input.onchange = () => {
      parent[key] = input.value;
      updateHeaderInfo();
    }
  }
  else {
    input = document.createElement("input");
    input.type = "text";
    input.value = value;
    input.onchange = () => {
      parent[key] = input.value;
      updateHeaderInfo();
    }
  }

  div.appendChild(input);

  appendCharacterHelp(div, key, target ? { values: tacticsTargets, meanings: "AttackTargetPolicy" } : undefined);
  if (input.subvalues) div.appendChild(input.subvalues);
  return div;
}

// Help shows the description, the meaning of each choice and, for optional
// fields, what an empty field does.
function appendCharacterHelp(container, key, spec = optionalCharacterFields[key]) {
  const help = document.createElement("div");
  help.className = "helpBtn";
  help.textContent = "?";
  const helpKey = key.startsWith("RunningUnits_") ? "RunningUnits_Macemen" : key;
  help.onclick = () => {
    const messages = [];
    if (helpTexts.includes(helpKey)) messages.push(trCharacter(`help:${helpKey}`));
    const choices = spec?.bool ? [true, false] : spec?.values || [];
    const meanings = choices.map(choice => [choiceLabel({ ...spec, values: choices }, choice), `${spec.meanings || key}_${choice}`])
      .filter(([, meaning]) => helpTexts.includes(meaning))
      .map(([label, meaning]) => `${trCharacter(label)}: ${trCharacter(`help:${meaning}`)}`);
    if (meanings.length) messages.push(meanings.join("<br>"));
    const field = Object.hasOwn(optionalCharacterFields, key) && optionalCharacterFields[key];
    if (field && field.absent === undefined) {
      messages.push(trCharacter(field.launcher || field.moduleSetting || !isAicTacticsField(key) ? "character:optional_override" : "character:optional_vanilla"));
    }
    showHelp(messages.join("<br><br>") || trCharacter("character:no_description_yet"));
  };

  container.appendChild(help);
}

// Starting troops as tiles: the unit's picture with its count below, so a
// whole army fits on screen (Monsterfish, issue #6). Pictures are the same
// as in the castle palette: game sprites, else the letter badge.
const START_TROOP_UNITS = {
  ArabArcher: 16, Slave: 13, Slinger: 14, Assassin: 15, HorseArcher: 17, ArabSwordsman: 18, FireThrower: 19,
  EuropArcher: 6, Spearman: 8, Maceman: 10, Crossbowman: 7, Pikeman: 9, Swordsman: 11, Knight: 12, Engineer: 1,
  // No AIV marker: these pictures are extracted under their own keys.
  Monk: 'unit-monk', Tunneler: 'unit-tunneler'
};
let unitSkinRequest = null;
function unitSkins() {
  unitSkinRequest ||= Promise.resolve(window.electronAPI?.loadAivSkins?.())
    .then(loaded => loaded?.skins || {})
    .catch(error => { console.warn('Unit pictures unavailable:', error); return {}; });
  return unitSkinRequest;
}
function paintUnitTile(picture, type, skins) {
  picture.replaceChildren();
  const badge = type ? window.castlePalette?.unitBadge?.(type) : null;
  if (type && skins[type]) {
    const img = document.createElement("img");
    img.src = skins[type];
    img.alt = "";
    picture.appendChild(img);
  } else {
    const disc = document.createElement("span");
    disc.className = "paletteUnitBadge";
    disc.textContent = badge?.text || picture.dataset.fallback;
    disc.style.background = badge?.fill || "#6b5a3e";
    disc.style.color = badge?.ink || "#ffffff";
    picture.appendChild(disc);
  }
}
function createUnitTile(key, value, parent) {
  const field = createField(key, value, parent);
  if (!field) return null;
  const input = field.querySelector("input");
  if (!input) return field;
  const name = field.querySelector("span");
  const tile = document.createElement("label");
  tile.className = "characterUnitTile";
  // European troops start their own row, after the Arabian ones.
  if (key === "EuropArcher") tile.classList.add("characterUnitRowStart");
  tile.title = name.textContent;
  const picture = document.createElement("span");
  picture.className = "characterUnitPicture";
  picture.dataset.fallback = name.textContent.slice(0, 3);
  const type = START_TROOP_UNITS[key];
  paintUnitTile(picture, type, {});
  unitSkins().then(skins => paintUnitTile(picture, type, skins));
  name.className = "characterUnitName";
  input.setAttribute("aria-label", name.textContent);
  tile.append(picture, name, input);
  if (key === "Tunneler") tile.appendChild(field.querySelector(".helpBtn"));
  return tile;
}

function sectionHeading(title) {
  const sum = document.createElement("summary");
  const text = document.createElement('span');
  text.textContent = trCharacter(`sections:${title}`, { defaultValue: title });
  text.dataset.i18n = `sections:${title}`;
  sum.appendChild(text);
  return sum;
}

function buildSection(title, keys, source, container) {
  const sec = document.createElement("details");
  if (searchQuery) sec.open = true;
  sec.appendChild(sectionHeading(title));

  keys.forEach(k=>{
    if(source[k]!==undefined){
      sec.appendChild(createField(k, source[k], source));
    }
  });

  container.appendChild(sec);
}

function flattenObject(obj, result = [], parent = null, path = "") {
  for (let key in obj) {
    if (key === "aic") continue;

    const value = obj[key];
    const currentPath = path ? `${path}.${key}` : key;

    if (isOptionalCharacterPath(currentPath, key)) continue;
    if (typeof value === "object" && value !== null) {
      flattenObject(value, result, value, currentPath);
    } else {
      result.push({
        key,
        value,
        parent,
        path: currentPath
      });
    }
  }

  if (obj.aic) {
    flattenObject(obj.aic, result, obj.aic, path ? `${path}.aic` : "aic");
  }

  return result;
}

function buildForm(obj, container) {
  const flat = placeOptionalCharacterFields(flattenObject(obj));
  const troopFields = flat.filter(field => field.key.startsWith('AIVTroops_'));
  const troopOrder = key => key === 'AIVTroops_InitialRole' ? 0 : key === 'AIVTroops_Movement' ? 1 : key.startsWith('AIVTroops_InitialRole_') ? 2 : 3;
  troopFields.sort((a, b) => troopOrder(a.key) - troopOrder(b.key));
  let troopIndex = 0, lastGroup = '';
  // Only change presentation order; keep serialized keys and values untouched.
  for (let i = 0; i < flat.length; i++) if (flat[i].key.startsWith('AIVTroops_')) flat[i] = troopFields[troopIndex++];
  // AIC Tactics fields with a topic close the form in one section, by topic.
  const topicOrder = field => tacticsTopics.indexOf(tacticsTopic(field));
  const fields = [...flat.filter(field => !tacticsTopic(field)),
    ...flat.filter(tacticsTopic).sort((a, b) => topicOrder(a) - topicOrder(b))];

  let currentSection = null;

  function startSection(title) {
    const sec = document.createElement("details");
    sec.open = !!searchQuery;

    sec.appendChild(sectionHeading(title));
    // Fields fill a grid row by row; the stylesheet decides on one or two
    // columns from the width of the form.
    sec.fields = document.createElement("div");
    sec.fields.className = "characterFieldGrid";
    sec.appendChild(sec.fields);
    container.appendChild(sec);

    return sec;
  }

  fields.forEach(({ key, value, parent, path, unavailable }) => {

    if (!pluginSwitches.toggleOx && path.includes("AIOx")) return;
    if (!pluginSwitches.toggleRun && path.includes("RunningUnits")) return;
    if (!pluginSwitches.toggleTroops && path.includes("AIVTroops_")) return;
    if (!pluginSwitches.toggleTactics && path.startsWith("aic.") && isAicTacticsField(key)) return;
    if (path === "aic.AttUnitPatrolGroupsCount") return;

    const topic = tacticsTopic({ key, path });
    const sectionName = topic ? "AIC Tactics" : Object.keys(activeSections || {}).find(s =>
    activeSections[s].includes(path)
    );

    if (sectionName && (!currentSection || currentSection.dataset.name !== sectionName)) {
      currentSection = startSection(sectionName);
      currentSection.dataset.name = sectionName;
    }

    const field = currentSection && path.startsWith("startTroops.") && !compareDocuments
      ? createUnitTile(key, value, parent) : createField(key, value, parent);
    if (!field) return;
    field.dataset.path = path;
    if (unavailable) markUnavailable(field, optionalCharacterFields[key].uses);

    if (activeGroupBreaks.includes(key)) {
      field.classList.add("sectionDivider");
    }

    if (currentSection) {
      const group = key.startsWith('AIVTroops_InitialRole_') ? 'character:initial_roles'
        : key.startsWith('AIVTroops_Movement_') ? 'character:movement' : topic ? `character:tactics_topics.${topic}` : '';
      if (group && group !== lastGroup) {
        const heading = document.createElement('h3');
        heading.className = 'characterFieldGroup'; heading.textContent = trCharacter(group);
        heading.dataset.i18n = group;
        currentSection.fields.appendChild(heading); lastGroup = group;
      }
      if (field.classList.contains("characterUnitTile")) {
        currentSection.fields.classList.add("characterUnitTiles");
      }
      currentSection.fields.appendChild(field);
    } else {
      container.appendChild(field);
    }
  });
}

function render(){
  commitTypedInput();
  const c = document.getElementById("form");
  c.innerHTML = "";
  c.classList.toggle("characterCompare", Boolean(compareDocuments));
  if (compareDocuments) buildCompareForm(c);
  else buildForm(data, c);
  window.toolkitI18n.applyTextDirection(c);
  updateHeaderInfo();
  updateCompareView();
}

// Rebuilds the form with the same sections open, scroll position and focus.
function renderInPlace() {
  const form = document.getElementById("form");
  const open = new Set([...form.querySelectorAll("details[open]")].map(section => section.dataset.name));
  const focused = document.activeElement?.dataset?.optionalCharacterField;
  const column = document.activeElement?.closest?.("[data-column]")?.dataset.column;
  const scroll = form.scrollTop;
  const scrollLeft = form.scrollLeft;
  render();
  form.querySelectorAll("details").forEach(section => { if (open.has(section.dataset.name)) section.open = true; });
  form.scrollTop = scroll;
  form.scrollLeft = scrollLeft;
  const cell = column === undefined ? "" : `[data-column="${column}"] > `;
  if (focused) form.querySelector(`${cell}[data-optional-character-field="${focused}"]`)?.focus({ preventScroll: true });
}

// The keys of all lists in one order that keeps the order of each list.
function mergedOrder(lists) {
  const order = [];
  for (const list of lists) {
    let at = 0;
    for (const key of list) {
      const found = order.indexOf(key);
      if (found === -1) order.splice(at++, 0, key);
      else at = Math.max(at, found + 1);
    }
  }
  return order;
}

// Each character's form is built as in the normal view, then its rows are
// laid side by side: a field's label once, then one cell per character.
function buildCompareForm(container) {
  const columns = [];
  eachDocument(() => {
    const built = document.createElement("div");
    buildForm(data, built);
    columns.push(new Map([...built.querySelectorAll(":scope > .field, .characterFieldGrid > *")].map(row =>
      [`${row.closest("details")?.dataset.name ?? ""}|${row.dataset.path ?? row.dataset.i18n}`, row])));
  });
  container.style.setProperty("--compare-columns", columns.length);
  container.classList.toggle("characterCompareSlot", columns.length < MAX_COMPARE_COLUMNS);
  container.appendChild(compareHeader());
  let section = null;
  for (const key of mergedOrder(columns.map(rows => [...rows.keys()]))) {
    const cells = columns.map(rows => rows.get(key));
    const first = cells.find(Boolean);
    const name = key.slice(0, key.indexOf("|"));
    if (name && section?.dataset.name !== name) {
      section = document.createElement("details");
      section.open = !!searchQuery;
      section.dataset.name = name;
      section.appendChild(sectionHeading(name));
      container.appendChild(section);
    }
    const target = name ? section : container;
    if (!first.classList.contains("field")) {
      target.appendChild(first);
      continue;
    }
    const row = document.createElement("div");
    row.className = "characterCompareRow";
    row.classList.toggle("sectionDivider", first.classList.contains("sectionDivider"));
    row.dataset.path = first.dataset.path;
    row.appendChild(first.firstElementChild);
    cells.forEach((cell, index) => {
      if (cell && cell !== first) cell.firstElementChild.remove();
      cell ||= Object.assign(document.createElement("div"), { className: "characterCompareAbsent" });
      cell.classList.remove("sectionDivider");
      cell.dataset.column = index;
      row.appendChild(cell);
    });
    target.appendChild(row);
  }
}

function compareButton(key, onclick) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = trCharacter(key);
  button.dataset.i18n = key;
  button.onclick = onclick;
  return button;
}

// One heading per character: the active-column choice, its folder and its
// own open, save and remove buttons.
function compareHeader() {
  const header = document.createElement("div");
  header.className = "characterCompareRow characterCompareHeader";
  header.appendChild(document.createElement("span"));
  compareDocuments.forEach((entry, index) => {
    const column = document.createElement("div");
    column.className = "characterCompareColumn";
    column.dataset.column = index;
    column.setAttribute("role", "group");
    column.setAttribute("aria-labelledby", `characterCompareName${index}`);
    const choice = document.createElement("label");
    const active = document.createElement("input");
    active.type = "radio";
    active.name = "characterCompareActive";
    const name = document.createElement("strong");
    name.className = "characterCompareName";
    name.id = `characterCompareName${index}`;
    choice.append(active, name);
    const actions = document.createElement("span");
    const remove = compareButton("common:actions.remove", () => removeCompareColumn(index));
    remove.disabled = compareDocuments.length === 1;
    actions.append(
      compareButton("common:actions.open", () => { activateCompareColumn(index); openCompareCharacter(); }),
      compareButton("common:actions.save", () => { activateCompareColumn(index); quickSaveFile(); }),
      remove);
    column.append(choice, actions);
    header.appendChild(column);
  });
  if (compareDocuments.length < MAX_COMPARE_COLUMNS) {
    const add = compareButton("interface:add_character", addCompareColumn);
    add.className = "characterCompareAdd";
    header.appendChild(add);
  }
  return header;
}

// Headings show each character's folders and unsaved state; a cell is
// marked when no other column holds its value.
function updateCompareView() {
  if (!compareDocuments) return;
  const form = document.getElementById("form");
  const active = compareDocuments.indexOf(activeDocument);
  form.dataset.activeColumn = active;
  const characters = [];
  eachDocument(index => {
    characters.push(data);
    const column = form.querySelector(`.characterCompareColumn[data-column="${index}"]`);
    if (!column) return;
    const path = currentFilePath;
    const dirty = isCharacterDirty() ? " *" : "";
    window.toolkitI18n.bindText(column.querySelector(".characterCompareName"), () => columnLabel(path) + dirty);
    column.title = currentFilePath || "";
    column.classList.toggle("active", index === active);
    column.querySelector("input").checked = index === active;
  });
  for (const row of form.querySelectorAll(".characterCompareRow[data-path]")) {
    const keys = row.dataset.path.split(".");
    const values = characters.map(character => JSON.stringify(keys.reduce((owner, key) => owner?.[key], character)));
    for (const cell of row.querySelectorAll(":scope > [data-column]")) {
      const own = values[cell.dataset.column];
      cell.classList.toggle("characterCompareDiffers", values.length > 1 && values.filter(value => value === own).length === 1);
    }
  }
}

function activateCompareColumn(index) {
  const entry = compareDocuments?.[index];
  if (!entry || entry === activeDocument) return;
  commitTypedInput();
  useDocument(entry);
  showActiveCharacter();
  updateFilePathDisplay();
  updateCompareView();
  // After the click, so a dropdown in the new column opens at once.
  setTimeout(updateHeaderInfo);
}

// Asks about each given column with unsaved changes, showing it first.
async function confirmCompareColumns(entries, action) {
  const active = activeDocument;
  for (const entry of entries) {
    activateCompareColumn(compareDocuments.indexOf(entry));
    if (!await window.unsavedChanges.confirmEditor("character", action)) return false;
  }
  activateCompareColumn(compareDocuments.indexOf(active));
  return true;
}

async function setCompareView(enabled) {
  commitTypedInput();
  if (enabled && !compareDocuments) {
    Object.assign(activeDocument, characterState());
    compareDocuments = [activeDocument];
  } else if (!enabled && compareDocuments) {
    const others = compareDocuments.filter(entry => entry !== activeDocument);
    if (await confirmCompareColumns(others, trCharacter("character:leaving_the_compare_view"))) {
      compareDocuments = null;
      detachProjectUnlessShown();
    }
  }
  document.getElementById("characterCompareToggle").checked = Boolean(compareDocuments);
  render();
  updateFilePathDisplay();
}

async function addCompareColumn() {
  commitTypedInput();
  const previous = activeDocument;
  const entry = { data: JSON.parse(JSON.stringify(template)), currentFilePath: null, AIName: "",
    savedCharacterSnapshot: null, rejectedDrafts: new Map(), pluginSwitches: pluginsOn() };
  compareDocuments.push(entry);
  useDocument(entry);
  if (await openCompareCharacter()) return;
  compareDocuments.splice(compareDocuments.indexOf(entry), 1);
  useDocument(previous);
}

// Lists the characters of the UCP library; a file another column holds is
// disabled. Resolves to the chosen AI, "browse" or null.
function pickLibraryCharacter() {
  const dialog = document.getElementById("characterPickDialog");
  const filter = document.getElementById("characterPickFilter");
  const list = document.getElementById("characterPickList");
  const library = window.ucpLibrary?.getState?.().library;
  const ais = (library?.ais || []).filter(ai => ai.characterExists);
  let choice = null;
  const choose = value => { choice = value; dialog.close(); };
  const show = () => {
    const terms = filter.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const hits = ais.filter(ai => terms.every(term =>
      `${ai.id} ${ai.name} ${ai.plugin.displayName}`.toLowerCase().includes(term)));
    if (!hits.length) {
      const empty = document.createElement("div");
      empty.className = "castleMapEmpty";
      empty.textContent = trCharacter(!library ? "interface:no_installation_selected"
        : terms.length ? "library:no_ais_match_this_search" : "library:no_ais_match_this_view");
      return void list.replaceChildren(empty);
    }
    list.replaceChildren(...hits.map(ai => {
      const button = document.createElement("button");
      button.type = "button";
      button.disabled = Boolean(columnWithFile(ai.characterPath));
      const name = document.createElement("span");
      name.textContent = ai.id;
      const source = document.createElement("span");
      source.className = "castleMapSource";
      source.textContent = button.disabled ? trCharacter("interface:already_open") : ai.plugin.displayName;
      button.append(name, source);
      button.onclick = () => choose(ai);
      return button;
    }));
  };
  filter.value = "";
  filter.oninput = show;
  document.getElementById("characterPickBrowse").onclick = () => choose("browse");
  document.getElementById("characterPickCancel").onclick = () => dialog.close();
  show();
  return new Promise(resolve => {
    dialog.addEventListener("close", () => resolve(choice), { once: true });
    dialog.showModal();
  });
}

// Opens a library character, or a file chosen with Browse, into the active column.
async function openCompareCharacter() {
  const ai = await pickLibraryCharacter();
  if (ai === "browse") return loadFile();
  if (!ai) return false;
  commitTypedInput();
  if (!await window.unsavedChanges?.confirmEditor('character', trCharacter("character:opening_another_character_file"))) return false;
  try {
    const { character } = await window.electronAPI.loadUcpAiProject({
      gameRoot: window.ucpLibrary.getState().gameRoot, aiRoot: ai.rootPath, castleFile: null });
    if (!loadFromContent(character.content, character.path)) return false;
  } catch (err) {
    alert(trCharacter('details:open_character_error', { error: err.message }));
    console.error(err);
    return false;
  }
  updateHeaderInfo();
  return true;
}

async function removeCompareColumn(index) {
  activateCompareColumn(index);
  if (!await window.unsavedChanges.confirmEditor("character", trCharacter("character:removing_this_column"))) return;
  compareDocuments.splice(index, 1);
  useDocument(compareDocuments[Math.min(index, compareDocuments.length - 1)]);
  detachProjectUnlessShown();
  showActiveCharacter();
  render();
  updateFilePathDisplay();
}

function expandAll() {
  document.querySelectorAll("#form details").forEach(d => {
    d.open = true;
  });
}

function collapseAll() {
  document.querySelectorAll("#form details").forEach(d => {
    d.open = false;
  });
}

function pluginPreferenceKey(plugin, path) {
  return path ? `character-${plugin}-plugin:` + normalizedPath(path) : null;
}

function normalizedPath(path) {
  return String(path).replace(/\\/g, "/").toLowerCase();
}

function loadPluginPreference(plugin, path) {
  const key = pluginPreferenceKey(plugin, path);
  try { return !key || window.localStorage.getItem(key) !== "off"; }
  catch { return true; }
}

function savePluginPreference(plugin, path, enabled) {
  const key = pluginPreferenceKey(plugin, path);
  if (key) try { window.localStorage.setItem(key, enabled ? "on" : "off"); } catch {}
}

// Loads into `options.target`, by default the active character; refuses
// when that character is gone or another column holds the file.
function loadFromContent(content, path, options = {}) {
  const { target = activeDocument } = options;
  if ((compareDocuments ? !compareDocuments.includes(target) : target !== activeDocument)
    || openInOtherColumn(path, target)) return false;
  activateCompareColumn(compareDocuments?.indexOf(target));
  followCastlePopulation = true;
  replaceActiveDocument();
  data = JSON.parse(content);
  upgradeAicFields(data.aic);
  hasCharacterDocument = true;
  rejectedDrafts.clear();
  pluginSwitches = { ...pluginSwitches, toggleTroops: loadPluginPreference("troop", path),
    toggleTactics: Object.keys(data.aic || {}).some(isAicTacticsField) };

  const unknownKeys = findUnknownKeys(activeTemplate, data);
  if (unknownKeys.length > 0) {
    alert(trCharacter("character:unknown_parameters_found") + unknownKeys.join("\n"));
  }

  data = renameKeysPreserveOrder(data);
  data = applyTemplateOrder(activeTemplate, data);

  mergeDefaults(data, activeTemplate);

  currentFilePath = path || null;

  if (!options.projectManaged) detachProjectUnlessShown();

  const parts = String(currentFilePath || '').split(/[\\/]/);
  AIName = parts[parts.length - 2] || "";

  showActiveCharacter();

render();
markCharacterSaved();
return true;
}

async function loadFile() {
  commitTypedInput();
  if (!await window.unsavedChanges?.confirmEditor('character', trCharacter("character:opening_another_character_file"))) return false;
  const result = await window.electronAPI.openFile();
  if (!result) return false;

  const { content, path } = result;
  if (openInOtherColumn(path)) return false;

  try {
    JSON.parse(content);
    const disposition = await window.ucpLibrary?.chooseDocumentDisposition?.('character', 'open') || 'separate';
    if (disposition === 'cancel') return false;
    if (disposition === 'project') {
      const added = await window.ucpLibrary.addCharacterDocument(content);
      if (!added) return false;
      loadFromContent(content, added.path, { projectManaged: true });
    } else {
      loadFromContent(content, path);
    }
  } catch (err) {
    alert(trCharacter('details:open_character_error', { error: err.message }));
    console.error(err);
    return false;
  }
  updateHeaderInfo();
  return true;
}

async function newCharacterFile() {
  if (!isInitialized) return false;
  commitTypedInput();
  if (!await window.unsavedChanges?.confirmEditor('character', trCharacter("character:creating_a_new_character"))) return false;
  const disposition = await window.ucpLibrary?.chooseDocumentDisposition?.('character', 'new') || 'separate';
  if (disposition === 'cancel') return false;
  let projectPath = null;
  if (disposition === 'project') {
    const added = await window.ucpLibrary.addCharacterDocument(JSON.stringify(omitInheritedTroopFields(JSON.parse(JSON.stringify(template))), null, 2));
    if (!added) return false;
    projectPath = added.path;
  }
  // Compare columns share one section layout, so a new column takes the current template.
  if (!compareDocuments) {
    activeTemplate = template;
    activeGroupBreaks = groupBreaks;
    activeSections = sections;
    setActiveTemplateButton('standard');
  }
  replaceActiveDocument();
  data = applyTemplateOrder(activeTemplate, JSON.parse(JSON.stringify(template)));
  hasCharacterDocument = true;
  rejectedDrafts.clear();
  currentFilePath = projectPath;
  followCastlePopulation = true;
  AIName = projectPath ? projectPath.split(/[\\/]/).slice(-2, -1)[0] || '' : '';
  searchQuery = '';
  document.getElementById('search').value = '';
  pluginSwitches = pluginsOn();
  showActiveCharacter();
  if (disposition !== 'project') detachProjectUnlessShown();
  render();
  markCharacterSaved();
  window.appWorkspace?.setStatus(() => projectPath ? trCharacter("character:new_character_added_to_the_loaded_ai") : trCharacter("character:new_character"));
  return true;
}

function renameKeysPreserveOrder(obj) {
  if (!obj || typeof obj !== "object") return obj;

  const newObj = {};

  for (const key of Object.keys(obj)) {
    let newKey = legacyKeyMap[key] || key;

    let value = obj[key];

    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      value = renameKeysPreserveOrder(value);
    }

    if (!(newKey in newObj)) {
      newObj[newKey] = value;
    }
  }

  return newObj;
}

function applyTemplateOrder(activeTemplate, data) {
  if (typeof activeTemplate !== "object" || activeTemplate === null) {
    return data;
  }

  const result = {};

  for (const key of Object.keys(activeTemplate)) {
    if (data && key in data) {
      if (
        typeof activeTemplate[key] === "object" &&
        activeTemplate[key] !== null
      ) {
        result[key] = applyTemplateOrder(activeTemplate[key], data[key]);
      } else {
        result[key] = data[key];
      }
    } else {
      result[key] = JSON.parse(JSON.stringify(activeTemplate[key]));
    }
  }

  for (const key of Object.keys(data || {})) {
    if (!(key in result)) {
      result[key] = data[key];
    }
  }

  return result;
}

function findUnknownKeys(activeTemplate, data, path = "") {
  let unknown = [];

  if (!data || typeof data !== "object") return unknown;

  for (const key of Object.keys(data)) {
    const currentPath = path ? `${path}.${key}` : key;
    if (isOptionalCharacterPath(currentPath, key)) continue;

    const isInTemplate = activeTemplate && key in activeTemplate;
    const isLegacyKey = key in legacyKeyMap;

    if (!isInTemplate && !isLegacyKey) {
      unknown.push(currentPath);
    }

    if (
      typeof data[key] === "object" &&
      data[key] !== null
    ) {
      const subTemplate = activeTemplate ? activeTemplate[key] : undefined;
      unknown.push(...findUnknownKeys(subTemplate, data[key], currentPath));
    }
  }

  return unknown;
}

const targetChoices = ["Inherit", "FewestTroops", "LowestCombatPower", "LowestPopulation", "LastAggressor", "Random"];
const tacticsTargets = targetChoices.slice(1);
// The game's group capacities.
const groupCountLimits = { AttUnitBackupGroupsCount: 3, AttUnitSiegeDefGroupsCount: 2, AttMainGroupsCount: 8 };
const raidFocusCategories = ["Food", "Industry", "HighValue"];
const provocationDefaults = { ThreatPower: 100, CombatTicks: 200, LossPower: 100, WindowTicks: 800 };
const integerInRange = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);

function validProvocationRules(value) {
  const rules = isRecord(value) ? withoutNulls(value) : value;
  return isRecord(rules) && Object.keys(rules).length === 4
    && integerInRange(rules.ThreatPower, 1, 100000) && integerInRange(rules.LossPower, 1, 100000)
    && integerInRange(rules.WindowTicks, 32, 9600) && rules.WindowTicks % 32 === 0
    && integerInRange(rules.CombatTicks, 1, rules.WindowTicks);
}

// The game's JSON reader drops null members and reads {} and [] as the same
// empty table.
const withoutNulls = record => Object.fromEntries(Object.entries(record).filter(([, item]) => item !== null));
const isEmptyTable = value => value !== null && typeof value === "object" && Object.keys(withoutNulls(value)).length === 0;

function validTargetPolicy(policy) {
  if (typeof policy === "string") return policy === "InheritPerAttack" || targetChoices.includes(policy);
  const value = isRecord(policy) ? withoutNulls(policy) : policy;
  return isRecord(value) && targetChoices.includes(value.Choice)
    && Object.keys(value).every(key => ["Choice", "UntilDefeated", "Provocation"].includes(key))
    && (value.UntilDefeated == null || typeof value.UntilDefeated === "boolean")
    && (value.Provocation == null || value.Choice === "LastAggressor"
      && isRecord(value.Provocation) && validProvocationRules({ ...provocationDefaults, ...withoutNulls(value.Provocation) }));
}

const recruitRoles = ["Defense", "Raid", "Attack", "Sortie"];
const recruitFacts = ["HomeUnderThreat", "AttackActive", "DefenseIncomplete", "EquipmentSurplus"];
const recruitStrengths = ["Default", "Weak", "Strong"];

function validRecruitConditions(value) {
  if (isEmptyTable(value)) return true;
  return Array.isArray(value) && value.length <= 8 && value.map(row => isRecord(row) ? withoutNulls(row) : row).every(row =>
    isRecord(row) && Object.keys(row).length === 5 && isRecord(row.When)
    && Object.entries(withoutNulls(row.When)).every(([key, fact]) => key === "Strength"
      ? recruitStrengths.includes(fact) : recruitFacts.includes(key) && typeof fact === "boolean")
    && recruitRoles.every(key => integerInRange(row[key], 0, 100))
    && recruitRoles.reduce((total, key) => total + row[key], 0) === 100);
}

// The choices that make AIC Tactics read other fields (its config/raids.lua,
// recruitment.lua, targets.lua and personality.lua).
const raidPolicy = aic => aic.RaidTargetPolicy ?? "Native";
const recruitSorties = recruitStrengths.map(strength => `RecruitProbSortie${strength}`);
// A sortie share above 0 without a policy asks for Weighted roles.
const recruitWeighted = aic => aic.RecruitPolicy === "WeightedRoles"
  || aic.RecruitPolicy == null && recruitSorties.some(key => aic[key] != null && aic[key] !== 0);
const attackTargetChoice = aic => isRecord(aic.AttackTargetPolicy) ? aic.AttackTargetPolicy.Choice : aic.AttackTargetPolicy ?? "Inherit";
const commitmentInTargetPolicy = aic => attackTargetChoice(aic) === "InheritPerAttack"
  || isRecord(aic.AttackTargetPolicy) && aic.AttackTargetPolicy.UntilDefeated === true;
const targetCommitments = ["Default", "PerAttack", "UntilDefeated"];

// TargetChoice, AttackTargetPolicy and AttackTargetCommitment as one target
// and how long it is kept (AIC Tactics config/targets.lua): `keep` is
// SwitchDuringAttack, PerAttack or UntilDefeated. Null when the fields hold a
// value or combination that only their own rows can show.
function targetState(aic) {
  const policy = aic.AttackTargetPolicy ?? "Inherit";
  const commitment = aic.AttackTargetCommitment ?? "Default";
  const record = isRecord(policy) ? withoutNulls(policy) : null;
  if (record) {
    const { Provocation, ...rest } = record;
    if (!validTargetPolicy(rest) || Provocation != null && !(isRecord(Provocation) && subvalueShapeKnown(policyProvocation, Provocation))) return null;
  } else if (!validTargetPolicy(policy)) return null;
  if (!targetCommitments.includes(commitment)) return null;
  const choice = record ? record.Choice : policy === "InheritPerAttack" ? "Inherit" : policy;
  const embedded = record?.UntilDefeated === true ? "UntilDefeated" : policy === "InheritPerAttack" ? "PerAttack" : null;
  if (embedded && commitment !== "Default") return null;
  const keep = embedded ?? (commitment !== "Default" ? commitment : choice === "Inherit" ? "SwitchDuringAttack" : "PerAttack");
  return { target: choice === "Inherit" ? aic.TargetChoice : choice, keep };
}

// Writes a target and keep as targetState reads them, with the duration in
// AttackTargetPolicy. A Provocation record stays while the target is
// LastAggressor.
function writeTargetPolicy(aic, target, keep) {
  const choice = tacticsTargets.includes(target) ? target : "Inherit";
  const provocation = choice === "LastAggressor" && isRecord(aic.AttackTargetPolicy) ? aic.AttackTargetPolicy.Provocation : null;
  if (choice === "Inherit") aic.TargetChoice = target;
  const policy = keep === "UntilDefeated" || provocation != null
    ? { Choice: choice, ...(keep === "UntilDefeated" && { UntilDefeated: true }), ...(provocation != null && { Provocation: provocation }) }
    : choice !== "Inherit" ? choice : keep === "PerAttack" ? "InheritPerAttack" : undefined;
  if (policy === undefined) delete aic.AttackTargetPolicy;
  else aic.AttackTargetPolicy = policy;
  if (aic.AttackTargetCommitment != null && aic.AttackTargetCommitment !== "Default") delete aic.AttackTargetCommitment;
}

const provocationRulesUsed = aic => aic.AttackActivation === "AfterProvocation" || attackTargetChoice(aic) === "LastAggressor"
  || recruitWeighted(aic) && Array.isArray(aic.RecruitConditions)
    && aic.RecruitConditions.some(row => typeof row?.When?.HomeUnderThreat === "boolean");

function validRaidFocus(value) {
  if (typeof value === "string") return value === "Any" || raidFocusCategories.includes(value);
  if (isEmptyTable(value)) return true;
  if (!isRecord(value) || !Object.keys(withoutNulls(value)).every(key => raidFocusCategories.includes(key))) return false;
  const weights = Object.values(withoutNulls(value));
  return weights.every(weight => integerInRange(weight, 0, 100)) && weights.reduce((total, weight) => total + weight, 0) <= 100;
}

// Optional fields are displayed beside a stock field and stay out of the
// templates so that an absent override stays absent in new and loaded AIs.
// `vanilla` marks the game's value; `moduleSetting` fields fall back to the
// installed module's setting when absent, `launcher` fields to the module's
// launcher option, the others to the game's behaviour.
// Object and list values are edited through `parts` (a record) and `item`
// (a list of records); a part with `optional` is added from the "+" menu.
// With `list`, the `parts` are checkboxes and the value lists the ticked keys.
// `absent` is what the reader takes for a missing key: the field shows it, marked
// as the default, and entering it or nothing removes the key.
// `shownWhen(record)` tells whether the reader uses the field in the record
// holding it. An unused field is shown only while the file holds a value, and
// a change that turns it off removes its value. `uses` says what shownWhen
// reads, for the notice of a field shown while unused (see usedWhen).
// `topic` marks an AIC Tactics field with behaviour of its own: it is shown in
// the AIC Tactics section under that topic. AIC Tactics fields without one
// change how their stock field is read and stay beside it.
// `folded` fields are shown through the Target row while targetState reads
// them.
// `readout(number)` is a line below a number field that says what the number
// in its range means.
// `fallback` names the stock field an empty value uses; its value is the placeholder.
const tacticsTopics = ["Recruitment", "Raids", "Attacks", "Sieges", "Patrols", "LordHunt", "Allies"];
const provocationParts = optional => Object.entries(provocationDefaults).map(([key, initial]) => ({
  key, name: `ProvocationRules_${key}`, min: key === "WindowTicks" ? 32 : 1, max: key.endsWith("Power") ? 100000 : 9600, initial, optional
}));
// A field used while `field` of its record holds one of `is`, or none of
// `not`; a missing `field` counts as `absent`. `test` replaces that check when
// more decides it, and without `is` or `not` the notice names only the field.
// `name` labels `field` when it differs from the key.
const usedWhen = (field, { is, not, absent, test, name = field }) => ({
  uses: { name, is, not },
  shownWhen: test ?? (owner => is ? is.includes(owner[field] ?? absent) : !not.includes(owner[field] ?? absent))
});
const policyProvocation = { key: "Provocation", name: "AttackTargetPolicy_Provocation", initial: {}, optional: true,
  ...usedWhen("Choice", { is: ["LastAggressor"], name: "AttackTargetPolicy_Choice" }),
  hint: "character:uses_provocation_rules", parts: provocationParts(true) };
// A missing value of these fields takes the launcher's option. AIC Tactics
// options hidden in the launcher keep their default, given as `absent`.
const launcherSetting = { launcher: true };
const unlessOff = (key, off) => usedWhen(key, { not: [off] });
const patrolGroups = unlessOff("AICTactics_PatrolMode", "Vanilla");
const siegeScreen = unlessOff("AICTactics_SiegeScreen", "Native");
const lordHunt = unlessOff("AICTactics_LordHuntRetarget", false);
const allyRelief = unlessOff("AICTactics_AllyRelief", false);
const allyGoods = unlessOff("AICTactics_AllyGoods", false);
const reliefEnds = ["Threatened", "WaveReady", "AllyCalm"];
const weightedRoles = usedWhen("RecruitPolicy", { is: ["WeightedRoles"], test: recruitWeighted });
const raidRule = usedWhen("RaidTargetPolicy", { not: ["Native"], absent: "Native" });
const storageMaximums = (goods, fallback) => Object.fromEntries(goods.map(good =>
  [`AICTactics_Max${good}`, { after: fallback, fallback, min: 0, max: 2147483647 }]));
const optionalCharacterFields = {
  BuildingRepairInterval: { after: "BuildInterval", min: 1, max: 53687091 },
  BuildingRepairMinimumGold: { after: "BuildInterval", min: 0, max: 2147483647 },
  ...storageMaximums(["Hops", "Iron", "Pitch"], "MaxResourceOther"),
  ...storageMaximums(["Bows", "Crossbows", "Spears", "Pikes", "Maces", "Swords", "LeatherArmor", "MetalArmor"], "MaxEquipment"),
  RecruitPolicy: { after: "RecruitProbAttackStrong", values: ["Native", "WeightedRoles"], vanilla: "Native" },
  RecruitProbSortieDefault: { after: "RecruitProbAttackStrong", min: 0, max: 100, vanilla: 0, ...weightedRoles },
  RecruitProbSortieWeak: { after: "RecruitProbAttackStrong", min: 0, max: 100, vanilla: 0, ...weightedRoles },
  RecruitProbSortieStrong: { after: "RecruitProbAttackStrong", min: 0, max: 100, vanilla: 0, ...weightedRoles },
  RecruitConditions: {
    after: "RecruitProbAttackStrong", validate: validRecruitConditions, record: "character:custom", initial: [], ...weightedRoles,
    item: {
      max: 8, entry: "character:condition_entry", hint: "character:no_conditions",
      initial: { When: {}, Defense: 25, Raid: 25, Attack: 25, Sortie: 25 },
      parts: [
        { key: "When", name: "RecruitConditions_When", hint: "character:matches_always", parts: [
          { key: "Strength", name: "RecruitConditions_Strength", values: recruitStrengths, initial: "Default", optional: true },
          ...recruitFacts.map(key => ({ key, name: `RecruitConditions_${key}`, bool: true, initial: true, optional: true }))
        ] },
        ...recruitRoles.map(key => ({ key, name: `RecruitConditions_${key}`, min: 0, max: 100 }))
      ]
    }
  },
  DefRecruitComposition: { after: "DefUnit8", values: ["Native", "PreserveSlots"], vanilla: "Native", ...weightedRoles },
  RecruitInitialDefenseMonths: { topic: "Recruitment", after: "RecruitProbAttackStrong", min: 0, max: 30, keywords: ["Native"], vanilla: "Native", ...weightedRoles },
  RaidTargetPolicy: { topic: "Raids", after: "RaidUnitsBase", values: ["Native", "NearestReachable", "Opportunistic", "RandomNearby"], vanilla: "Native" },
  RaidGroupCount: { topic: "Raids", after: "RaidUnitsBase", min: 1, max: 4, absent: 1, ...raidRule },
  RaidMinGroupSize: { topic: "Raids", after: "RaidUnitsBase", min: 1, max: 256, absent: 4, ...raidRule },
  // `rest` shows what the percentages leave to any building.
  RaidFocus: {
    topic: "Raids", after: "RaidUnitsBase", values: ["Any", ...raidFocusCategories], absent: "Any", validate: validRaidFocus,
    ...usedWhen("RaidTargetPolicy", { not: ["Native", "NearestReachable"], absent: "Native" }),
    record: "character:percentages", initial: Object.fromEntries(raidFocusCategories.map(key => [key, 0])), rest: "RaidFocus_Rest",
    parts: raidFocusCategories.map(key => ({ key, name: `RaidFocus_${key}`, min: 0, max: 100, initial: 0, optional: true }))
  },
  RaidRiskTolerance: { topic: "Raids", after: "RaidUnitsBase", values: ["Low", "Medium", "High"], absent: "Medium", ...raidRule },
  RaidEnemyScope: { topic: "Raids", after: "RaidUnitsBase", values: ["PrimeTarget", "AnyEnemy"], absent: "PrimeTarget", ...raidRule },
  // Missing, it follows the advanced siege fields; false rejects them.
  SafeSiegePlacement: { topic: "Sieges", after: "SiegeEngine8", values: [true, false], vanilla: false, moduleSetting: true },
  ActualSiegeResourcePayment: { topic: "Sieges", after: "SiegeEngine8", values: [true, false], vanilla: false, absent: false },
  CoordinatedSiegeHarassment: { topic: "Sieges", after: "SiegeEngine8", values: [true, false], vanilla: false, absent: false },
  SiegeHarassMinEngines: { topic: "Sieges", after: "SiegeEngine8", min: 0, max: 20, absent: 3 },
  LargerSiegeForces: { after: "SiegeEngine8", values: [true, false], vanilla: false, absent: false },
  AICTactics_SiegeTowerCrew: { topic: "Sieges", after: "SiegeEngine8", values: [true, false], vanilla: false, ...launcherSetting },
  // Of every 6 + N wall assault targets, 4 are walls, 2 towers or gatehouses and N buildings.
  AICTactics_BuildingParts: { topic: "Sieges", after: "SiegeEngine8", min: 0, max: 100, ...launcherSetting,
    readout: n => {
      const [buildings, walls, towers] = sharesOf100([n, 4, 2]);
      return trCharacter("character:building_parts_shares", { buildings, walls, towers });
    } },
  // It keeps the building share after a breach, so it sits under it.
  AICTactics_LordHuntBreachBuildings: { topic: "Sieges", after: "SiegeEngine8", values: [true, false], absent: false },
  ImprovedSiegeEngines_AILogic: { after: "SiegeEngine8", values: [true, false], vanilla: false, absent: true },
  ImprovedSiegeEngines_DefensiveCrews: {
    after: "DefSiegeEngineBuildDelay", values: [true, false], vanilla: false, absent: true,
    ...unlessOff("ImprovedSiegeEngines_AILogic", false)
  },
  AICTactics_PatrolMode: {
    topic: "Patrols", after: "AttUnitPatrolGroupsCount", values: ["Vanilla", "Spread", "Routes"],
    labels: ["PatrolVanilla", "PatrolSpread", "PatrolRoutes"], vanilla: "Vanilla", ...launcherSetting
  },
  AICTactics_PatrolExtraGroups: { topic: "Patrols", after: "AttUnitPatrolGroupsCount", min: 0, max: 6, absent: 0, ...patrolGroups },
  AICTactics_PatrolMinSize: { topic: "Patrols", after: "AttUnitPatrolGroupsCount", min: 1, max: 2147483646, absent: 4, ...patrolGroups },
  AICTactics_PatrolRadius: { topic: "Patrols", after: "AttUnitPatrolGroupsCount", min: 4, max: 100, vanilla: 12, absent: 12, ...patrolGroups },
  AICTactics_SiegeScreen: { topic: "Sieges", after: "AttUnitSiegeDefGroupsCount", values: ["Native", "EngineApproach"], vanilla: "Native", ...launcherSetting },
  AICTactics_SiegeScreenForward: { topic: "Sieges", after: "AttUnitSiegeDefGroupsCount", min: 0, max: 10, absent: 4, ...siegeScreen },
  AICTactics_SiegeScreenExtraGroups: { topic: "Sieges", after: "AttUnitSiegeDefGroupsCount", min: 0, max: 6, absent: 0, ...siegeScreen },
  AttackPreparation: { topic: "Attacks", after: "AttMainGroupsCount", values: ["Native", "DuringAttack"], vanilla: "Native" },
  AICTactics_CrossFords: { topic: "Attacks", after: "AttMainGroupsCount", values: [true, false], vanilla: false, moduleSetting: true },
  AICTactics_DefenceDistances: { topic: "Attacks", after: "AttMainGroupsCount", values: [true, false], vanilla: false, moduleSetting: true },
  AttackTargetPolicy: {
    after: "TargetChoice", values: ["Inherit", "InheritPerAttack", ...tacticsTargets], vanilla: "Inherit", folded: true,
    validate: validTargetPolicy, record: "character:combined_rule", initial: { Choice: "Inherit" },
    parts: [
      { key: "Choice", name: "AttackTargetPolicy_Choice", values: targetChoices, meanings: "AttackTargetPolicy" },
      { key: "UntilDefeated", name: "AttackTargetPolicy_UntilDefeated", bool: true, initial: true, optional: true },
      policyProvocation
    ]
  },
  AttackTargetCommitment: {
    after: "TargetChoice", values: targetCommitments, vanilla: "Default", folded: true,
    ...usedWhen("AttackTargetPolicy", { test: aic => !commitmentInTargetPolicy(aic) })
  },
  AttackActivation: { topic: "Attacks", after: "TargetChoice", values: ["Immediate", "AfterProvocation"], vanilla: "Immediate" },
  ProvocationRules: {
    topic: "Attacks", after: "TargetChoice", validate: validProvocationRules, record: "character:custom",
    initial: provocationDefaults, parts: provocationParts(false),
    ...usedWhen("AttackActivation", {
      test: aic => provocationRulesUsed(aic) && !(isRecord(aic.AttackTargetPolicy) && aic.AttackTargetPolicy.Provocation != null)
    })
  },
  AICTactics_LordHuntRetarget: { topic: "LordHunt", after: "TargetChoice", values: [true, false], vanilla: false, ...launcherSetting },
  AICTactics_LordHuntSiege: { topic: "LordHunt", after: "TargetChoice", values: ["HidingCastle", "HomeCastle"], absent: "HidingCastle", ...lordHunt },
  AICTactics_LordHuntShare: { topic: "LordHunt", after: "TargetChoice", min: 0, max: 100, vanilla: 0, ...launcherSetting },
  AICTactics_LordHuntSplitShare: { topic: "LordHunt", after: "TargetChoice", min: 0, max: 100, absent: 50, ...lordHunt },
  AICTactics_AllyRelief: { topic: "Allies", after: "TargetChoice", values: [true, false], vanilla: false, ...launcherSetting },
  AICTactics_AllyGoods: { topic: "Allies", after: "TargetChoice", values: [true, false], vanilla: false, ...launcherSetting },
  AICTactics_AllyGoldKeep: { topic: "Allies", after: "TargetChoice", min: 0, max: 100000, absent: 1000, ...allyGoods },
  AICTactics_AllyRecruitGoldBuffer: { topic: "Allies", after: "TargetChoice", min: 0, max: 100000, absent: 300, ...allyGoods },
  AICTactics_AllyGoldSharePercent: { topic: "Allies", after: "TargetChoice", min: 0, max: 100, absent: 25, ...allyGoods },
  AICTactics_AllyMonthlyGivePercent: { topic: "Allies", after: "TargetChoice", min: 0, max: 100, absent: 30, ...allyGoods },
  AICTactics_AllyArmySharePercent: { topic: "Allies", after: "TargetChoice", min: 0, max: 100, absent: 75, ...allyRelief },
  AICTactics_AllyReliefGates: { topic: "Allies", after: "TargetChoice", values: [true, false], vanilla: false, absent: false, ...allyRelief },
  AICTactics_AllyReliefKeep: { topic: "Allies", after: "TargetChoice", values: [true, false], vanilla: true, absent: false, ...allyRelief },
  AICTactics_AllyReliefMinMonths: { topic: "Allies", after: "TargetChoice", min: 0, max: 120, absent: 0, ...allyRelief },
  AICTactics_AllyReliefMaxMonths: { topic: "Allies", after: "TargetChoice", min: 1, max: 120, absent: 12, ...allyRelief },
  AICTactics_AllyReliefEnds: {
    topic: "Allies", after: "TargetChoice", record: "character:custom", initial: reliefEnds, list: true, moduleSetting: true, ...allyRelief,
    validate: value => isEmptyTable(value)
      || Array.isArray(value) && new Set(value).size === value.length && value.every(item => reliefEnds.includes(item)),
    parts: reliefEnds.map(key => ({ key, name: `AICTactics_AllyReliefEnds_${key}`, bool: true }))
  },
  AICTactics_AllyReliefTopUp: { topic: "Allies", after: "TargetChoice", values: [true, false], absent: true, ...allyRelief },
  AICTactics_AllyReliefPauseMonths: { topic: "Allies", after: "TargetChoice", min: 0, max: 120, absent: 3, ...allyRelief },
  AIOxTethers_DisableInitialOxTether: { after: "TargetChoice", values: [0, 1], labels: ["False", "True"] },
  AIOxTethers_Logic: { after: "TargetChoice", values: [0, 1], labels: ["Native", "Dynamic"] },
  AIOxTethers_MaxOxTethers: { after: "TargetChoice", min: 0, max: Number.MAX_SAFE_INTEGER },
  AIOxTethers_DynamicMaxOxTethers: { after: "TargetChoice", min: 0, decimal: true },
  AIOxTethers_MinimumOxTethersPerQuarry: { after: "TargetChoice", min: 0, max: Number.MAX_SAFE_INTEGER },
  AIOxTethers_MaximumOxTethersPerQuarry: { after: "TargetChoice", min: 0, max: Number.MAX_SAFE_INTEGER },
  AIOxTethers_ThresholdStoneLoad: { after: "TargetChoice", min: 0, decimal: true },
  ...Object.fromEntries(["Macemen", "Spearmen", "Slingers", "Slaves"].map(unit => [
    `RunningUnits_${unit}`, { after: "TargetChoice", values: [0, 1, 2], labels: ["Native", "Run", "Walk"] }
  ])),
  Tunneler: { after: "Engineer", min: 0, max: 2499, absent: 0 }
};

// The AIC Tactics personality fields; the Plugins card switch covers them all.
const aicTacticsFields = new Set(["RecruitPolicy", "RecruitProbSortieDefault", "RecruitProbSortieWeak",
  "RecruitProbSortieStrong", "RecruitConditions", "DefRecruitComposition", "RecruitInitialDefenseMonths",
  "AttackTargetPolicy", "AttackTargetCommitment", "AttackActivation", "ProvocationRules", "AttackPreparation",
  "RaidTargetPolicy", "RaidGroupCount", "RaidMinGroupSize", "RaidFocus", "RaidRiskTolerance", "RaidEnemyScope",
  "SafeSiegePlacement", "ActualSiegeResourcePayment", "CoordinatedSiegeHarassment", "SiegeHarassMinEngines",
  "LargerSiegeForces"]);
// AIC Tactics fields the module no longer reads; dropped when a file loads.
const retiredAicFields = ["SiegeForceMax", "AICTactics_LordHuntSwitchPercent", "AICTactics_PatrolOrders",
  "AICTactics_PatrolFormation", "AICTactics_PatrolSpacing"];

// Brings the fields of older AIC Tactics versions to the current ones.
function upgradeAicFields(aic) {
  if (!aic) return;
  const orders = aic.AICTactics_PatrolOrders;
  if (aic.AICTactics_PatrolMode == null && orders != null) {
    aic.AICTactics_PatrolMode = orders !== "AllGroups" ? "Vanilla" : aic.AICTactics_PatrolFormation === "Routes" ? "Routes" : "Spread";
  }
  for (const key of retiredAicFields) delete aic[key];
}
const isAicTacticsField = key => key.startsWith("AICTactics_") || aicTacticsFields.has(key);
const tacticsTopic = ({ key, path }) => isOptionalCharacterPath(path, key) ? optionalCharacterFields[key].topic : undefined;

function isOptionalCharacterPath(path, key) {
  if (key === "Tunneler") return /^startTroops\.(normal|crusader|deathmatch)\.Tunneler$/.test(path);
  return path === `aic.${key}` && Object.hasOwn(optionalCharacterFields, key);
}

const optionalFieldShown = (spec, owner) => !spec.shownWhen || spec.shownWhen(owner) || owner[spec.key] != null;
// The "Show unavailable fields" switch: unused fields are shown too, greyed.
let showUnavailableFields = false;
const fieldsInUse = (specs, owner) => new Map(specs.filter(spec => spec.shownWhen).map(spec => [spec.key, spec.shownWhen(owner)]));

// After a change of `owner`: removes the values that are no longer used in
// `chosen` (the owner as the user chose it) and returns the keys whose use
// changed since `before`.
function clearUnusedFields(specs, owner, before, chosen = owner) {
  const turned = [...fieldsInUse(specs, chosen)].filter(([key, used]) => used !== before.get(key));
  for (const [key, used] of turned) if (!used) delete owner[key];
  return turned.map(([key]) => key);
}

const optionalCharacterSpecs = Object.entries(optionalCharacterFields).map(([key, field]) => ({ ...field, key }));

function placeOptionalCharacterFields(flat) {
  return flat.flatMap(row => {
    const prefix = row.path.slice(0, -row.key.length);
    const fields = optionalCharacterSpecs
      .filter(spec => spec.after === row.key && isOptionalCharacterPath(prefix + spec.key, spec.key)
        && (showUnavailableFields || optionalFieldShown(spec, row.parent)) && !(spec.folded && targetState(row.parent)))
      .map(spec => ({ key: spec.key, value: row.parent[spec.key], parent: row.parent, path: prefix + spec.key,
        unavailable: !optionalFieldShown(spec, row.parent) }));
    return [row, ...fields];
  });
}

// What a field shown while unused waits for, from its `uses`, in the
// current language.
function usedWhenNotice({ name, is, not }) {
  const field = characterFieldLabel(name);
  const values = is ?? not;
  if (!values) return trCharacter("character:used_depending", { field });
  const spec = optionalCharacterFields[name];
  const label = value => trCharacter(choiceLabel(spec?.values?.includes(value) ? spec : { values: [value] }, value), { defaultValue: String(value) });
  const value = new Intl.ListFormat(globalThis.toolkitI18n.engine.language, { type: "disjunction" }).format(values.map(label));
  return trCharacter(is ? "character:used_when" : "character:used_when_not", { field, value });
}

// An unused field: greyed and not editable, its notice shown on hover and
// keyboard focus.
function markUnavailable(row, uses) {
  row.classList.add("characterUnavailable");
  row.tabIndex = 0;
  for (const control of row.querySelectorAll("input, select, textarea, button")) control.disabled = true;
  const notice = document.createElement("p");
  notice.className = "characterSubvalueHint";
  globalThis.toolkitI18n.bindText(notice, () => usedWhenNotice(uses));
  row.appendChild(notice);
}

function optionalCharacterValueValid(field, value) {
  if (value == null || field.values?.includes(value) || field.keywords?.includes(value)) return true;
  if (field.validate) return field.validate(value);
  if (field.values) return false;
  if (field.decimal) return Number.isFinite(value) && value >= field.min;
  return integerInRange(value, field.min, field.max);
}

// The combinations AIC Tactics rejects when it reads a character (its
// config/recruitment.lua, raids.lua, targets.lua, siege.lua, army.lua and
// personality.lua). Each problem names the field it is shown at; `block`
// problems stop the save. Field and option names resolve when shown.
function aicTacticsProblems(aic) {
  const problems = [];
  const has = key => aic[key] != null;
  const add = (key, message, values = {}, block = true) => problems.push({ key, message, values, block });
  for (const key of Object.keys(aic)) {
    if (isAicTacticsField(key) && Object.hasOwn(optionalCharacterFields, key)
      && !optionalCharacterValueValid(optionalCharacterFields[key], aic[key])) add(key, "character:problem_invalid");
  }
  for (const key of rejectedDrafts.keys()) add(key, "character:problem_not_saved");

  const weighted = recruitWeighted(aic);
  if (weighted && !has("RecruitPolicy")) add("RecruitPolicy", "character:problem_implicit_weighted", {}, false);
  if (weighted) {
    for (const strength of recruitStrengths) {
      const shares = ["Def", "Raid", "Attack", "Sortie"].map(role => aic[`RecruitProb${role}${strength}`] ?? 0);
      const total = shares.reduce((sum, share) => sum + share, 0);
      if (!shares.every(share => integerInRange(share, 0, 100))) add(`RecruitProbSortie${strength}`, "character:problem_share_range");
      else if (total !== 100) add(`RecruitProbSortie${strength}`, "character:problem_total", { total });
    }
  } else {
    const nativeValues = { RecruitConditions: [], DefRecruitComposition: "Native", RecruitInitialDefenseMonths: "Native",
      ...Object.fromEntries(recruitSorties.map(key => [key, 0])) };
    for (const [key, native] of Object.entries(nativeValues)) {
      const value = aic[key];
      if (value != null && value !== native && !isEmptyTable(value)) {
        add(key, "character:problem_needs", { field: "RecruitPolicy", value: "options:WeightedRoles" });
      }
    }
  }

  const raids = raidPolicy(aic);
  if (raids === "Native") {
    for (const key of ["RaidGroupCount", "RaidMinGroupSize", "RaidFocus", "RaidRiskTolerance", "RaidEnemyScope"]) {
      if (has(key) && aic[key] !== optionalCharacterFields[key].absent) add(key, "character:problem_needs_other", { field: "RaidTargetPolicy", value: "options:Native" });
    }
  } else if (raids === "NearestReachable" && has("RaidFocus") && aic.RaidFocus !== "Any") {
    add("RaidFocus", "character:problem_needs_other", { field: "RaidTargetPolicy", value: "options:NearestReachable" });
  }

  const policy = aic.AttackTargetPolicy;
  const vanillaRules = rules => isRecord(rules) && Object.keys(withoutNulls(rules)).every(key => Object.hasOwn(provocationDefaults, key))
    && Object.entries(provocationDefaults).every(([key, number]) => rules[key] === number);
  if (isRecord(policy) && policy.Provocation != null && has("ProvocationRules") && !vanillaRules(aic.ProvocationRules)) {
    add("AttackTargetPolicy", "character:problem_conflict", { field: "ProvocationRules" });
  }
  if (commitmentInTargetPolicy(aic) && has("AttackTargetCommitment") && aic.AttackTargetCommitment !== "Default") {
    add("AttackTargetCommitment", "character:problem_conflict", { field: "AttackTargetPolicy" });
  }
  if (has("ProvocationRules") && !vanillaRules(aic.ProvocationRules) && !provocationRulesUsed(aic)) {
    add("ProvocationRules", "character:problem_provocation_unused");
  }

  if (aic.SafeSiegePlacement === false) {
    const needsSafe = ["ActualSiegeResourcePayment", "CoordinatedSiegeHarassment", "LargerSiegeForces"].find(key => aic[key] === true);
    if (needsSafe) add("SafeSiegePlacement", "character:problem_conflict", { field: needsSafe });
  }

  if (aic.AttackPreparation === "DuringAttack") {
    for (const [key, maximum] of Object.entries(groupCountLimits)) {
      if (!Number.isInteger(aic[key]) || aic[key] > maximum) add("AttackPreparation", "character:problem_group_capacity", { field: key, value: maximum });
    }
  }
  return problems;
}

function aicProblemText(problem) {
  const { field, value, total } = problem.values;
  return trCharacter(problem.message, {
    field: field ? characterFieldLabel(field) : undefined,
    value: typeof value === "string" ? trCharacter(value) : value,
    total
  });
}

// Shows each problem below its field.
function refreshAicProblems() {
  const form = document.getElementById("form");
  if (!form) return;
  form.querySelectorAll(".characterFieldProblem").forEach(node => node.remove());
  eachDocument(index => {
    if (!data?.aic) return;
    const cell = compareDocuments ? `[data-column="${index}"] > ` : "";
    const aic = data.aic;
    for (const problem of aicTacticsProblems(aic)) {
      const row = form.querySelector(`${cell}[data-optional-character-field="${problem.key}"]`)?.closest(".field");
      if (!row) continue;
      const text = document.createElement("p");
      text.className = "characterFieldProblem";
      if (!problem.block) text.classList.add("characterFieldNote");
      const message = document.createElement("span");
      globalThis.toolkitI18n.bindText(message, () => aicProblemText(problem));
      text.appendChild(message);
      if (problem.message === "character:problem_total" && problem.values.total > 0) {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.i18n = "character:scale_shares_to_100";
        button.textContent = trCharacter("character:scale_shares_to_100");
        button.onclick = () => scaleSharesTo100(aic, problem.key.slice("RecruitProbSortie".length));
        text.append(" ", button);
      }
      row.appendChild(text);
    }
  });
}

// `parts` scaled to total 100 in whole numbers: each rounded down, then the
// missing units one each to the largest remainders, ties in list order.
function sharesOf100(parts) {
  const total = parts.reduce((sum, part) => sum + part, 0);
  const scaled = parts.map(part => part * 100 / total);
  const shares = scaled.map(Math.floor);
  const order = parts.map((_, index) => index).sort((a, b) => (scaled[b] - shares[b]) - (scaled[a] - shares[a]) || a - b);
  const missing = 100 - shares.reduce((sum, share) => sum + share, 0);
  for (let i = 0; i < missing; i++) shares[order[i]]++;
  return shares;
}

// The four role shares at `strength`, scaled to total 100. An absent share
// that stays 0 stays absent.
function scaleSharesTo100(aic, strength) {
  commitTypedInput();
  const keys = ["Def", "Raid", "Attack", "Sortie"].map(role => `RecruitProb${role}${strength}`);
  const shares = sharesOf100(keys.map(key => aic[key] ?? 0));
  keys.forEach((key, index) => { if (aic[key] != null || shares[index] !== 0) aic[key] = shares[index]; });
  renderInPlace();
  updateHeaderInfo();
}

// Every write of the character (Save, Save as, Update My AI) passes here.
// A text field with typed, uncommitted input commits it. Writes, unsaved
// checks, column switches and replacing the character call this first.
function commitTypedInput() {
  const typed = uncommittedInput;
  uncommittedInput = null;
  if (typed?.isConnected) {
    typed.dispatchEvent(new Event("change", { bubbles: true }));
    typed.blur();
  }
}

function characterSaveAllowed() {
  commitTypedInput();
  const blocking = aicTacticsProblems(data?.aic || {}).filter(problem => problem.block);
  if (blocking.length === 0) return true;
  if (!pluginSwitches.toggleTactics) {
    document.getElementById("toggleTactics").checked = pluginSwitches.toggleTactics = true;
    render();
  }
  const fields = [...new Set(blocking.map(problem => characterFieldLabel(problem.key)))];
  alert(trCharacter("character:save_blocked", { fields: fields.join("\n") }));
  return false;
}

// Whether every key and value type of an object or list has a control.
function subvalueShapeKnown(spec, value) {
  if ((spec.item || spec.parts) && isEmptyTable(value)) return true;
  if (spec.list) return Array.isArray(value) && value.every(item => spec.parts.some(part => part.key === item));
  if (spec.item) return Array.isArray(value) && value.every(entry => subvalueShapeKnown(spec.item, entry));
  if (spec.parts) return isRecord(value) && Object.entries(value).every(([key, item]) => {
    const part = spec.parts.find(candidate => candidate.key === key);
    return item === null ? part === undefined || Boolean(part.optional) : part !== undefined && subvalueShapeKnown(part, item);
  });
  if (spec.bool) return typeof value === "boolean";
  if (spec.values) return value === null || typeof value !== "object";
  return typeof value === "number";
}

const copyValue = value => JSON.parse(JSON.stringify(value));

function choiceLabel(field, choice) {
  const index = field.values?.indexOf(choice) ?? -1;
  if (index === -1) return null;
  const label = field.labels?.[index] ?? (typeof choice === "boolean" ? (choice ? "True" : "False") : choice);
  return `options:${label}`;
}

// A dropdown over `choices`; `undefined` stands for an absent value, a
// non-listed value of the file stays selectable and is flagged.
function createChoiceSelect(field, choices, selected, emptyKey, recordKey) {
  const select = document.createElement("select");
  const all = choices.includes(selected) ? choices : [...choices, selected];
  for (const choice of all) {
    const option = new Option("", choice === undefined ? "" : typeof choice === "symbol" ? "record" : String(choice), false, Object.is(choice, selected));
    const key = choice === undefined ? emptyKey : typeof choice === "symbol" ? recordKey : choiceLabel(field, choice);
    const marker = choice === undefined ? null : Object.is(choice, field.vanilla) ? "character:vanilla_value"
      : Object.is(choice, field.absent) ? "character:default_value" : null;
    if (!key) option.textContent = trCharacter("character:unsupported_value") + String(choice);
    else if (marker) {
      globalThis.toolkitI18n.bindText(option, () => trCharacter(marker, { value: trCharacter(key) }));
    } else {
      option.textContent = trCharacter(key);
      option.dataset.i18n = key;
    }
    select.appendChild(option);
  }
  select.choices = all;
  return select;
}

function markInvalid(element, invalid) {
  if (invalid) element.setAttribute("aria-invalid", "true");
  else element.removeAttribute("aria-invalid");
}

function subvalueLabel(name) {
  const label = document.createElement("span");
  label.dataset.bidi = "text";
  label.textContent = characterFieldLabel(name);
  label.dataset.i18n = `fields:${name}`;
  return label;
}

function subvalueButton(text, i18n, onclick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "characterSubvalueButton";
  button.textContent = text;
  button.dataset.i18nAttrs = `title=${i18n};aria-label=${i18n}`;
  button.title = trCharacter(i18n);
  button.setAttribute("aria-label", button.title);
  button.onclick = onclick;
  return button;
}

function subvalueHint(key) {
  const hint = document.createElement("p");
  hint.className = "characterSubvalueHint";
  hint.textContent = trCharacter(key);
  hint.dataset.i18n = key;
  return hint;
}

// The share of 100 that the percentage parts of `body` leave, updated as
// they are typed.
function restRow(name, body) {
  const row = document.createElement("div");
  row.className = "field";
  const output = document.createElement("output");
  output.setAttribute("aria-label", characterFieldLabel(name));
  output.dataset.i18nAttrs = `aria-label=fields:${name}`;
  body.oninput = () => {
    const shares = [...body.querySelectorAll(":scope > .field > input[inputmode='numeric']")]
      .map(input => input.value.trim() === "" ? NaN : Number(input.value));
    const rest = 100 - shares.reduce((total, share) => total + share, 0);
    output.value = Number.isFinite(rest) ? String(rest) : "";
    markInvalid(output, !(rest >= 0));
    markInvalid(body, !(rest >= 0 && shares.every(share => integerInRange(share, 0, 100))));
  };
  row.append(subvalueLabel(name), output, document.createElement("span"));
  return row;
}

// One labelled control per part of `owner`, the record being edited.
function fillRecordBody(body, spec, owner, changed) {
  body.replaceChildren();
  const refill = () => fillRecordBody(body, spec, owner, changed);
  // A change that turns a part's use on or off shows or removes that part.
  let inUse = fieldsInUse(spec.parts, owner);
  const partChanged = () => {
    const turned = clearUnusedFields(spec.parts, owner, inUse);
    inUse = fieldsInUse(spec.parts, owner);
    changed();
    return turned.length > 0;
  };
  const present = spec.parts.filter(part => (!part.optional || owner[part.key] != null) && optionalFieldShown(part, owner));
  for (const part of present) body.appendChild(createSubvalueField(part, owner, () => partChanged() && refill(), part.optional && (() => {
    delete owner[part.key];
    partChanged();
    refill();
  })));
  const missing = spec.parts.filter(part => part.optional && owner[part.key] == null && optionalFieldShown(part, owner));
  if (spec.hint && present.length === 0) body.appendChild(subvalueHint(spec.hint));
  if (spec.rest) {
    body.appendChild(restRow(spec.rest, body));
    body.oninput();
  }
  const unavailable = showUnavailableFields ? spec.parts.filter(part => part.optional && !optionalFieldShown(part, owner)) : [];
  if (missing.length + unavailable.length === 0) return;
  const add = document.createElement("select");
  add.className = "characterSubvalueAdd";
  add.dataset.i18nAttrs = "aria-label=character:add_value";
  add.setAttribute("aria-label", trCharacter("character:add_value"));
  const placeholder = new Option("+ " + trCharacter("character:add_value"), "", true, true);
  globalThis.toolkitI18n.bindText(placeholder, () => "+ " + trCharacter("character:add_value"));
  add.appendChild(placeholder);
  for (const part of missing) {
    const option = new Option(characterFieldLabel(part.name), part.key);
    option.dataset.i18n = `fields:${part.name}`;
    add.appendChild(option);
  }
  for (const part of unavailable) {
    const option = new Option("", part.key);
    option.disabled = true;
    globalThis.toolkitI18n.bindText(option, () => `${characterFieldLabel(part.name)} – ${usedWhenNotice(part.uses)}`);
    add.appendChild(option);
  }
  add.onchange = () => {
    const part = missing.find(candidate => candidate.key === add.value);
    if (!part) return;
    owner[part.key] = copyValue(part.initial);
    partChanged();
    refill();
  };
  body.appendChild(add);
}

// List entries in file order, each with move and remove buttons.
function fillListBody(body, spec, list, changed) {
  body.replaceChildren();
  const refill = () => fillListBody(body, spec, list, changed);
  const move = (from, to) => {
    list.splice(to, 0, ...list.splice(from, 1));
    changed();
    refill();
  };
  if (list.length === 0) body.appendChild(subvalueHint(spec.hint));
  list.forEach((entry, index) => {
    const group = document.createElement("div");
    group.className = "characterSubvalues characterListEntry";
    const head = document.createElement("div");
    head.className = "characterListHead";
    const title = document.createElement("span");
    globalThis.toolkitI18n.bindText(title, () => trCharacter(spec.entry, { number: index + 1 }));
    const up = subvalueButton("↑", "character:move_up", () => move(index, index - 1));
    const down = subvalueButton("↓", "character:move_down", () => move(index, index + 1));
    up.disabled = index === 0;
    down.disabled = index === list.length - 1;
    head.append(title, up, down, subvalueButton("−", "character:remove_value", () => {
      list.splice(index, 1);
      changed();
      refill();
    }));
    const parts = document.createElement("div");
    parts.className = "characterSubvalues";
    fillRecordBody(parts, spec, entry, changed);
    group.append(head, parts);
    body.appendChild(group);
  });
  if (list.length < spec.max) body.appendChild(subvalueButton("+", "character:add_value", () => {
    list.push(copyValue(spec.initial));
    changed();
    refill();
  }));
}

function subvalueBody(spec, value, changed) {
  const body = document.createElement("div");
  body.className = "characterSubvalues";
  if (spec.item) fillListBody(body, spec.item, value, changed);
  else if (spec.list) {
    const ticked = Object.fromEntries(spec.parts.map(part => [part.key, value.includes(part.key)]));
    fillRecordBody(body, spec, ticked, () => {
      value.splice(0, value.length, ...spec.parts.filter(part => ticked[part.key]).map(part => part.key));
      changed();
    });
  } else fillRecordBody(body, spec, value, changed);
  return body;
}

function createSubvalueField(part, owner, changed, remove) {
  const row = document.createElement("div");
  row.className = "field";
  const label = subvalueLabel(part.name);
  label.title = part.key;
  row.appendChild(label);
  const value = owner[part.key];
  const set = next => {
    owner[part.key] = next;
    changed();
  };
  let control;
  if (part.parts || part.item) control = document.createElement("span");
  else if (part.bool) {
    control = document.createElement("input");
    control.type = "checkbox";
    control.checked = value === true;
    control.onchange = () => set(control.checked);
  } else if (part.values) {
    control = createChoiceSelect(part, part.values, value, null, null);
    control.onchange = () => set(control.choices[control.selectedIndex]);
  } else {
    control = document.createElement("input");
    control.type = "text";
    control.inputMode = "numeric";
    control.title = `${part.min}–${part.max}`;
    control.value = value ?? "";
    control.onchange = () => {
      const text = control.value.trim();
      const next = text === "" ? NaN : Number(text);
      markInvalid(control, !integerInRange(next, part.min, part.max));
      set(next);
    };
    markInvalid(control, !integerInRange(value, part.min, part.max));
  }
  control.setAttribute("aria-label", characterFieldLabel(part.name));
  control.dataset.i18nAttrs = `aria-label=fields:${part.name}`;
  const actions = document.createElement("span");
  actions.className = "characterSubvalueActions";
  appendCharacterHelp(actions, part.name, part);
  if (remove) actions.appendChild(subvalueButton("−", "character:remove_value", remove));
  row.append(control, actions);
  if (part.parts || part.item) row.appendChild(subvalueBody(part, value, changed));
  return row;
}

// The Target dropdown for `state` (targetState of `aic`), with Keep target,
// the fallback of Last attacker and a Provocation record below it.
function createTargetInput(aic, state) {
  const natives = optionPools[fieldPools.TargetChoice];
  const choices = [...natives, ...tacticsTargets];
  const input = createChoiceSelect({ values: choices }, choices, state.target, null, null);
  const write = (target, keep) => {
    const inUse = fieldsInUse(optionalCharacterSpecs, aic);
    writeTargetPolicy(aic, target, keep);
    clearUnusedFields(optionalCharacterSpecs, aic, inUse);
    rejectedDrafts.delete("AttackTargetPolicy");
    rejectedDrafts.delete("AttackTargetCommitment");
    renderInPlace();
  };
  input.onchange = () => {
    const target = input.choices[input.selectedIndex];
    write(target, state.keep === "SwitchDuringAttack" && tacticsTargets.includes(target) ? "PerAttack" : state.keep);
  };
  input.dataset.optionalCharacterField = "AttackTargetPolicy";
  const body = input.subvalues = document.createElement("div");
  body.className = "characterSubvalues";
  const keeps = [...(tacticsTargets.includes(state.target) ? [] : ["SwitchDuringAttack"]), "PerAttack", "UntilDefeated"];
  body.appendChild(createSubvalueField({ key: "keep", name: "KeepTarget", values: keeps }, state, () => write(state.target, state.keep)));
  if (state.target === "LastAggressor") {
    body.appendChild(createSubvalueField({ key: "TargetChoice", name: "TargetChoice_Fallback", values: natives }, aic, updateHeaderInfo));
  }
  const policy = aic.AttackTargetPolicy;
  if (isRecord(policy) && policy.Provocation != null) {
    body.appendChild(createSubvalueField(policyProvocation, policy, updateHeaderInfo, () => {
      delete policy.Provocation;
      renderInPlace();
    }));
  }
  return input;
}

function createOptionalCharacterInput(key, value, parent) {
  const field = optionalCharacterFields[key];
  const inherit = field.fallback ? `fields:${field.fallback}` : field.launcher ? "character:launcher_setting"
    : field.moduleSetting || !isAicTacticsField(key) ? "character:module_setting" : "common:state.vanilla";
  const compound = Boolean(field.parts || field.item);
  let body = null;
  const pending = rejectedDrafts.get(key);
  const commit = (next, shown = next) => {
    const valid = optionalCharacterValueValid(field, next);
    markInvalid(input, !valid);
    if (body) markInvalid(body, !valid);
    if (valid) rejectedDrafts.delete(key);
    else {
      rejectedDrafts.set(key, shown);
      return refreshAicProblems();
    }
    const inUse = fieldsInUse(optionalCharacterSpecs, parent);
    if (next === undefined) delete parent[key];
    else parent[key] = next;
    // Fields this choice turns on appear; the ones it turns off lose their
    // values. A choice saved as an absent key still counts as chosen, since
    // other fields can give an absent key another meaning.
    const chosen = next === undefined && shown !== undefined ? { ...parent, [key]: shown } : parent;
    const turned = clearUnusedFields(optionalCharacterSpecs, parent, inUse, chosen);
    for (const other of turned) if (parent[other] == null) rejectedDrafts.delete(other);
    if (turned.length) renderInPlace();
    else updateHeaderInfo();
  };
  const raw = compound && value !== null && typeof value === "object" && !subvalueShapeKnown(field, value);
  let input;

  if (field.values || (compound && !raw)) {
    const record = Symbol("record");
    const draftValue = compound && pending !== null && typeof pending === "object" ? pending : value;
    // The choice that an absent value means stands for both: `absent`, or the
    // game's value where no module setting applies.
    const absent = field.absent ?? (inherit === "common:state.vanilla" ? field.vanilla : undefined);
    const absentChoice = absent !== undefined && (field.values || []).some(choice => Object.is(choice, absent));
    const selected = compound && draftValue !== null && typeof draftValue === "object" ? record
      : value ?? (absentChoice ? absent : undefined);
    input = createChoiceSelect(field, [...(absentChoice ? [] : [undefined]), ...(field.values || []), ...(compound ? [record] : [])], selected, inherit, field.record);
    // The sub-values of an object or list value, below the dropdown.
    const showSubvalues = draft => {
      const next = draft === null ? document.createElement("div") : subvalueBody(field, draft, () => commit(copyValue(draft)));
      next.hidden = draft === null;
      input.subvalues?.replaceWith(next);
      input.subvalues = next;
      body = draft === null ? null : next;
    };
    const draftOf = current => isEmptyTable(current) ? (field.item || field.list ? [] : {}) : copyValue(current);
    if (compound) showSubvalues(selected === record ? draftOf(draftValue) : null);
    // Picking the shown choice again keeps the sub-values.
    let shownChoice = selected;
    input.onchange = () => {
      const choice = input.choices[input.selectedIndex];
      if (Object.is(choice, shownChoice)) return;
      shownChoice = choice;
      const draft = choice === record ? copyValue(field.initial) : null;
      if (compound) showSubvalues(draft);
      if (draft !== null) commit(copyValue(draft));
      else commit(absentChoice && Object.is(choice, absent) ? undefined : choice, choice);
    };
  } else {
    input = document.createElement(raw ? "textarea" : "input");
    if (field.fallback) {
      input.dataset.fallback = field.fallback;
      showFallback(input);
    } else if (field.absent === undefined) {
      input.placeholder = trCharacter(inherit);
      input.dataset.i18nAttrs = `placeholder=${inherit}`;
    }
    if (raw) {
      // Keys without a control stay editable as JSON and are flagged.
      input.rows = 3;
      input.dir = "ltr";
      input.value = pending ?? JSON.stringify(value, null, 2);
      input.onchange = () => {
        const text = input.value.trim();
        if (text === "") return commit(undefined);
        let next;
        try { next = JSON.parse(text); } catch { next = text; }
        commit(next, input.value);
      };
    } else {
      input.type = "text";
      input.inputMode = field.decimal ? "decimal" : field.keywords ? "text" : "numeric";
      input.title = field.max === undefined ? `≥ ${field.min}` : `${field.min}–${field.max}`;
      input.value = pending ?? value ?? field.absent ?? "";
      if (field.vanilla !== undefined) {
        // The game's value, offered in the input's suggestion list.
        const list = document.createElement("datalist");
        list.id = `optionalCharacterValues_${key}`;
        const option = new Option(String(field.vanilla), String(field.vanilla));
        option.label = trCharacter("common:state.vanilla");
        option.dataset.i18nAttrs = "label=common:state.vanilla";
        list.appendChild(option);
        input.setAttribute("list", list.id);
        input.subvalues = list;
      }
      if (field.readout) {
        const line = document.createElement("p");
        line.className = "characterSubvalueHint";
        const read = () => {
          const number = Number(input.value.trim());
          return input.value.trim() !== "" && integerInRange(number, field.min, field.max) ? field.readout(number) : "";
        };
        globalThis.toolkitI18n.bindText(line, read);
        input.addEventListener("input", () => { line.textContent = read(); });
        input.subvalues = line;
      }
      input.onchange = () => {
        const text = input.value.trim();
        const next = text === "" ? undefined : field.keywords?.includes(text) ? text : Number(text);
        if (next !== undefined && !Object.is(next, field.absent)) return commit(next, input.value);
        input.value = field.absent ?? "";
        commit(undefined);
      };
    }
  }
  input.dataset.optionalCharacterField = key;
  input.setAttribute("aria-label", characterFieldLabel(key));
  input.dataset.i18nAttrs = [input.dataset.i18nAttrs, `aria-label=fields:${key}`].filter(Boolean).join(";");
  const invalid = pending !== undefined || !optionalCharacterValueValid(field, value);
  markInvalid(input, raw || invalid);
  if (body) markInvalid(body, invalid);
  return input;
}

function omitInheritedTroopFields(output) {
  for (const key of Object.keys(output.aic || {})) {
    if (key.startsWith("AIVTroops_") && output.aic[key] === "") delete output.aic[key];
  }
  // AI Swapper starts a unit the file leaves out with 0.
  for (const units of Object.values(output.startTroops || {})) {
    for (const unit of Object.keys(units || {})) if (units[unit] === 0) delete units[unit];
  }
  return output;
}

// Which plugins' fields the active character's file keeps, by switch id; in
// compare view each character has its own.
const pluginsOn = () => ({ toggleOx: true, toggleRun: true, toggleTroops: true, toggleTactics: true });
let pluginSwitches = pluginsOn();

function prepareOutputData() {
  let output = JSON.parse(JSON.stringify(data));
  // One patrol group; AIC Tactics splits it into more.
  if (output.aic) output.aic.AttUnitPatrolGroupsCount = output.aic.AttUnitPatrolMax > 0 ? 1 : 0;

  if (!pluginSwitches.toggleOx) {
    Object.keys(output.aic).forEach(k => {
      if (k.startsWith("AIOx")) delete output.aic[k];
    });
  }

  if (!pluginSwitches.toggleRun) {
    Object.keys(output.aic).forEach(k => {
      if (k.startsWith("RunningUnits")) delete output.aic[k];
    });
  }

  if (!pluginSwitches.toggleTroops) {
    for (const key of Object.keys(output.aic || {})) if (key.startsWith("AIVTroops_")) delete output.aic[key];
  }
  return omitInheritedTroopFields(output);
}

function characterSnapshot() {
  return JSON.stringify(prepareOutputData());
}

function isCharacterDirty() {
  return savedCharacterSnapshot !== null && (rejectedDrafts.size > 0 || characterSnapshot() !== savedCharacterSnapshot);
}

// Records a write for the character that started it, which may no longer be
// the active one.
function markCharacterSaved(snapshot = characterSnapshot(), owner = activeDocument, path = currentFilePath) {
  if (owner === activeDocument) {
    currentFilePath = path;
    savedCharacterSnapshot = snapshot;
  } else Object.assign(owner, { currentFilePath: path, savedCharacterSnapshot: snapshot });
  savePluginPreference("troop", path, (owner === activeDocument ? pluginSwitches : owner.pluginSwitches).toggleTroops);
  updateFilePathDisplay();
  updateCompareView();
}

// The active character's output for a write that finishes later. `saved(path)`
// records it on that character, even if another one is active by then.
function characterWrite() {
  const owner = activeDocument, output = prepareOutputData(), path = currentFilePath;
  return { owner, content: JSON.stringify(output, null, 2),
    saved: (to = path) => {
      if (to === path && documentPath(owner) !== path) return;
      markCharacterSaved(JSON.stringify(output), owner, to);
    } };
}

async function writeCharacter(path, write = characterWrite()) {
  await window.electronAPI.quickSaveFile({ path, content: write.content });
  write.saved(path);
}

async function quickSaveFile() {
  if (!characterSaveAllowed()) return false;
  const btn = document.getElementById("saveBtn");
  const originalText = btn.textContent;

  if (!currentFilePath) {
    return saveFile();
  }
  if (openInOtherColumn(currentFilePath)) return false;


  btn.textContent = trCharacter("character:saving");
  btn.disabled = true;

  try {
    await writeCharacter(currentFilePath);
    btn.textContent = trCharacter("character:saved");

    setTimeout(() => {
      btn.textContent = originalText;
      btn.disabled = false;
    }, 1500);
    return true;

  } catch (e) {
    console.error(e);
    btn.textContent = trCharacter("character:error");
    setTimeout(() => {
      btn.textContent = originalText;
      btn.disabled = false;
    }, 2000);
    return false;
  }
}

async function saveFile() {
  if (!characterSaveAllowed()) return false;
  try {
    const write = characterWrite();
    const newPath = await window.electronAPI.pickSavePath();
    if (!newPath || openInOtherColumn(newPath, write.owner)) return false;
    await writeCharacter(newPath, write);
    return true;
  } catch (err) {
    alert(trCharacter('details:save_character_error', { error: err.message }));
    console.error(err);
    return false;
  }
}

function updateFilePathDisplay() {
  const el = document.getElementById("filePath");
  document.getElementById("saveBtn").disabled = false;
  document.getElementById("saveAsBtn").disabled = false;
  const dirtyMarker = isCharacterDirty() ? " *" : "";

  if (!currentFilePath) {
    window.toolkitI18n.bindText(el, () => trCharacter("character:no_file_loadedvalue", { dirtyMarker }));
    el.style.fontSize = "12px";
    return;
  }

  const parts = currentFilePath.split(/[\\/]/);
  const separator = currentFilePath.includes("\\") ? "\\" : "/";

  const lastParts = parts.length > 5 ? parts.slice(-5) : parts;
  const shortPath = parts.length > 5
    ? "..." + lastParts.join(separator)
    : currentFilePath;

  window.toolkitI18n.bindText(el, `${shortPath}${dirtyMarker}`, 'ltr');
  el.title = currentFilePath;
  el.style.fontSize = "12px";
}

function openNewWindow() {
  window.electronAPI.openNewWindow();
}

async function loadInWindow() {
  await window.electronAPI.loadFileInNewWindow();
}

window.electronAPI.onLoadFile(({ content, document, path, kind, source, sourceBytes }) => {
  if (kind === "aiv") {
    window.appWorkspace?.setActive("castle");
    window.castleEditor?.loadDocument(document, path, { source, sourceBytes });
    return;
  }

  if (!isInitialized) {
    pendingLoad = { content, path };
    return;
  }

  try {
    window.appWorkspace?.setActive("character");
    loadFromContent(content, path);
  } catch (err) {
    alert("Error while loading file:\n\n" + err.message);
    console.error(err);
  }
});

function toggleOxTethers() {
  document.getElementById("toggleOx").click();
  updateFilePathDisplay();
}

function toggleRunningUnits() {
  document.getElementById("toggleRun").click();
  updateFilePathDisplay();
}

function toggleSections() {
    const sections = document.querySelectorAll("#form details");
    const anyOpen = Array.from(sections).some(d => d.open);

    if (anyOpen) {
      collapseAll();
    } else {
      expandAll();
    }
  }

//for actual pop needed calc
document.getElementById("availablePopulation").addEventListener("input", () => {
    followCastlePopulation = false;
    updateHeaderInfo();
});

document.getElementById("availablePopulation").addEventListener("change", event => {
    setAvailablePopulation(event.currentTarget.value);
});

// An empty field with a stock fallback shows the value it uses.
function showFallback(input) {
  const value = data?.aic?.[input.dataset.fallback];
  input.placeholder = value == null ? trCharacter(`fields:${input.dataset.fallback}`) : String(value);
}

function updateHeaderInfo() {
    document.querySelectorAll("input[data-fallback]").forEach(showFallback);
    if (followCastlePopulation) {
      const provided = Number(getCastlePopulationSummary().provided) || 10;
      document.getElementById("availablePopulation").value = String(Math.max(10, provided));
    }

    document.getElementById("maxPopNeeded").textContent =
        calculateMaxPopNeeded();

    const stats = calculateActualPopNeeded();

    document.getElementById("actualPopNeeded").textContent =
        stats.population;

    document.getElementById("quarryCount").textContent =
        stats.quarries;

    document.getElementById("tetherCount").textContent =
        stats.oxTethers;

    document.getElementById("ironmineCount").textContent =
        stats.iron;

    document.getElementById("woodcutterCount").textContent =
        stats.wood;

    document.getElementById("pitchrigCount").textContent =
        stats.pitch;

    document.getElementById("farmCount").textContent =
        stats.farms;

    updateCharacterCastlePopulationInfo();
    refreshAicProblems();
    window.dispatchEvent(new CustomEvent("character-population-changed", {
      detail: {
        availablePopulation: getAvailablePopulationValue(),
        stats
      }
    }));
}

function calculateOxTethers(quarries, a) {
    if (!toggleOx.checked) return quarries;
    if (Number(a.AIOxTethers_Logic ?? 0) === 0) return Number(a.AIOxTethers_DisableInitialOxTether) === 1 ? 0 : quarries;
    return Math.min(
        quarries * Number(a.AIOxTethers_MaximumOxTethersPerQuarry ?? 3),
        quarries * Number(a.AIOxTethers_DynamicMaxOxTethers ?? 3),
        Number(a.AIOxTethers_MaxOxTethers ?? 100)
    );
}

function calculateMaxPopNeeded() {

    if (!data || !data.aic) return 0;

    const a = data.aic;

    const woodcutters = Math.max(Number(a.MaxWoodcutters) || 0, 1);
    const ironmines   = Math.max(Number(a.MaxIronmines) || 0, 1);
    const quarries    = Math.max(Number(a.MaxQuarries) || 0, 1);
    const farms       = Math.max(Number(a.MaxFarms) || 0, 1);
    const pitchrigs   = Math.max(Number(a.MaxPitchrigs) || 0, 1);

    const oxTethers = calculateOxTethers(quarries, a);

    return (
        quarries * 3 +
        ironmines * 2 +
        woodcutters +
        farms +
        pitchrigs +
        oxTethers
    );
}

function getQuarryLikeBuildings(pop, popPer, max) {

    pop     = Number(pop) || 0;
    popPer  = Math.max(Number(popPer) || 0, 1);
    max     = Math.max(Number(max) || 0, 1);

    const q = Math.floor(pop / popPer);

    if (q === 0)
        return 0;

    return Math.min(
        q + 1,
        max
    );
}

function getFarms(pop, popPer, max) {

    pop     = Number(pop) || 0;
    popPer  = Math.max(Number(popPer) || 0, 1);
    max     = Math.max(Number(max) || 0, 1);

    const q = Math.floor(pop / popPer);

    return Math.min(
        q + 1,
        max
    );
}

function getPitchRigs(pop, popPer, max) {

    pop     = Number(pop) || 0;
    popPer  = Math.max(Number(popPer) || 0, 1);
    max     = Math.max(Number(max) || 0, 1);

    const q = Math.floor(pop / popPer);

    return Math.min(
        q,
        max
    );
}

function calculateActualPopNeededAt(populationValue) {

    if (!data || !data.aic)
        return {
            quarries: 0,
            iron: 0,
            wood: 0,
            farms: 1,
            pitch: 0,
            oxTethers: 0,
            population: 1
        };

    const a = data.aic;
    const pop = Math.max(0, Number(populationValue) || 0);

    const quarries = getQuarryLikeBuildings(
        pop,
        a.PopulationPerQuarry,
        a.MaxQuarries
    );

    const iron = getQuarryLikeBuildings(
        pop,
        a.PopulationPerIronmine,
        a.MaxIronmines
    );

    const wood = getQuarryLikeBuildings(
        pop,
        a.PopulationPerWoodcutter,
        a.MaxWoodcutters
    );

    const farms = getFarms(
        pop,
        a.PopulationPerFarm,
        a.MaxFarms
    );

    const pitch = getPitchRigs(
        pop,
        a.PopulationPerPitchrig,
        a.MaxPitchrigs
    );

    const oxTethers = calculateOxTethers(quarries, a);

    const population =
        quarries * 3 +
        iron * 2 +
        wood +
        farms +
        pitch +
        oxTethers;

    return {
        quarries,
        iron,
        wood,
        farms,
        pitch,
        oxTethers,
        population
    };
}

function calculateActualPopNeeded() {
    return calculateActualPopNeededAt(getAvailablePopulationValue());
}

function getAvailablePopulationValue() {
    return Math.max(10, Number(document.getElementById("availablePopulation").value) || 10);
}

function getCastlePopulationSummary() {
    return window.castleEditor?.getPopulationSummary?.() || { provided: 0, required: 0, left: 0 };
}

function updateCharacterCastlePopulationInfo(summary = getCastlePopulationSummary()) {
    window.characterHelperPanels?.update(data?.aic || {}, summary, getAvailablePopulationValue());
    const provided = Number(summary?.provided) || 0;
    const left = Number(summary?.left) || 0;
    const castleRequired = Number(summary?.required) || 0;
    const availablePopulation = getAvailablePopulationValue();
    const characterNeeded = Number(calculateActualPopNeededAt(availablePopulation).population) || 0;
    const afterCastleAndCharacter = availablePopulation - castleRequired - characterNeeded;
    const providedEl = document.getElementById("castleProvidedForCharacter");
    const leftEl = document.getElementById("characterCastlePopulationLeft");
    const combinedLeftEl = document.getElementById("characterCastlePopulationAfterCharacter");
    if (providedEl) providedEl.textContent = String(provided);
    document.querySelector(".populationSourceRow").hidden = provided <= 0 || availablePopulation === provided;
    if (leftEl) {
      leftEl.textContent = String(left);
      leftEl.classList.toggle("populationNegative", left < 0);
    }
    if (combinedLeftEl) {
      combinedLeftEl.textContent = String(afterCastleAndCharacter);
      combinedLeftEl.classList.toggle("populationNegative", afterCastleAndCharacter < 0);
    }
}

function setAvailablePopulation(value) {
    followCastlePopulation = false;
    const input = document.getElementById("availablePopulation");
    const numeric = Math.max(10, Math.round(Number(value) || 10));
    input.value = String(numeric);
    updateHeaderInfo();
}

window.characterPopulation = {
    getAvailablePopulation: getAvailablePopulationValue,
    getStats: calculateActualPopNeeded,
    calculateAt: calculateActualPopNeededAt,
    setAvailablePopulation,
    refresh: updateHeaderInfo
};

window.characterEditor = {
    ready: characterReady,
    openFile: loadFile,
    newFile: newCharacterFile,
    saveFile: quickSaveFile,
    saveAs: saveFile,
    loadFromContent,
    getContent: () => JSON.stringify(prepareOutputData(), null, 2) + "\n",
    prepareWrite: () => {
      const write = characterWrite();
      return { content: write.content + "\n", saved: () => write.saved() };
    },
    openInOtherColumn: path => openInOtherColumn(path),
    isDirty: isCharacterDirty,
    getPath: () => currentFilePath,
    getDefensePreview: () => hasCharacterDocument && data?.aic
      ? {...Object.fromEntries(window.castleTroops.fields.map(key=>[key,data.aic[key]])),
        lordType:data.lord?.Type} : null,
    saveAllowed: characterSaveAllowed,
    // Asks about the active character only and returns it as the target of
    // a later load, or null.
    confirmLoad: async action => {
      commitTypedInput();
      const target = activeDocument;
      return await window.unsavedChanges.confirmEditor("character", action) ? target : null;
    },
    confirmUnsaved: action => {
      commitTypedInput();
      return compareDocuments ? confirmCompareColumns(compareDocuments.slice(), action)
        : window.unsavedChanges.confirmEditor("character", action);
    },
    documentLabel: () => compareDocuments ? columnLabel(currentFilePath) : null
};

document.getElementById("useCastlePopulationBtn").addEventListener("click", () => {
    followCastlePopulation = true;
    updateHeaderInfo();
});

document.getElementById("populationMinusEight").addEventListener("click", () => {
    setAvailablePopulation(getAvailablePopulationValue() - 8);
});

document.getElementById("populationPlusEight").addEventListener("click", () => {
    setAvailablePopulation(getAvailablePopulationValue() + 8);
});

window.addEventListener("castle-population-changed", event => {
    if (followCastlePopulation) updateHeaderInfo();
    else updateCharacterCastlePopulationInfo(event.detail);
});

updateCharacterCastlePopulationInfo();
window.castleEditor?.refreshPopulation?.();

window.electronAPI.onTriggerLoad(() => {
  const active = window.appWorkspace?.getActive();
  if (active === "castle") window.castleEditor?.openFile();
  else if (active === "content") window.appWorkspace?.setStatus(() => trCharacter("character:open_an_ai_from_the_library_to_edit_its_content"));
  else if (active === "ucp") window.ucpLibrary?.chooseInstallation?.();
  else loadFile();
});

window.electronAPI.onTriggerNewDocument(() => {
  const active = window.appWorkspace?.getActive();
  if (active === 'castle') window.castleEditor?.newFile();
  else if (active === 'character') newCharacterFile();
});

window.electronAPI.onTriggerSave(() => {
  const active = window.appWorkspace?.getActive();
  if (active === "castle") window.castleEditor?.saveFile();
  else if (active === "content") window.aiContentEditor?.saveFile?.();
  else if (active === "ucp") window.ucpLibrary?.updateSelected?.();
  else quickSaveFile();
});

window.electronAPI.onTriggerSaveAs(() => {
  const active = window.appWorkspace?.getActive();
  if (active === "castle") window.castleEditor?.saveAs();
  else if (active === "content") window.aiContentEditor?.saveFile?.();
  else if (active === "ucp") window.ucpLibrary?.updateSelected?.();
  else saveFile();
});

window.electronAPI.onTriggerNewWindow(() => {
  openNewWindow();
});

window.electronAPI.onTriggerLoadInWindow(() => {
  const active = window.appWorkspace?.getActive();
  if (active === "castle") window.electronAPI.loadFileInNewWindow("aiv");
  else if (active === "content") window.appWorkspace?.setStatus(() => trCharacter("character:ai_content_belongs_to_the_loaded_ai_project"));
  else if (active === "ucp") window.ucpLibrary?.openSelected?.();
  else loadInWindow();
});

window.electronAPI.onTriggerToggleOx(() => {
  toggleOxTethers();
});

window.electronAPI.onTriggerToggleRunning(() => {
  toggleRunningUnits();
});

window.electronAPI.onTriggerStandardOrder(() => {
  standardTemplate();
});

window.electronAPI.onTriggerOrderedOrder(() => {
  orderedTemplate();
});

window.electronAPI.onTriggerToggleSections(() => {
  toggleSections();
});

window.electronAPI.onTriggerWorkspace((workspace) => {
  window.appWorkspace?.setActive(workspace);
});

const characterWorkspace = document.getElementById("characterWorkspace");
const refreshCharacterDirtyDisplay = () => queueMicrotask(() => {
  updateFilePathDisplay();
  updateCompareView();
});
characterWorkspace.addEventListener("input", refreshCharacterDirtyDisplay);
characterWorkspace.addEventListener("change", refreshCharacterDirtyDisplay);
document.getElementById("form").addEventListener("input", event => {
  if (event.target.matches("input[type='text'], textarea")) uncommittedInput = event.target;
});
document.getElementById("form").addEventListener("change", event => {
  if (event.target === uncommittedInput) uncommittedInput = null;
}, true);
// A column becomes active when it takes focus or a click; a pending edit
// elsewhere commits before, while its own column is still active.
const activateCompareTarget = event => activateCompareColumn(Number(event.target.closest("[data-column]")?.dataset.column));
document.getElementById("form").addEventListener("focusin", activateCompareTarget);
document.getElementById("form").addEventListener("click", activateCompareTarget);
document.getElementById("characterCompareToggle").addEventListener("change", event => setCompareView(event.currentTarget.checked));

document.getElementById('characterOpenBtn').addEventListener('click', loadFile);
document.getElementById('saveBtn').addEventListener('click', quickSaveFile);
document.getElementById('saveAsBtn').addEventListener('click', saveFile);
document.getElementById('characterExpandAllBtn').addEventListener('click', expandAll);
document.getElementById('characterCollapseAllBtn').addEventListener('click', collapseAll);
document.getElementById('btnStandard').addEventListener('click', standardTemplate);
document.getElementById('btnOrdered').addEventListener('click', orderedTemplate);

// The fields as one list at every width, as the user last chose.
const oneColumn = document.getElementById("characterOneColumn");
const showOneColumn = () => document.getElementById("form").classList.toggle("characterOneColumn", oneColumn.checked);
try { oneColumn.checked = window.localStorage.getItem("character-one-column") === "on"; } catch {}
showOneColumn();
oneColumn.addEventListener("change", () => {
  showOneColumn();
  try { window.localStorage.setItem("character-one-column", oneColumn.checked ? "on" : "off"); } catch {}
});
const unavailableFields = document.getElementById("characterUnavailableFields");
try { unavailableFields.checked = window.localStorage.getItem("character-unavailable-fields") === "on"; } catch {}
showUnavailableFields = unavailableFields.checked;
unavailableFields.addEventListener("change", () => {
  showUnavailableFields = unavailableFields.checked;
  renderInPlace();
  try { window.localStorage.setItem("character-unavailable-fields", unavailableFields.checked ? "on" : "off"); } catch {}
});

// The plugin switches belong to the active character.
function setPluginSwitch(event) {
  commitTypedInput();
  pluginSwitches[event.currentTarget.id] = event.currentTarget.checked;
}
toggleOx.onchange = toggleRun.onchange = event => {
  setPluginSwitch(event);
  render();
};
// The AI Troop Behaviour switch is remembered per file.
document.getElementById("toggleTroops").onchange = event => {
  setPluginSwitch(event);
  savePluginPreference("troop", currentFilePath, pluginSwitches.toggleTroops);
  render();
};
// The AIC Tactics switch hides its fields; they leave the file only when the
// user confirms their removal.
document.getElementById("toggleTactics").onchange = event => {
  setPluginSwitch(event);
  const tacticsKeys = Object.keys(data?.aic || {}).filter(key => isAicTacticsField(key) && Object.hasOwn(optionalCharacterFields, key));
  if (!pluginSwitches.toggleTactics && tacticsKeys.length
    && window.confirm(trCharacter("character:remove_tactics_fields", { number: tacticsKeys.length }))) {
    for (const key of tacticsKeys) {
      delete data.aic[key];
      rejectedDrafts.delete(key);
    }
  }
  render();
};
