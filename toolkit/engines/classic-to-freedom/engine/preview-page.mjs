// PREVIEW PAGE — the VIEW mode of a Classic mini page (the card Classic shows on hover over a record link) and its
// Freedom UI target, a `PreviewPage` schema bound to the object.
//
// A Classic mini page serves up to three modes from ONE schema: `add` (quick-add, folded by the add-mini-page path),
// `edit`, and `view` (the hover card). `MiniPageViewGenerator` builds the view controls next to the edit controls and
// switches them by `visible` bindings, so the modes are told apart by those bindings:
//   - `isNotViewMode` / `isEditMode` / `isAddMode` / `getAdditionalColumnVisibility` → add/edit only, never in the card;
//   - `isViewMode` / `getVisibility` → the card only;
//   - no binding → every mode the schema serves; any other method → a condition of the page's own code.
// A container hides everything below it, so the whole parent chain decides: one add/edit-only binding or a literal
// `visible: false` on any ancestor keeps an item out of the card, and every page-code condition on the way up counts.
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

import { VIEW_ITEM_TYPE as VIT, calleePath, childNodesOf, parseDefineModule, staticPropKey } from "./engine.mjs";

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
// The view item types that only group or separate the items below them: they are no card element of their own.
const GROUPING_TYPES = new Set([VIT.CONTAINER, VIT.GRID_LAYOUT, VIT.CONTROL_GROUP, VIT.TAB_PANEL, VIT.IMAGE_TAB_PANEL, VIT.MENU_SEPARATOR]);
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

// ---- What the layers declare and the parse does not keep ------------------------------------------------------------
// The card needs four things `parseSchema` drops: the `MiniPageModes` value, the menus the page code initialises, a
// button's image and extended menu, and the controls a container declares inline in its own `items`. They are read from
// the AST of each layer, so neither the order of the keys nor a commented-out block changes what is read.
const UNREAD = Symbol("unread"); // a value that is no literal, member path, array or object
const isPlain = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const textOr = (v) => (typeof v === "string" ? v : null);
function staticValue(node) {
  switch (node?.type) {
    case "Literal": return node.value;
    case "MemberExpression": return { path: calleePath(node) };
    case "ArrayExpression": return node.elements.map(staticValue);
    case "ObjectExpression": return staticObject(node);
    default: return UNREAD;
  }
}
function staticObject(node) {
  const out = Object.create(null);
  for (const p of node.properties) {
    const key = staticPropKey(p);
    if (key != null) out[key] = staticValue(p.value);
  }
  return out;
}
// An item type as its number: a literal, or the last name of a `Terrasoft.ViewItemType.<NAME>` path.
const ITEM_TYPES = new Map(Object.entries(VIT));
const itemTypeOf = (v) => (typeof v === "number" ? v : ITEM_TYPES.get(textOr(v?.path)?.split(".").pop()) ?? null);

// One `MiniPageModes` declaration: `{ modes, raw, unreadable }`. It is unreadable when its `value` is no list or holds
// anything but `CardOperation.<VIEW|EDIT|ADD|COPY>` members; an empty list is read as "no modes".
function modesDeclaration(node, src) {
  const value = node.properties.find((p) => staticPropKey(p) === "value")?.value;
  if (value?.type !== "ArrayExpression") return { modes: null, raw: src.slice(node.start, node.start + 120), unreadable: true };
  const raw = src.slice(value.start + 1, value.end - 1).trim();
  const paths = value.elements.map((el) => (el?.type === "MemberExpression" ? calleePath(el) : null));
  const modes = paths.map((at) => MODE_NAMES[/(?:^|\.)CardOperation\.(VIEW|EDIT|ADD|COPY)$/.exec(at || "")?.[1]]);
  return modes.every(Boolean) ? { modes, raw, unreadable: false } : { modes: null, raw, unreadable: true };
}
const MENU_INIT = /^init(Call|Email|LinkedEntities)(?:Extended)?MenuButtonCollections$/;
const propertyNamed = (node, name) => node.type === "Property" && staticPropKey(node) === name;

