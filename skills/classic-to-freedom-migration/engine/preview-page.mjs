// PREVIEW PAGE — the VIEW mode of a Classic mini page (the card Classic shows on hover over a record link) and its
// Freedom UI target, a `PreviewPage` schema bound to the object.
//
// A Classic mini page serves up to three modes from ONE schema: `add` (quick-add, folded by the add-mini-page path),
// `edit`, and `view` (the hover card). `MiniPageViewGenerator` builds the view controls next to the edit controls and
// switches them by `visible` bindings, so the modes are told apart by those bindings:
//   - `isNotViewMode` / `isEditMode` / `isAddMode` / `getAdditionalColumnVisibility` → add/edit only, never in the card;
//   - `isViewMode` / `getVisibility` → the card only;
//   - no binding → every mode the schema serves; any other method → a condition of the page's own code.
// The binding may sit on a container: an item inherits the nearest one up its parent chain.
//
// The Freedom target is a separate page, not a mode of the add mini page: a schema in group `PreviewPage` whose
// parent is `BasePreviewPageTemplate`, bound to the object through the RelatedPage addon key `PreviewPageSchemaUId`.
// The top RelatedPage addon layer replaces the lower ones whole, so the binding is written in the SAME addon write
// that carries the object's `Pages`, never as a layer of its own.
//
//   manifest.previewPage = { "schema": "<ClassicMiniPage>", "modes"?: ["view", …] } | false
//
// `schema` is the Classic mini page whose view mode is migrated; its bundle is read from `manifest.miniPageSchemas`
// (the same Classic schema usually serves the add mini page too). `modes` is the `miniPageModes` the object's
// registration declares, when discovery read it; it outranks the schema's own `MiniPageModes` attribute. `false`
// records a verified absence. Left out, the engine still reads the folded add mini page and raises the gate when
// that schema shows the card.
//
// A card field maps to the `crt.FieldView` view element (provisional: the component is not in the vendored component
// index). Every header button maps to an icon-only button in `ActionButtonsContainer` — `iconPosition: "only-icon"`,
// the Freedom UI icon matched to its Classic image, and its caption kept as the tooltip — as Classic drew it (an
// `imageConfig` with no caption). The target components of the card's header, actions, local time and controls declared inline are not
// defined by the Freedom UI preview contract yet: their rows say so (`PREVIEW_OPEN`) instead of naming a component.
// Each open row carries the marker `preview-view-contract` and gets its target once the contract names it.

import { VIEW_ITEM_TYPE as VIT } from "./engine.mjs";

export const PREVIEW_TEMPLATE = Object.freeze({
  name: "BasePreviewPageTemplate",
  uid: "68600e93-bb6c-4ea9-a0ec-d4f7b30d4c30",
  group: "PreviewPage",
  bindingKey: "PreviewPageSchemaUId",
});
// The view element a card field maps to. Provisional: the component is not in the vendored component index.
export const FIELD_VIEW = "crt.FieldView";
export const PREVIEW_PAGE_PREFIX = "preview-page:";
// The Freedom UI icon of a Classic mini page button image. Only icons a built preview page shows are listed; an image
// with no entry gets no guessed icon — its row asks for an existing Freedom UI icon instead.
export const HEADER_BUTTON_ICONS = Object.freeze({
  OpenCurrentEntityPageImage: "open-button-icon",
  CallButtonImage: "call-button-icon",
  EmailButtonImage: "email-button-icon",
  AddButtonImage: "add-button-icon",
});
// The container header buttons go into, and the button settings that make one icon-only.
export const HEADER_BUTTONS = Object.freeze({ container: "ActionButtonsContainer", iconPosition: "only-icon", openButton: "OpenRecordButton" });
// The options of a `preview-page` question: the D<N> proves who answered, the choice is what the plan builds.
export const PREVIEW_PAGE_CHOICES = Object.freeze({
  build: "build a Freedom UI preview page and bind it to the object",
  skip: "no hover preview in Freedom UI",
});
// The Freedom schema name of the preview page, after the object's own form and list pages.
export const previewSchemaName = (entity) => `${entity || "Entity"}_PreviewPage`;