// Every node below `root`, in source order. The walk is iterative and as long as the body the parser has already read,
// so nothing is cut off and a deep body cannot blow the stack.
function nodesOf(root) {
  const nodes = [];
  const pending = [root];
  while (pending.length) {
    const node = pending.pop();
    nodes.push(node);
    for (const child of childNodesOf(node)) pending.push(child);
  }
  return nodes.sort((a, b) => a.start - b.start);
}
// One layer: its first `MiniPageModes` declaration, its menu initialisers and its diff operations, in source order.
// A body that does not parse declares nothing here: the bundle's own parse reports it.
function readLayer(src) {
  const layer = { modes: null, menus: [], ops: [] };
  const mod = parseDefineModule(src);
  if (mod.error) return layer;
  for (const node of nodesOf(mod.factory)) {
    if (propertyNamed(node, "MiniPageModes") && node.value.type === "ObjectExpression") layer.modes ??= modesDeclaration(node.value, src);
    else if (node.type === "CallExpression") layer.menus.push(...menuInit(node));
    else if (node.type === "ObjectExpression" && node.properties.some((p) => propertyNamed(p, "operation"))) layer.ops.push(staticObject(node));
  }
  return layer;
}
function menuInit(node) {
  const kind = MENU_INIT.exec((calleePath(node.callee) || "").split(".").pop())?.[1];
  if (!kind || node.arguments[0]?.type !== "ArrayExpression") return [];
  return [{ kind, columns: staticValue(node.arguments[0]).filter((c) => typeof c === "string") }];
}
const readLayers = (bodies) => bodies.map((b) => readLayer(String(b ?? "")));

// `MiniPageModes` of the TOP layer that declares the attribute, or null when no layer does. A top-layer declaration
// that cannot be read stays the answer (`unreadable`): an older layer never stands in for it.
const topModes = (layers) => layers.findLast((l) => l.modes)?.modes || null;
// The declared modes, or null when no layer declares them or the top declaration cannot be read.
export const declaredModes = (bodies) => topModes(readLayers(bodies))?.modes || null;

// The extended menus the card initialises in its code: Call, Email and LinkedEntities, each with the columns whose
// contacts it offers. The top layer that initialises a menu wins.
function menusOf(layers) {
  const menus = new Map(layers.flatMap((l) => l.menus).map((m) => [m.kind, m.columns]));
  return [...menus].map(([kind, columns]) => ({ kind, columns }));
}
export const extendedMenus = (bodies) => menusOf(readLayers(bodies));

// The elements the layers declare, by name: `{ name, values, container, unreadItems }`. `container` names the container
// that declares the element inline; `unreadItems` marks a container whose `items` hold something that is no named
// object. Replayed as Classic does: within a layer merges and removes run before inserts, a merge overlays the values,
// an insert replaces them, and a restated `items` list replaces the inline elements declared before it.
const OP_ORDER = ["merge", "remove", "insert"];
function declaredElements(layers) {
  const out = new Map();
  for (const { ops } of layers) {
    for (const kind of OP_ORDER) {
      for (const op of ops) if (op.operation === kind && typeof op.name === "string") replayDeclared(out, op);
    }
  }
  return out;
}
function replayDeclared(out, op) {
  if (op.operation !== "remove") declareElement(out, op.name, isPlain(op.values) ? op.values : {}, { prev: op.operation === "merge" ? out.get(op.name) : null });
  else if (!op.properties) out.delete(op.name);
}
function declareElement(out, name, values, { prev = null, container = null } = {}) {
  const el = { name, container: prev?.container ?? container, unreadItems: prev?.unreadItems || false,
    values: Object.assign(Object.create(null), prev?.values, values) };
  out.set(name, el);
  if (!Object.hasOwn(values, "items")) return;
  for (const [key, other] of out) if (other.container === name) out.delete(key);
  const entries = Array.isArray(values.items) ? values.items : [UNREAD];
  const named = entries.filter((e) => isPlain(e) && typeof e.name === "string");
  el.unreadItems = named.length < entries.length;
  for (const e of named) declareElement(out, e.name, e, { container: name });
}

// A button's image, extended menu and the column that menu serves: `{ image, menu, menuColumn }`.
function decorOf(values = {}) {
  const image = values.imageConfig;
  const path = textOr(image?.path) || textOr(image?.bindTo) || textOr(image) || "";
  return { image: /(?:localizableImages|Resources\.Images)\.(\w+)/.exec(path)?.[1] || null,
    menu: textOr(values.extendedMenu?.Name), menuColumn: textOr(values.extendedMenu?.PropertyName) };
}
export const buttonDecor = (bodies) => new Map([...declaredElements(readLayers(bodies))].map(([name, el]) => [name, decorOf(el.values)]));

// An inline element as the merged layout would hold it, so it takes the same visibility and kind rules as a parsed one.
const boundTo = (v) => textOr(v) || textOr(v?.bindTo);
function converterOf(v) {
  const converter = isPlain(v?.bindConfig) ? v.bindConfig.converter : null;
  if (converter == null) return null;
  return textOr(converter) || "(inline function)";
}
function inlineItem({ name, container, values, unreadItems }) {
  return { name, parent: container, itemType: itemTypeOf(values.itemType), bindTo: textOr(values.bindTo), generator: textOr(values.generator), tag: textOr(values.tag),
    visible: typeof values.visible === "boolean" ? values.visible : null,
    handlers: { click: boundTo(values.click), visible: boundTo(values.visible) }, handlerConverters: { visible: converterOf(values.visible) },
    unmodelledProps: Object.keys(values), unreadItems };
}
// The merged layout's items, each followed by the elements it declares inline. An inline element has no item of its own
// in the merged layout, save for the stub a later merge onto it leaves, which it replaces.
function layoutItems(eff, declared) {
  const isInline = (it) => !!it.engineOnlyStub && !!declared.get(it.name)?.container;
  const parsed = Object.values(eff?.items || {}).filter((it) => !isInline(it));
  const known = new Set(parsed.map((it) => it.name));
  const inline = [...declared.values()].filter((el) => el.container && !known.has(el.name)).map(inlineItem);
  const withInline = (item) => [item, ...inline.filter((el) => el.parent === item.name).flatMap(withInline)];
  return parsed.flatMap((it) => withInline({ ...it, unreadItems: declared.get(it.name)?.unreadItems || false }));
}

// How a binding reads in the plan.
const bindingText = (b) => (b.converter ? `${b.bound} through ${b.converter}` : b.bound);
// A converter named for the view mode shows its item in the card only.
const viewConverter = (b) => (b.converter || "").endsWith("InViewMode");
// What one `visible` statement does to the item and everything below it: `hidden` (never in the card), `view` (the card
// only), `condition` (page code decides), or null when nothing is stated. A bound attribute may decide through its
// `bindConfig.converter` (`isNotEmptyColumnVisibleInViewMode`: show X, or Y when X is empty).
function visibleStatement(item) {
  if (item.visible === false) return { effect: "hidden" };
  const bound = item.handlers?.visible;
  if (typeof bound !== "string" || !bound) return null;
  const b = { bound, converter: item.handlerConverters?.visible || null };
  if (!b.converter && EDIT_ONLY.has(bound)) return { effect: "hidden" };
  if (!b.converter && VIEW_ONLY.has(bound)) return { effect: "view" };
  return { effect: "condition", text: bindingText(b), viewBound: viewConverter(b) };
}
// The visibility of an item in the card, over its whole parent chain: null when it is never shown, else `viewBound` and
// the page-code `conditions`, the item's own first.
function cardVisibility(item, byName) {
  const seen = new Set();
  const conditions = new Set();
  let viewBound = false;
  for (let at = item; at && !seen.has(at.name); at = byName.get(at.parent)) {
    seen.add(at.name);
    const st = visibleStatement(at);
    if (st?.effect === "hidden") return null;
    if (st?.effect === "condition") conditions.add(st.text);
    viewBound ||= st?.effect === "view" || !!st?.viewBound;
  }
  return { viewBound, conditions: [...conditions] };
}
const underHeader = (item, byName) => {
  const seen = new Set();
  for (let at = byName.get(item.parent); at && !seen.has(at.name); at = byName.get(at.parent)) {
    seen.add(at.name);
    if (at.name === "HeaderContainer") return true;
  }
  return false;
};
// The click handlers of the Classic mini page that name what an element does, whatever its item type.
const CLICK_KINDS = new Map([["onChangeStatusButtonClick", "status-action"], ["onExternalLinkClick", "web-link"], ["openCurrentEntityPage", "open-page"]]);
const modelItem = (item) => (item.unmodelledProps || []).includes("isMiniPageModelItem");
const columnOf = (item) => item.bindTo || (modelItem(item) ? item.name : null);
// A grouping item only holds the items below it, which are read on their own: a container type, a tab, or an item with
// no type and items below it.
const isGrouping = (item, parents) => item.isTab || GROUPING_TYPES.has(item.itemType) || (item.itemType == null && parents.has(item.name));
const TYPED_KINDS = new Map([[VIT.LABEL, "label"], [VIT.HYPERLINK, "link"], [VIT.DETAIL, "detail"], [VIT.MODULE, "module"]]);