const EDIT_ONLY = new Set(["isNotViewMode", "isEditMode", "isAddMode", "getAdditionalColumnVisibility"]);
const VIEW_ONLY = new Set(["isViewMode", "getVisibility"]);
// The view item types that are no input of a column (Terrasoft.ViewItemType).
const NON_FIELD_TYPES = new Set([VIT.GRID_LAYOUT, VIT.TAB_PANEL, VIT.DETAIL, VIT.MODULE, VIT.BUTTON, VIT.LABEL,
  VIT.CONTAINER, VIT.CONTROL_GROUP, VIT.HYPERLINK]);
const BUTTON_TYPES = new Set([VIT.BUTTON]);
const MODE_NAMES = Object.freeze({ VIEW: "view", EDIT: "edit", ADD: "add", COPY: "copy" });
const KNOWN_MODES = new Set(Object.values(MODE_NAMES));
// The Classic mini page's own default, `BaseMiniPage#MiniPageModes`.
const DEFAULT_MODES = Object.freeze(["view"]);

// The status of a mapping row: a target the Freedom UI preview page has today, one that is provisional because the
// view-mode look is open, and one the contract does not define.
export const PREVIEW_MAPPED = "mapped";
export const PREVIEW_PROVISIONAL = "provisional";
export const PREVIEW_OPEN = "open";
export const PREVIEW_PAGE_CODE = "page code";