// What one view item is on the card. `null` for an item that only groups the items below it, unless it declares controls
// inline that cannot be read (`inline-controls`). Every other item is an element: one with no rule of its own is a
// `control`, listed as open, never dropped.
function kindOf(item, byName, parents) {
  const gen = item.generator || "";
  if (/RoundImage|ImageEdit/.test(gen)) return "avatar";
  if (/Timezone/i.test(gen)) return "timezone";
  const click = CLICK_KINDS.get(item.handlers?.click);
  if (click) return click;
  if ((item.unmodelledProps || []).includes("extendedMenu")) return "menu-button";
  const column = columnOf(item);
  if (column && !NON_FIELD_TYPES.has(item.itemType)) return underHeader(item, byName) ? "header-name" : "field";
  if (BUTTON_TYPES.has(item.itemType)) return "button";
  if (gen) return "generated";
  if (item.unreadItems) return "inline-controls";
  return isGrouping(item, parents) ? null : TYPED_KINDS.get(item.itemType) || "control";
}

// The attributes a layer declares as virtual: page code fills them, no column of the object does.
const VIRTUAL_COLUMN_TYPES = new Set(["VIRTUAL_COLUMN", 2]); // Terrasoft.ViewModelColumnType.VIRTUAL_COLUMN
const virtualAttributes = (eff) => new Set((eff?.attributes || []).filter((a) => VIRTUAL_COLUMN_TYPES.has(a.columnType)).map((a) => a.name));

// The card's items: every item of the mini page's merged layout, and every element a container declares inline, that the
// view mode shows. `eff` is the merged hierarchy (`mergeHierarchy`), `declared` what the layers declare
// (`declaredElements`); the base template's own items are left out, they belong to the template.
function viewItems(eff, modes, declared) {
  if (!modes.includes("view")) return [];
  const items = layoutItems(eff, declared);
  const byName = new Map(items.map((it) => [it.name, it]));
  const parents = new Set(items.map((it) => it.parent).filter(Boolean));
  const virtual = virtualAttributes(eff);
  const out = [];
  for (const item of items) {
    if (item.templateOwned || item.engineOnlyStub) continue;
    const shown = cardVisibility(item, byName);
    const kind = shown && kindOf(item, byName, parents);
    if (!kind) continue;
    const column = columnOf(item);
    out.push({ name: item.name, kind, column, ...shown, virtual: virtual.has(column), tag: item.tag || null, ...decorOf(declared.get(item.name)?.values) });
  }
  return out;
}
// The initialised menus no declared button serves: something else shows them, so they are elements of their own. A menu
// a declared button serves is that button's, whether the card shows the button or a layer hid or removed it.
function menusWithoutButton(layers) {
  const buttons = layers.flatMap((l) => [...declaredElements([l]).values()]).map((el) => decorOf(el.values));
  const served = (kind, column) => buttons.some((b) => b.menu === kind && b.menuColumn === column);
  return menusOf(layers).map((m) => ({ ...m, columns: m.columns.filter((c) => !served(m.kind, c)) })).filter((m) => m.columns.length);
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
function schemaReading(layers) {
  const d = topModes(layers);
  if (!d) return { declared: null, modesSource: "default", modeIssue: null };
  return {
    declared: d.modes,
    modesSource: "schema",
    modeIssue: d.unreadable ? `its top-layer \`MiniPageModes\` could not be read (${JSON.stringify(d.raw)}) — record the modes in manifest.previewPage.modes` : null,
  };
}
export function readViewMode({ bodies = [], eff = null, registrationModes = null } = {}) {
  const layers = readLayers(bodies);
  const fromRegistration = Array.isArray(registrationModes) && registrationModes.length > 0;
  const { declared, modesSource, modeIssue } = fromRegistration ? registrationReading(registrationModes) : schemaReading(layers);
  const modes = declared || [...DEFAULT_MODES];
  // Modes that could not be read decide nothing: no items, no card, and the run names the gap.
  const items = modeIssue ? [] : viewItems(eff, modes, declaredElements(layers));
  return {
    modes,
    modesSource,
    modeIssue,
    items,
    menus: !modeIssue && modes.includes("view") ? menusWithoutButton(layers) : [],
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

// Stand-derived text inside a row's code marks: it holds no backtick, nor the look-alike `esc` writes for one.
const codeText = (s) => String(s).replaceAll(/[`\u02CB]/g, "'");
const quote = (s) => "`" + codeText(s) + "`";
// A visibility condition as the plan prints it: `Attr` through `converter`, or the bare method.
const condition = (text) => String(text).split(" through ").map(quote).join(" through ");
const menuName = { Call: "Call", Email: "Email", LinkedEntities: "Linked records" };
const OPEN_TARGET = "target component not defined by the preview contract";
// A card field is a `crt.FieldView` view element, not an input: it hides itself when its value is empty.
const fieldView = (column) => "`" + FIELD_VIEW + "` bound to `$" + codeText(column) + "`";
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
    return [label, `${iconOnly(i, type, "")}, \`recordId: "$${codeText(i.menuColumn)}"\`; where it sits next to the field: ${OPEN_TARGET}`, PREVIEW_OPEN];
  }
  if (i.menu in COMMUNICATION) return [label, `${iconOnly(i, "crt.CommunicationMenuButton")}${COMMUNICATION[i.menu]}, \`recordId: "$Id"\``, PREVIEW_PROVISIONAL];
  return [label, `${iconOnly(i)}, \`clickMode: "menu"\`; its menu items: ${OPEN_TARGET}`, PREVIEW_OPEN];
}
// The elements no rule maps yet, by the word the plan names them with.
const OPEN_KIND_LABELS = Object.freeze({ "inline-controls": "Controls declared inline in", label: "Label", link: "Link", detail: "Related list", module: "Module" });
// The mapping row of one card element by its kind, before what page code adds to it.
function kindRow(i) {
  switch (i.kind) {
    case "field":
      return [`Field ${quote(i.column)}`, `${fieldView(i.column)} in the page's main container`, PREVIEW_PROVISIONAL];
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
      return [`${OPEN_KIND_LABELS[i.kind] || "Control"} ${quote(i.name)}`, OPEN_TARGET, PREVIEW_OPEN];
  }
}
// One mapping row per card element: [Classic element, Freedom target, status]. An element whose visibility or value
// page code decides says so whatever its kind, and is no plain mapping even when its target is known.
function itemRow(i) {
  const [element, target, status] = kindRow(i);
  const conditions = i.conditions || [];
  if (!conditions.length && !i.virtual) return [element, target, status];
  const shownWhen = conditions.length ? ` shown when ${conditions.map(condition).join(" and ")}` : "";
  return [
    `${element}${i.virtual ? " (virtual attribute)" : ""}${shownWhen}`,
    [target, ...(conditions.length ? ["the condition is page code — carry it through the behaviour analysis"] : []),
      ...(i.virtual ? ["page code fills the value, no column of the object holds it — port the method that sets it"] : [])].join("; "),
    status === PREVIEW_OPEN ? PREVIEW_OPEN : PREVIEW_PAGE_CODE,
  ];
}
export function previewMappingRows(preview) {
  const rows = preview.items.map(itemRow);
  for (const m of preview.menus) {
    rows.push([`Action menu ${menuName[m.kind] || m.kind} for ${m.columns.map(quote).join(", ")}`, OPEN_TARGET, PREVIEW_OPEN]);
  }
  // `MiniPageViewGenerator` hides every grid cell whose columns are all empty, in view mode, for the whole card.
  // `crt.FieldView` hides an empty value itself and a container whose field views are all empty hides too, so no
  // per-field binding or "is not empty" converter is emitted.
  if (rows.length) rows.push(["Empty fields hidden (every card cell whose columns are all empty)", "`" + FIELD_VIEW + "` hides an empty value and an all-empty container at run time — write no per-field binding or converter for it", PREVIEW_PROVISIONAL]);
  return rows;
}

// The preview reading the plan renders, from the manifest's declaration and the folded add mini page.
//   decl        manifest.previewPage
//   bundleOf    (schema) → { bodies, eff, readIssue } of that Classic mini page's bundle, or null when it is not
//               assembled; `readIssue` says why the bundle could not be read whole
//   addMini     the folded add mini page record (`{ schema }`) or null
// Returns null when there is nothing to say: no declaration and no add mini page that shows a card.
// The Classic mini page `manifest.previewPage` names (`{ schema }` or a bare name), or null.
function declaredSchema(decl) {
  const name = decl && typeof decl === "object" ? decl.schema : decl;
  return typeof name === "string" && name.trim() ? name.trim() : null;
}
// The Classic mini page's reading. A bundle that was not read whole says nothing about its card: `readIssue` alone.
function readBundle(bundle, registrationModes) {
  const reading = bundle.readIssue ? bundle : readViewMode({ ...bundle, registrationModes });
  return reading.readIssue ? { readIssue: reading.readIssue } : reading;
}
// The folded add mini page's own card, when the run has its bundle: `{ card, unread }` — its schema when its view mode
// shows a card, and its schema when the bundle could not be read (its own fold reports that).
function addMiniCard(addMini, bundleOf) {
  const bundle = addMini?.schema ? bundleOf(addMini.schema) : null;
  const reading = bundle ? readBundle(bundle) : {};
  return { card: reading.shows ? addMini.schema : null, unread: reading.readIssue ? addMini.schema : null };
}
export function resolvePreviewPage({ decl, bundleOf, addMini, entity, planQuestions }) {
  // `false` holds only while the assembled add mini page agrees: a bundle that shows a card contradicts it.
  if (decl === false) {
    const { card, unread } = addMiniCard(addMini, bundleOf);
    return { none: true, contradictedBy: card, unread };
  }
  const declared = declaredSchema(decl);
  const schema = declared || addMini?.schema || null;
  // The add mini page's own fold already reports a bundle it could not read.
  if (!schema || (!declared && addMini.specError)) return null;
  const bundle = bundleOf(schema);
  if (!bundle) return declared ? { schema, declared: true, unassembled: true } : null;
  const reading = readBundle(bundle, isPlain(decl) ? decl.modes : null);
  if (reading.readIssue) return { schema, declared: !!declared, ...reading };
  if (!declared && !reading.shows && !reading.modeIssue) return null;
  const folded = addMini?.schema === schema && !addMini.unfolded && !addMini.specError;
  // A declaration of another schema wins, but the add mini page's own card stays visible in the plan.
  const otherCard = declared && addMini?.schema && addMini.schema !== schema ? addMiniCard(addMini, bundleOf).card : null;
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
// `esc` already escapes the table pipe; a second escape would turn `\|` into `\\|` and split the cell. It also turns every
// backtick into U+02CB. A row's backticks are its own code marks, never the stand's text (`codeText`), so they come back.
const cell = (s, esc) => esc(String(s)).replaceAll("\u02CB", "`");

// The plan's "Preview page (hover card)" block. `esc` is the plan's own escaping of stand-derived text.
export function previewPagePlanLines(preview, esc = (s) => s) {
  if (!preview) return [];
  const head = "### Preview page (hover card)";
  if (preview.none && preview.contradictedBy) return [head, `- ⚠ \`manifest.previewPage: false\` is contradicted: the add mini page \`${esc(preview.contradictedBy)}\` in this run shows a hover card — declare it in \`manifest.previewPage\` and answer its question; when the object's registration does not list \`view\`, record its modes there (\`{ schema, modes }\`); or correct the bundle`, ""];
  if (preview.none && preview.unread) return [head, `- ⚠ The manifest records that the object has no Classic hover card (\`manifest.previewPage: false\`), but the bundle of the add mini page \`${esc(preview.unread)}\` could not be read to check it`, ""];
  if (preview.none) return [head, "- none — the manifest records that the object has no Classic hover card (`manifest.previewPage: false`), and no assembled mini page shows one", ""];
  const src = `\`${esc(preview.schema)}\``;
  const other = preview.otherCard ? [`- ⚠ The add mini page \`${esc(preview.otherCard)}\` shows a hover card too; this plan migrates only the declared ${src}`] : [];
  if (preview.unassembled) return [head, `- ⚠ Classic mini page ${src} is NOT assembled — put its bundle into \`manifest.miniPageSchemas\` so its view mode is read here`, ""];
  if (preview.readIssue) return [head, `- ⚠ The bundle of Classic mini page ${src} was NOT read: ${esc(preview.readIssue)}. Whether it shows a hover card is unknown until it is`, ""];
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

// The card elements the build cannot finish from the plan alone: the rows without a Freedom UI target and the elements
// page code shows or fills. One row with no evidence key, so it reads "confirm" until the build report accounts for each,
// and a page with only its fields built does not close the card.
function openRow(preview, esc) {
  const open = preview.rows.filter(([, , st]) => st === PREVIEW_OPEN).map(([c]) => c);
  const code = preview.rows.filter(([, , st]) => st === PREVIEW_PAGE_CODE).map(([c]) => c);
  if (!open.length && !code.length) return [];
  const notFolded = preview.folded ? "" : " The mini page is not folded, so its methods are in no coverage ledger: read the conditions from its bundle.";
  const parts = [open.length ? `${open.length} element(s) without a Freedom UI target (${open.map((c) => cell(c, esc)).join("; ")}) — list each as not built` : "",
    code.length ? `${code.length} element(s) shown or filled by page code (${code.map((c) => cell(c, esc)).join("; ")}) — port each condition and value, or record why not` : ""].filter(Boolean);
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