// One `MiniPageModes` declaration: `{ modes, raw, unreadable }`. It is unreadable when its `value` list is not found
// or holds anything but `CardOperation.<VIEW|EDIT|ADD|COPY>` members; an empty list is read as "no modes".
function parseModesDeclaration(text) {
  const value = /["']?value["']?\s*:\s*\[([^\]]*)\]/.exec(text);
  if (!value) return { modes: null, raw: text.slice(0, 120).trim(), unreadable: true };
  const raw = value[1].trim();
  const modes = [];
  for (const token of raw.split(",").map((t) => t.trim()).filter(Boolean)) {
    const m = /CardOperation\.(VIEW|EDIT|ADD|COPY)$/.exec(token);
    if (!m) return { modes: null, raw, unreadable: true };
    modes.push(MODE_NAMES[m[1]]);
  }
  return { modes, raw, unreadable: false };
}
// `MiniPageModes` of the TOP layer that declares the attribute, or null when no layer does. A top-layer declaration
// that cannot be read stays the answer (`unreadable`): an older layer never stands in for it.
export function readDeclaredModes(bodies) {
  let out = null;
  for (const body of bodies) {
    const at = typeof body === "string" ? body.search(/["']?MiniPageModes["']?\s*:\s*\{/) : -1;
    if (at >= 0) out = parseModesDeclaration(body.slice(at, at + 600));
  }
  return out;
}
// The declared modes, or null when no layer declares them or the top declaration cannot be read.
export function declaredModes(bodies) {
  const d = readDeclaredModes(bodies);
  return d && !d.unreadable ? d.modes : null;
}

// The extended menus the card initialises in its code: Call, Email and LinkedEntities, each with the columns whose
// contacts it offers. The top layer that initialises a menu wins.
export function extendedMenus(bodies) {
  const menus = new Map();
  const re = /\binit(Call|Email|LinkedEntities)(?:Extended)?MenuButtonCollections\s*\(\s*\[([^\]]*)\]/g;
  for (const body of bodies) {
    if (typeof body !== "string") continue;
    for (const m of body.matchAll(re)) {
      menus.set(m[1], [...m[2].matchAll(/["']([A-Za-z]\w*)["']/g)].map((c) => c[1]));
    }
  }
  return [...menus].map(([kind, columns]) => ({ kind, columns }));
}

// The image, extended menu and the column that menu serves of every button the layers declare, by item name:
// `{ image, menu, menuColumn }`. Read from the raw
// bodies because the parse keeps neither; the top layer that declares a value wins.
export function buttonDecor(bodies) {
  const out = new Map();
  for (const body of bodies) {
    if (typeof body !== "string") continue;
    const names = [...body.matchAll(/["']?name["']?\s*:\s*["'](\w+)["']/g)];
    names.forEach((m, k) => {
      const chunk = body.slice(m.index, names[k + 1]?.index ?? body.length);
      const imageValue = /imageConfig["']?\s*:\s*(?:\{\s*["']?bindTo["']?\s*:\s*["'])?([\w.]+)/.exec(chunk)?.[1];
      const image = imageValue && /(?:localizableImages|Resources\.Images)\.(\w+)/.exec(imageValue)?.[1];
      const menu = /extendedMenu["']?\s*:\s*\{\s*["']?Name["']?\s*:\s*["'](\w+)["']/.exec(chunk)?.[1];
      const menuColumn = /extendedMenu["']?\s*:\s*\{[^}]*?["']?PropertyName["']?\s*:\s*["'](\w+)["']/.exec(chunk)?.[1];
      if (!image && !menu) return;
      const prev = out.get(m[1]) || {};
      out.set(m[1], { image: image || prev.image || null, menu: menu || prev.menu || null, menuColumn: menuColumn || prev.menuColumn || null });
    });
  }
  return out;
}

// The buttons a container declares inline in its own `items`, by container name: the named entries after the
// container's own name and before the next diff operation. The top layer that declares a container wins.
export function inlineButtons(bodies) {
  const out = new Map();
  for (const body of bodies) {
    if (typeof body !== "string") continue;
    for (const op of body.split(/["']?operation["']?\s*:/).slice(1)) {
      const names = [...op.matchAll(/["']?name["']?\s*:\s*["'](\w+)["']/g)].map((m) => m[1]);
      if (names.length > 1) out.set(names[0], names.slice(1));
    }
  }
  return out;
}

// The nearest `visible` binding up an item's parent chain — `{ bound, converter }`, or null. `bound` is a method, or an
// attribute whose `bindConfig.converter` decides (`isNotEmptyColumnVisibleInViewMode`: show X, or Y when X is empty).
function visibleBinding(item, byName) {
  const seen = new Set();
  for (let at = item; at && !seen.has(at.name); at = byName.get(at.parent)) {
    seen.add(at.name);
    const bound = at.handlers?.visible;
    if (typeof bound === "string" && bound) return { bound, converter: at.handlerConverters?.visible || null };
  }
  return null;
}
// How a binding reads in the plan.
const bindingText = (b) => (b.converter ? `${b.bound} through ${b.converter}` : b.bound);
// A converter named for the view mode shows its item in the card only.
const viewConverter = (b) => (b.converter || "").endsWith("InViewMode");
const underHeader = (item, byName) => {
  const seen = new Set();
  for (let at = byName.get(item.parent); at && !seen.has(at.name); at = byName.get(at.parent)) {
    seen.add(at.name);
    if (at.name === "HeaderContainer") return true;
  }
  return false;
};
const modelItem = (item) => (item.unmodelledProps || []).includes("isMiniPageModelItem");
const columnOf = (item) => item.bindTo || (modelItem(item) ? item.name : null);
const inlineItems = (item) => (item.unmodelledProps || []).includes("items");

// What one view item is on the card. `null` for a plain container, which only groups the items below it: a
// container counts only when it declares its controls inline (`items` in its own values), where the parse keeps none.
function kindOf(item, byName, parents) {
  const gen = item.generator || "";
  if (/RoundImage|ImageEdit/.test(gen)) return "avatar";
  if (/Timezone/i.test(gen)) return "timezone";
  const click = item.handlers?.click || "";
  if (click === "onChangeStatusButtonClick") return "status-action";
  if (click === "onExternalLinkClick") return "web-link";
  if (click === "openCurrentEntityPage") return "open-page";
  if ((item.unmodelledProps || []).includes("extendedMenu")) return "menu-button";
  const column = columnOf(item);
  if (column && !NON_FIELD_TYPES.has(item.itemType)) return underHeader(item, byName) ? "header-name" : "field";
  if (BUTTON_TYPES.has(item.itemType)) return "button";
  if (gen) return "generated";
  if (inlineItems(item) && !parents.has(item.name)) return "inline-controls";
  return null;
}

// "all" (no binding), "view" (bound to the view mode itself) or "condition" (anything the page's own code decides).
function visibleByOf(binding) {
  if (!binding) return "all";
  return !binding.converter && VIEW_ONLY.has(binding.bound) ? "view" : "condition";
}
// The card's items: every item of the mini page's merged layout that the view mode shows. `eff` is the merged
// hierarchy (`mergeHierarchy`); the base template's own items are left out, they belong to the template.
export function viewItems(eff, modes) {
  if (!modes.includes("view")) return [];
  const items = Object.values(eff?.items || {});
  const byName = new Map(items.map((it) => [it.name, it]));
  const parents = new Set(items.map((it) => it.parent).filter(Boolean));
  const out = [];
  for (const item of items) {
    if (item.templateOwned || item.engineOnlyStub) continue;
    const binding = visibleBinding(item, byName);
    if (binding && !binding.converter && EDIT_ONLY.has(binding.bound)) continue;
    const kind = kindOf(item, byName, parents);
    if (!kind) continue;
    out.push({ name: item.name, kind, column: columnOf(item), visibleBy: visibleByOf(binding),
      viewBound: !!binding && (viewConverter(binding) || (!binding.converter && VIEW_ONLY.has(binding.bound))),
      binding: binding ? bindingText(binding) : null, tag: item.tag || null });
  }
  return out;
}

// Whether the schema shows a hover card. A schema whose modes are DECLARED (by the registration or the attribute)
// shows one when they include `view` and any item is left for it; a schema on the Classic default modes shows one
// only when an item is bound to the view mode itself, because its registration (not read) usually narrows the modes.
export function showsCard(items, modesDeclared) {
  if (!items.length) return false;
  return modesDeclared ? true : items.some((i) => i.viewBound);
}

// The view-mode reading of one Classic mini page bundle. `layers` / `eff` are the parsed layers and their merge,
// `bodies` the raw layer sources (attribute values and method calls the parse does not keep).
// Registration modes as the manifest records them, matched case-insensitively against the known modes. An unknown
// token is a `modeIssue`, never a silent "the card is not shown".
function registrationReading(raw) {
  const tokens = raw.map((m) => String(m).trim());
  const bad = tokens.filter((t) => !KNOWN_MODES.has(t.toLowerCase()));
  return {
    declared: tokens.map((t) => t.toLowerCase()).filter((t) => KNOWN_MODES.has(t)),
    modesSource: "registration",
    modeIssue: bad.length ? `manifest.previewPage.modes holds unknown mode(s) ${bad.map((t) => JSON.stringify(t)).join(", ")} — use view, edit, add or copy` : null,
  };
}
function schemaReading(bodies) {
  const d = readDeclaredModes(bodies);
  if (!d) return { declared: null, modesSource: "default", modeIssue: null };
  return {
    declared: d.modes,
    modesSource: "schema",
    modeIssue: d.unreadable ? `its top-layer \`MiniPageModes\` could not be read (${JSON.stringify(d.raw)}) — record the modes in manifest.previewPage.modes` : null,
  };
}
export function readViewMode({ bodies = [], eff = null, registrationModes = null } = {}) {
  const fromRegistration = Array.isArray(registrationModes) && registrationModes.length > 0;
  const { declared, modesSource, modeIssue } = fromRegistration ? registrationReading(registrationModes) : schemaReading(bodies);
  const modes = declared || [...DEFAULT_MODES];
  // Modes that could not be read decide nothing: no items, no card, and the run names the gap.
  const decor = buttonDecor(bodies);
  const inline = inlineButtons(bodies);
  const decorOf = (name) => {
    const d = decor.get(name) || {};
    return { image: d.image || null, menu: d.menu || null, menuColumn: d.menuColumn || null };
  };
  const items = (modeIssue ? [] : viewItems(eff, modes)).map((i) => {
    const out = { ...i, ...decorOf(i.name) };
    // The buttons of an inline container are rows of their own: the parse keeps none of them as items.
    if (i.kind === "inline-controls") out.buttons = (inline.get(i.name) || []).filter((n) => decor.has(n)).map((n) => ({ name: n, ...decorOf(n) }));
    return out;
  });
  return {
    modes,
    modesSource,
    modeIssue,
    items,
    menus: !modeIssue && modes.includes("view") ? extendedMenus(bodies) : [],
    shows: !modeIssue && showsCard(items, !!declared),
  };
}

// The question the engine raises for a Classic mini page that shows a hover card. Answered `build`, the plan carries
// the preview page and its binding as deliverables; `skip` records that the Freedom app has no hover preview.
export function previewPageQuestion(preview, entity) {
  const fields = preview.items.filter((i) => i.kind === "field" || i.kind === "header-name").length;
  const extra = preview.items.length - fields + preview.menus.length;
  const others = extra ? `, ${extra} other element(s)` : "";
  const question = `The Classic mini page ${preview.schema} shows a card when the user hovers over a link to a ${entity || "record"}`
    + ` (${fields} field(s)${others}; see "Preview page (hover card)").`
    + ` Build a Freedom UI preview page ${previewSchemaName(entity)} on ${PREVIEW_TEMPLATE.name} and bind it to the object,`
    + " or leave the Freedom app without a hover preview?";
  return { id: `${PREVIEW_PAGE_PREFIX}${preview.schema}`, kind: "preview-page", question, pages: ["preview"] };
}

// The answered choice of the preview question, from the manifest entry that answers it: `build`, `skip`, or null.
export function previewChoice(planQuestions, schema) {
  const id = `${PREVIEW_PAGE_PREFIX}${schema}`;
  const e = (Array.isArray(planQuestions) ? planQuestions : []).find((q) => q?.id === id);
  if (!e || typeof e.answer !== "string" || !e.answer.trim()) return null;
  return Object.hasOwn(PREVIEW_PAGE_CHOICES, e.choice) ? e.choice : null;
}

const quote = (s) => "`" + String(s).replaceAll("`", "'") + "`";
// A visibility condition as the plan prints it: `Attr` through `converter`, or the bare method.
const condition = (text) => String(text).split(" through ").map(quote).join(" through ");
const menuName = { Call: "Call", Email: "Email", LinkedEntities: "Linked records" };
const OPEN_TARGET = "target component not defined by the preview contract";
// A card field is a `crt.FieldView` view element, not an input: it hides itself when its value is empty.
const fieldView = (column) => "`" + FIELD_VIEW + "` bound to `$" + String(column).replaceAll("`", "'") + "`";
// An icon-only button: `crt.Button` (or `crt.CommunicationMenuButton` for Call / Email), with the icon matched to the
// Classic image and the caption kept as its tooltip. A header button sits in the action buttons container.
function iconOnly(i, type = "crt.Button", where = ` in \`${HEADER_BUTTONS.container}\``) {
  const icon = HEADER_BUTTON_ICONS[i.image];
  let iconText = "`icon`: pick an existing Freedom UI icon — the Classic button has no image";
  if (icon) iconText = `\`icon: "${icon}"\``;
  else if (i.image) iconText = `\`icon\`: pick the existing Freedom UI icon for Classic image ${quote(i.image)} — none is matched yet`;
  return `icon-only \`${type}\`${where} — \`iconPosition: "${HEADER_BUTTONS.iconPosition}"\`, ${iconText}, caption kept as the tooltip`;
}
const COMMUNICATION = { Call: "", Email: ', `kind: "email"`' };
// A menu button serves the record itself when its `PropertyName` is a `Current<Entity>` attribute; any other column is
// a lookup on the card, and its button belongs next to that field, where the contract places nothing yet.
const servesRecord = (i) => !i.menuColumn || /^Current[A-Z]/.test(i.menuColumn);
function menuButtonRow(i) {
  const of = servesRecord(i) ? "" : ` of ${quote(i.menuColumn)}`;
  const label = `Menu button ${quote(i.name)} (${menuName[i.menu] || "Call / Email / Linked records"}${of})`;
  if (!servesRecord(i)) {
    const type = i.menu in COMMUNICATION ? "crt.CommunicationMenuButton" : "crt.Button";
    return [label, `${iconOnly(i, type, "")}, \`recordId: "$${i.menuColumn}"\`; where it sits next to the field: ${OPEN_TARGET}`, PREVIEW_OPEN];
  }
  if (i.menu in COMMUNICATION) return [label, `${iconOnly(i, "crt.CommunicationMenuButton")}${COMMUNICATION[i.menu]}, \`recordId: "$Id"\``, PREVIEW_PROVISIONAL];
  return [label, `${iconOnly(i)}, \`clickMode: "menu"\`; its menu items: ${OPEN_TARGET}`, PREVIEW_OPEN];
}
// One mapping row per card element: [Classic element, Freedom target, status].
function itemRow(i) {
  switch (i.kind) {
    case "field":
      return i.visibleBy === "condition"
        ? [`Field ${quote(i.column)} shown when ${condition(i.binding)}`, `${fieldView(i.column)}; the condition is page code — carry it through the behaviour analysis`, PREVIEW_PAGE_CODE]
        : [`Field ${quote(i.column)}`, `${fieldView(i.column)} in the page's main container`, PREVIEW_PROVISIONAL];
    case "header-name":
      return [`Header: record name ${quote(i.column)} (link to the record)`, OPEN_TARGET, PREVIEW_OPEN];
    case "open-page":
      return [`Open the full record page (${quote(i.name)})`, `\`${HEADER_BUTTONS.openButton}\` of \`${PREVIEW_TEMPLATE.name}\` — already icon-only (\`open-button-icon\`); add no button of your own`, PREVIEW_PROVISIONAL];
    case "menu-button":
      return menuButtonRow(i);
    case "web-link":
      return [`Web link ${quote(i.column || i.name)}`, `${fieldView(i.column || i.name)}; the field view contract does not say whether a web value opens as a link`, PREVIEW_PROVISIONAL];
    case "avatar":
      return [`Header: avatar ${quote(i.name)}`, OPEN_TARGET, PREVIEW_OPEN];
    case "timezone":
      return [`Local time ${quote(i.name)}`, OPEN_TARGET, PREVIEW_OPEN];
    case "status-action":
    {
      const sets = i.tag ? ` (sets ${quote(i.tag)})` : "";
      return [`Status action ${quote(i.name)}${sets}`, `${iconOnly(i)}; its action: ${OPEN_TARGET}`, PREVIEW_OPEN];
    }
    case "button":
      return [`Button ${quote(i.name)}`, `${iconOnly(i)}; its action: ${OPEN_TARGET}`, PREVIEW_OPEN];
    default:
      return [`${{ button: "Button", "inline-controls": "Controls declared inline in" }[i.kind] || "Control"} ${quote(i.name)}`, OPEN_TARGET, PREVIEW_OPEN];
  }
}
export function previewMappingRows(preview) {
  const rows = preview.items.flatMap((i) => (i.buttons?.length
    ? i.buttons.map((b) => itemRow({ ...b, kind: b.menu ? "menu-button" : "button" }))
    : [itemRow(i)]));
  for (const m of preview.menus) {
    rows.push([`Action menu ${menuName[m.kind] || m.kind} for ${m.columns.map(quote).join(", ") || "the record"}`, OPEN_TARGET, PREVIEW_OPEN]);
  }
  // `MiniPageViewGenerator` hides every grid cell whose columns are all empty, in view mode, for the whole card.
  // `crt.FieldView` hides an empty value itself and a container whose field views are all empty hides too, so no
  // per-field binding or "is not empty" converter is emitted.
  if (rows.length) rows.push(["Empty fields hidden (every card cell whose columns are all empty)", "`" + FIELD_VIEW + "` hides an empty value and an all-empty container at run time — write no per-field binding or converter for it", PREVIEW_PROVISIONAL]);
  return rows;
}

// The preview reading the plan renders, from the manifest's declaration and the folded add mini page.
//   decl        manifest.previewPage
//   bundleOf    (schema) → { bodies, eff } of that Classic mini page's bundle, or null when it is not assembled
//   addMini     the folded add mini page record (`{ schema }`) or null
// Returns null when there is nothing to say: no declaration and no add mini page that shows a card.
// The Classic mini page `manifest.previewPage` names (`{ schema }` or a bare name), or null.
function declaredSchema(decl) {
  const name = decl && typeof decl === "object" ? decl.schema : decl;
  return typeof name === "string" && name.trim() ? name.trim() : null;
}
// The folded add mini page's own card when the run has its bundle: its schema if its view mode shows a card, else null.
function addMiniCard(addMini, bundleOf) {
  const bundle = addMini?.schema ? bundleOf(addMini.schema) : null;
  return bundle && readViewMode(bundle).shows ? addMini.schema : null;
}
export function resolvePreviewPage({ decl, bundleOf, addMini, entity, planQuestions }) {
  // `false` holds only while the assembled add mini page agrees: a bundle that shows a card contradicts it.
  if (decl === false) return { none: true, contradictedBy: addMiniCard(addMini, bundleOf) };
  const declared = declaredSchema(decl);
  const schema = declared || addMini?.schema || null;
  if (!schema) return null;
  const bundle = bundleOf(schema);
  if (!bundle) return declared ? { schema, declared: true, unassembled: true } : null;
  const registrationModes = decl && typeof decl === "object" ? decl.modes : null;
  const reading = readViewMode({ ...bundle, registrationModes });
  if (!declared && !reading.shows && !reading.modeIssue) return null;
  const folded = addMini?.schema === schema && !addMini.unfolded && !addMini.specError;
  // A declaration of another schema wins, but the add mini page's own card stays visible in the plan.
  const otherCard = declared && addMini?.schema && addMini.schema !== schema ? addMiniCard(addMini, bundleOf) : null;
  const preview = { schema, declared: !!declared, folded, otherCard, entity: entity || null, target: previewSchemaName(entity), template: PREVIEW_TEMPLATE.name, ...reading };
  preview.choice = reading.shows ? previewChoice(planQuestions, schema) : null;
  preview.rows = reading.shows ? previewMappingRows(preview) : [];
  return preview;
}

const STATUS_TEXT = Object.freeze({
  [PREVIEW_MAPPED]: "✅ mapped",
  [PREVIEW_PROVISIONAL]: "◐ provisional — the view-mode look is not defined",
  [PREVIEW_OPEN]: "⚠ open — no target yet",
  [PREVIEW_PAGE_CODE]: "⚠ page code",
});
const MODE_SOURCE_TEXT = Object.freeze({ registration: "the object's registration", schema: "the schema's `MiniPageModes`", default: "the Classic default" });
// `esc` already escapes the table pipe; a second escape would turn `\|` into `\\|` and split the cell.
const cell = (s, esc) => esc(String(s));

// The plan's "Preview page (hover card)" block. `esc` is the plan's own escaping of stand-derived text.
export function previewPagePlanLines(preview, esc = (s) => s) {
  if (!preview) return [];
  const head = "### Preview page (hover card)";
  if (preview.none && preview.contradictedBy) return [head, `- ⚠ \`manifest.previewPage: false\` is contradicted: the add mini page \`${esc(preview.contradictedBy)}\` in this run shows a hover card — declare it in \`manifest.previewPage\` and answer its question, or correct the bundle`, ""];
  if (preview.none) return [head, "- none — the manifest records that the object has no Classic hover card (`manifest.previewPage: false`), and no assembled mini page shows one", ""];
  const src = `\`${esc(preview.schema)}\``;
  const other = preview.otherCard ? [`- ⚠ The add mini page \`${esc(preview.otherCard)}\` shows a hover card too; this plan migrates only the declared ${src}`] : [];
  if (preview.unassembled) return [head, `- ⚠ Classic mini page ${src} is NOT assembled — put its bundle into \`manifest.miniPageSchemas\` so its view mode is read here`, ""];
  if (preview.modeIssue) return [head, `- ⚠ The modes of Classic mini page ${src} were NOT read: ${esc(preview.modeIssue)}. Whether it shows a hover card is unknown until they are`, ""];
  if (!preview.shows) return [head, `- Classic mini page ${src} shows no view-mode item (modes: ${preview.modes.join(", ")}) — nothing to build`, ...other, ""];
  const decision = {
    build: "build it — the user's answer (`choice: build`)",
    skip: "not built — the user's answer (`choice: skip`); the Freedom app has no hover preview",
  }[preview.choice] || `⚠ OPEN — answer \`${PREVIEW_PAGE_PREFIX}${esc(preview.schema)}\` (\`build\` or \`skip\`) under Questions before approval`;
  return [
    head,
    `- **Classic source:** mini page ${src}${preview.declared ? "" : " (the add mini page, which also shows the card)"} — modes ${preview.modes.join(", ")}, from ${MODE_SOURCE_TEXT[preview.modesSource]}`,
    `- **Freedom target:** \`${esc(preview.target)}\` on \`${PREVIEW_TEMPLATE.name}\` (group \`${PREVIEW_TEMPLATE.group}\`, taken from the parent), bound to the object through the RelatedPage addon key \`${PREVIEW_TEMPLATE.bindingKey}\` in the same addon write that carries the object's \`Pages\``,
    `- **Decision:** ${decision}`,
    ...other,
    "",
    "| Classic (view mode) | Freedom target | Status |",
    "| --- | --- | --- |",
    ...preview.rows.map(([c, t, st]) => `| ${cell(c, esc)} | ${cell(t, esc)} | ${STATUS_TEXT[st] || st} |`),
    "",
    "> Rows marked open have no Freedom UI target in the preview contract yet: build the page with its fields, keep each open row listed as not built, and do not substitute a component of your own.",
    "",
  ];
}

// The card elements the build cannot finish from the plan alone: the rows without a Freedom UI target and the fields
// shown by page code. One row with no evidence key, so it reads "confirm" until the build report accounts for each,
// and a page with only its fields built does not close the card.
function openRow(preview, esc) {
  const open = preview.rows.filter(([, , st]) => st === PREVIEW_OPEN).map(([c]) => c);
  const code = preview.rows.filter(([, , st]) => st === PREVIEW_PAGE_CODE).map(([c]) => c);
  if (!open.length && !code.length) return [];
  const notFolded = preview.folded ? "" : " The mini page is not folded, so its methods are in no coverage ledger: read the conditions from its bundle.";
  const parts = [open.length ? `${open.length} element(s) without a Freedom UI target (${open.map(esc).join("; ")}) — list each as not built` : "",
    code.length ? `${code.length} field(s) shown by page code (${code.map(esc).join("; ")}) — port each condition or record why not` : ""].filter(Boolean);
  return [{ deliverableId: "page:preview-open", label: `Preview card elements accounted for — ${parts.join("; ")}.${notFolded}` }];
}
// The checklist rows of a preview page the user chose to build: the template the page needs, the page, and its
// binding. Each is an on-stand check; a row whose evidence is absent stays to be confirmed, never Done.
export function previewPageRows(preview, esc = (s) => s) {
  if (!preview?.shows || preview.choice !== "build") return [];
  const target = `\`${esc(preview.target)}\``;
  return [
    { deliverableId: "page:preview-template", label: `Preview template \`${PREVIEW_TEMPLATE.name}\` (UId \`${PREVIEW_TEMPLATE.uid}\`) present on the stand — the preview page is built on it`,
      vk: { type: "onstand", evidence: "previewTemplatePresent", what: `read of the \`${PREVIEW_TEMPLATE.name}\` schema on the stand`, miss: "the template is not installed, so no preview page can be built on it" } },
    { deliverableId: "page:preview", label: `Preview page ${target} — parent \`${PREVIEW_TEMPLATE.name}\`, fields per "Preview page (hover card)"`,
      vk: { type: "onstand", evidence: "previewPageBuilt", what: `read of ${target}: it exists in the target package and its parent is \`${PREVIEW_TEMPLATE.name}\``, miss: "the preview page is missing or built on another parent" } },
    { deliverableId: "page:preview-binding", label: `Preview page bound — the object's RelatedPage addon carries \`${PREVIEW_TEMPLATE.bindingKey}\` = the UId of ${target}, with the object's \`Pages\` unchanged`,
      vk: { type: "onstand", evidence: "previewPageWired", what: `read of the object's RelatedPage addon: \`${PREVIEW_TEMPLATE.bindingKey}\` and \`Pages\``, miss: "hovering a record link opens no card, or the object's pages were dropped" } },
    ...openRow(preview, esc),
  ];
}
