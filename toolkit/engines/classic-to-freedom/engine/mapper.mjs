// Mapper. Pure Node module: EffectiveClassicPage (from engine.mjs)
// -> Freedom ChangeSet (viewConfigDiff / viewModelConfigDiff / modelConfigDiff + rule specs)
// + needsDecision[] for the judgment 20%.
import { VIEW_ITEM_TYPE, CONTENT_TYPE, DATA_VALUE_TYPE, resourceKey, HEADER_TOP_REGION } from "./engine.mjs";
import { ROLE as ITEM_ROLE_VALUES, MATCH, OWNER, SOURCE, MAPPING_ROWS, rowForItem, rowForItemType, resolveFeatureRow,
  widgetsByMatch, profileCardsByEntity, knownCardActions, FEATURE_CONNECTIONS,
  LIST_REGION, LIST_ROW_ACTIONS_PROPERTY, listRegionForContainer, listRowForItemType } from "./mapping-table.mjs";
import { resolveRowTarget, runCarries } from "./mapping-registry.mjs";
import { DEFAULT_REQUEST_PREFIX, normalizePrefix } from "./conventions.mjs";
import { BUTTON_REQUEST, CLOSE_PAGE_REQUEST, SAVE_RECORD_REQUEST } from "./process-page.mjs";
import { planSignalsOf } from "./plan-detectors.mjs";

// ---- ITEM-KIND DISPATCH (generator-mirrored) ---------------------------------------------------------------
// Classic identifies every element with ONE switch over `itemType` and treats "no itemType" as the field path
// (`ViewGeneratorV2.generateStandardItem` → default → `generateModelItem`). That switch now lives as DATA in
// `mapping-table.mjs` — one row per kind, carrying its role, its tier and (where there is one) its Freedom
// target — so the same rows serve the mapper, the `--verify` gate and the reference doc. The accessors below
// are the mapper's view onto those rows; their semantics are unchanged.
const ROLE = ITEM_ROLE_VALUES;
// The member NAME for a kind, so a typed ⚠ reads `RADIO_GROUP 'IsPrimary'` — the identity a reader can act on.
const ITEM_KIND_NAME = Object.fromEntries(Object.entries(VIEW_ITEM_TYPE).map(([k, v]) => [v, k]));
// The kind the schema stated, or null when it stated none. Null is not "unknown element": Classic reads a missing
// itemType as a field, and it is the one case where a name-shaped fallback applies (see `dropVerdict`).
const itemRole = (i) => (i?.itemType == null ? null : (rowForItem(i)?.role || ROLE.UNMAPPED));
export const itemKindName = (i) => (i?.itemType == null ? null : ITEM_KIND_NAME[i.itemType] || `itemType ${i.itemType}`);
// Pure decoration. Exported: the member ledger records it as `chrome` rather than letting it fall to `unaccounted`.
export const isDecorationItem = (i) => itemRole(i) === ROLE.DECOR;
// The role a KIND carries in the table, with NO fallback — `undefined` means no row lists that member. Exported for
// the coverage golden only: `itemRole`'s `|| ROLE.UNMAPPED` tail and `itemKindName`'s `|| \`itemType n\`` tail both
// return something truthy for a member that was never listed, so neither can witness a member dropped from the
// table. This accessor can, which is what lets the suite assert the 29-member coverage AC 2 claims instead of
// leaving it to a reader's tally.
export const itemRoleOf = (itemType) => rowForItemType(itemType)?.role;
export const ITEM_ROLES = ROLE;

// A classic primary-display label (caption `getPrimaryDisplayColumnValue`) shows the record's primary display value
// as a header title, which the Freedom form/mini page provides NATIVELY (its page title is bound to the entity's
// primary display column). Module scope because TWO passes need the SAME rule: the drop sweep treats it as
// accounted-for, and the table emitter must not build a `crt.Label` that duplicates the native page title.
const isPrimaryDisplayItem = (i) => /getPrimaryDisplayColumnValue/i.test(i.caption || "");

// Lesson #6 — structural preservation: the target container derives from the SOURCE container role.
// Classic left-profile / module area → Freedom SideAreaProfileContainer. `LeftModulesContainer` is the
// BaseModulePageV2 LEFT area that holds the profile islands (e.g. ContactContainer): a field nested
// under it (field → ContactContainer → LeftModulesContainer) must resolve to the profile, NOT collapse
// into a fallback tab. Adding it here is what routes those island fields to the side profile once the
// base template is seeded. Header stays separate (a WIDE header block → HeaderContainer, below).
const PROFILE_CONTAINERS = new Set(["ProfileContainer", "Header", "LeftModulesContainer"]); // classic → SideAreaProfileContainer
const FLAT_FALLBACK = "GeneralInfoTabContainer"; // where a field lands when its parent chain is unresolvable

// RV14 — the profile/left area is a STRUCTURAL role, not a fixed name. The known-name set above kept missing
// per-template variants (LeftModulesContainer was added after #18; CasePageV2's base uses `LeftContainer`).
// Derive it instead: a top-level base-template container (no parent, templateOwned) that is NOT a tab and NOT
// the tabs panel IS the side-profile anchor, whatever its name. A tabbed field returns at its tab before ever
// climbing this high, so reaching a top-level non-tabs container means the field belongs to the side profile.
// Union with the literal set so seed-less/fallback runs keep the old behaviour.
function deriveProfileAnchors(items) {
  const list = items || [];
  const anchors = new Set(PROFILE_CONTAINERS);
  const tabPanels = new Set(list.filter(i => i.isTab).map(i => i.parent).filter(Boolean)); // holders of tab children
  for (const i of list)
    if (!i.parent && i.templateOwned && !i.isTab && !i.bindTo && !tabPanels.has(i.name)) anchors.add(i.name);
  return anchors;
}

// F3 — resolve which Freedom region a field belongs to by CLIMBING the classic item tree from the
// field's parent: hitting Header/ProfileContainer => the side profile; hitting a tab => that tab;
// running off the tree (parent never defined) => unresolved (caller flags + falls back). This is
// what turns the old "everything flattens to one tab" into faithful tab placement.
// `tabTemplateOwned` = the owning tab's DEFINING insert came from a seed schema (so the Freedom template
// already provides it — don't re-synthesize even if a client schema re-captioned it). `groups` = the
// intermediate non-tab containers between the field and its tab (outermost→innermost), which the mapper
// rebuilds as ExpansionPanel (CONTROL_GROUP, itemType 15) / GridContainer, preserving classic grouping
// (e.g. a "Delivery" group) instead of flattening every field into one grid.
function resolveOwner(startParent, index, profileAnchors = PROFILE_CONTAINERS) {
  let parent = startParent, hops = 0; const groups = [];
  while (parent && hops++ < 32) {
    if (profileAnchors.has(parent)) return { kind: "profile", via: parent, groups: [...groups].reverse() };
    const p = index.get(parent);
    // `why` distinguishes the two unresolved causes so the caller's flag is accurate: the ancestor
    // name is not defined by ANY schema/template (missing seed) vs the chain is fully defined but never
    // reaches a profile/tab anchor (climbed to the page root — a wrong/incomplete seed).
    if (!p) return { kind: "unresolved", parent, why: "undefined-parent" };
    if (p.isTab) return { kind: "tab", tab: p.name, tabTemplateOwned: !!p.templateOwned, groups: [...groups].reverse() };
    groups.push(p); // intermediate container between the field and its tab/profile
    parent = p.parent;
  }
  return { kind: "unresolved", parent: startParent, why: "no-anchor" };
}
const tabGridName = (tab) => `${tab}Grid`;

// Some column types arrive from get-entity-schema-properties as the numeric Terrasoft DataValueType CODE rather
// than a name — inconsistently: on real stands Date comes as "8", Money as "6", the Decimal-precision variants as
// codes too. This map normalizes code → the internal type name the control mapping below switches on.
//
// DERIVED from the pinned `DATA_VALUE_TYPE` table (engine.mjs), never hand-listed: a code then cannot disagree
// with the enum the rest of the engine reads, and the map is complete, so a code is IDENTIFIED even when no
// Freedom control is mapped for it. Identification and mapping capability are separate concerns — a type with no
// analog falls to the loud field-control decision below, never to a wrong control.
const DVT_TYPE_NAME = {
  GUID: "guid", TEXT: "text", SHORT_TEXT: "shorttext", MEDIUM_TEXT: "mediumtext", MAXSIZE_TEXT: "maxsizetext",
  LONG_TEXT: "longtext", RICH_TEXT: "richtext", HASH_TEXT: "hashtext", SECURE_TEXT: "securetext",
  LOCALIZABLE_STRING: "text", METADATA_TEXT: "text",
  PHONE_TEXT: "phone", WEB_TEXT: "weblink", EMAIL_TEXT: "email", COLOR: "color",
  INTEGER: "integer", FLOAT: "float", FLOAT0: "float", FLOAT1: "float", FLOAT2: "float", FLOAT3: "float",
  FLOAT4: "float", FLOAT8: "float",
  MONEY: "money", MONEY0: "money", MONEY1: "money", MONEY3: "money",
  DATE_TIME: "datetime", DATE: "date", TIME: "time",
  LOOKUP: "lookup", ENUM: "enum", BOOLEAN: "boolean", IMAGELOOKUP: "imagelookup",
  // Identified, deliberately WITHOUT a field control HERE — but read the two sub-cases below, because they are
  // NOT the same thing and the earlier wording conflated them (verified against `ViewGeneratorV2.generateEditControl`,
  // CrtNUI 7.8.0 L2459-2532):
  //   * Classic RENDERS these, so classic field behaviour DOES exist to port: MAPPING -> `generateMappingEdit`
  //     (`Terrasoft.MappingEdit`, L2511-2512) and STAGE_INDICATOR -> `generateStageIndicator`
  //     (`Terrasoft.BaseProgressBar`, L2520-2521). Choosing the Freedom counterpart is the mapping task;
  //     until it lands, no control is asserted here — but the decision must not tell the operator
  //     there is nothing to port.
  //   * Classic THROWS `UnsupportedTypeException` for these (they have no case, so they hit `default` L2523-2529):
  //     BLOB, IMAGE, FILE, FILE_LOCATOR, COLLECTION, ENTITY, ENTITY_COLLECTION, CUSTOM_OBJECT, COMPOSITE_OBJECT,
  //     OBJECT_LIST, COMPOSITE_OBJECT_LIST, ENTITY_COLUMN_MAPPING_COLLECTION, LOCALIZABLE_PARAMETER_VALUES_LIST —
  //     and ALSO the upper-group entries HASH_TEXT, SECURE_TEXT, IMAGELOOKUP, LOCALIZABLE_STRING, METADATA_TEXT.
  //     Because it THROWS, a working classic page cannot carry such a column as a plain model item at all;
  //     encountering one is evidence of a custom generator, an item-level `dataValueType`, or a grid column.
  // So the two comment groups here document IDENTIFICATION only; what Classic renders is a different partition and
  // it does not line up with this split. `scalarControl` below decides the control, and this map decides nothing.
  MAPPING: "mapping", STAGE_INDICATOR: "stageindicator", BLOB: "blob", IMAGE: "image", FILE: "file",
  FILE_LOCATOR: "file", COLLECTION: "collection", ENTITY: "entity", ENTITY_COLLECTION: "entitycollection",
  CUSTOM_OBJECT: "customobject", COMPOSITE_OBJECT: "compositeobject", OBJECT_LIST: "objectlist",
  COMPOSITE_OBJECT_LIST: "compositeobjectlist",
  ENTITY_COLUMN_MAPPING_COLLECTION: "entitycolumnmapping", LOCALIZABLE_PARAMETER_VALUES_LIST: "parametervalues",
};
const DATAVALUETYPE_CODE = Object.fromEntries(Object.entries(DATA_VALUE_TYPE)
  .filter(([member]) => DVT_TYPE_NAME[member])
  .map(([member, code]) => [String(code), DVT_TYPE_NAME[member]]));
// An IMAGELOOKUP column (dataValueType 16, "Image link" → references SysImage) is the ONLY column crt.ImageInput
// can bind — NOT a binary Image, NOT a Text URL. Recognize it by normalized code or by name so an image field /
// generator-image can be bound concretely (and a non-IMAGELOOKUP source flagged, never silently mis-bound).
const isImageLookupType = (t) => { const s = String(t ?? "").toLowerCase(); return s === "imagelookup" || s === "image link" || s === "imagelink" || s === "16" || DATAVALUETYPE_CODE[s] === "imagelookup"; };
// clio's OWN readback names for the money/decimal/phone subtypes, mapped onto the tokens this file already handles.
// `EntitySchemaDesignerSupport.GetFriendlyTypeName` returns `Currency2` for DataValueType 6, `Decimal8` for 40 and
// `PhoneNumber` for 42, and `get-entity-schema-properties` reports those names verbatim — verified on a stand:
// Contact.Phone/MobilePhone/HomePhone read `PhoneNumber`, Product and Invoice read `Currency2`, Invoice reads
// `Decimal8`. None was a key here, so ordinary money, decimal and phone fields fell through to the loud
// `field-control` decision claiming their TYPE was not recognized — while the engine knew the type perfectly well
// and only did not know clio's spelling of it. Keys are lower-case because both callers lower-case first.
// `RichText` and `WebLink` are the two names in clio's map that already matched, so they are deliberately absent.
// This can only turn a false "unknown type" into the control the engine already picks for the same underlying type.
const CLIO_TYPE_ALIAS = {
  phonenumber: "phone",
  currency0: "money", currency1: "money", currency2: "money", currency3: "money",
  decimal0: "float", decimal1: "float", decimal3: "float", decimal4: "float", decimal8: "float",
};
// ONE normalization for both the control choice and the reader-facing type label — they diverged before on the
// numeric codes, and a label reading `Currency2` next to a control chosen for `money` is the same class of bug.
const normalizeDvt = (t) => CLIO_TYPE_ALIAS[t] || DATAVALUETYPE_CODE[t] || t;
// the two types whose VALUE must never reach an editable cleartext field. They are
// IDENTIFIED precisely (DVT_TYPE_NAME has entries for HASH_TEXT / SECURE_TEXT), so the generic `field-control`
// bucket — whose reason says the type "was not recognized" — was factually wrong about them AND truncated its
// column list at 12 entries, so on a dense page the secret column could be the one that is not named. Their own
// decision kind, and their own emitted control, keep the exposure legible instead of relying on that.
const SECRET_DVT = new Set(["hashtext", "securetext"]);
const secretTypeOf = (type) => {
  const t = normalizeDvt(String(type ?? "").toLowerCase());
  return SECRET_DVT.has(t) ? t : null;
};
// the stored-secret type of a resolved field column: only when no control was resolved and the column exists
const storedSecretType = (ctl, missingColumn, meta) => ((!ctl && !missingColumn) ? secretTypeOf(meta.type) : null);
// entity column dataType -> Freedom control (the DATA type decides the control).
function scalarControl(t) {
  // Keyed to what get-entity-schema-properties ACTUALLY returns (verified on-stand): most types arrive by NAME
  // (Boolean/DateTime/Integer/Float/Money/ShortText/MediumText/LongText/MaxSizeText/RichText); some core scalars
  // arrive as a numeric DataValueType code (Date "8", Money "6", Decimal "31", Phone "42", Web link "44", …) —
  // normalized above.
  //
  // COVERAGE is NOT Classic's own, and the earlier comment claiming it was is wrong in both directions (checked
  // against `ViewGeneratorV2.generateEditControl`, CrtNUI 7.8.0 L2459-2532): Classic RENDERS two types this table
  // gives no control (MAPPING L2511, STAGE_INDICATOR L2520), and Classic THROWS for five this table does map
  // (HASH_TEXT, SECURE_TEXT, IMAGELOOKUP, LOCALIZABLE_STRING, METADATA_TEXT — no case, so `default` throws at
  // L2523-2529). What this table actually encodes is "which types the engine can bind a Freedom control for",
  // which is a Freedom-side judgement; returning null raises the loud field-control decision so a human confirms
  // the control on-stand. Use BLOB as the exemplar of "Classic refuses to render it" — STAGE_INDICATOR is not one.
  t = normalizeDvt(t);
  if (t === "imagelookup") return { type: "crt.ImageInput", image: true }; // binds via `value`, not `control`
  if (t === "boolean") return { type: "crt.Checkbox" };
  if (t === "datetime") return { type: "crt.DateTimePicker", picker: "datetime" };
  if (t === "date") return { type: "crt.DateTimePicker", picker: "date" };
  // TIME is its own DataValueType (9) with its own classic control (`generateTimeEdit`).
  if (t === "time") return { type: "crt.DateTimePicker", picker: "time" };
  if (["integer", "decimal", "float", "money"].includes(t)) return { type: "crt.NumberInput" };
  if (["longtext", "maxsizetext", "richtext"].includes(t)) return { type: "crt.Input", multiline: true };
  if (["text", "shorttext", "mediumtext"].includes(t)) return { type: "crt.Input" };
  // GUID renders as a text edit in Classic, forced READ-ONLY (`generateEditControl` sets `enabled = false` on the
  // GUID branch before falling through to the text control); carry that, or the field invites editing a key the
  // classic page protected.
  if (t === "guid") return { type: "crt.Input", readOnly: true };
  // An ENUM column is a fixed value list, not an entity lookup (Classic: `generateEnumEdit`). `enumeration` rather
  // than `lookup`: a lookup carries a referenced schema and lookup actions, an enum carries neither, so marking it
  // a lookup would emit a spurious `lookup-no-ref` decision plus actions over an object that does not exist. The
  // value list comes from the column metadata, which is what the caller flags.
  if (t === "enum") return { type: "crt.ComboBox", enumeration: true };
  // COLOR is text-storage on a classic text edit. A Freedom colour component would be a design upgrade, not a
  // migration of what the classic page did.
  if (t === "color") return { type: "crt.Input" };
  // HASH / SECURE text are IDENTIFIED (they have a `DVT_TYPE_NAME` entry) but deliberately get NO control here.
  // Binding an encrypted or hashed column to a plain editable `crt.Input` would put a secret on a cleartext field
  // with no trace on the only reader-facing surface: `fieldTypeLabel` renders both as `Text`, indistinguishable
  // from an ordinary text column, so nothing would tell the operator what was just exposed. Falling through to
  // `null` raises the loud `field-control` decision instead, which is what AC 3 reserves for a type with no safe
  // field behaviour to port — the same treatment `blob`/`file` get. (NOT `stageindicator`: Classic renders that one
  // via `generateStageIndicator`, so it is not a peer here; see the COVERAGE note above.) The security argument is
  // now the SECONDARY reason to withhold a control — the primary one is that Classic's `generateEditControl` has no
  // case for HASH_TEXT/SECURE_TEXT either and throws `UnsupportedTypeException`, so no classic field existed to
  // port in the first place. The masked `crt.PasswordInput` (in the vendored component index) is what a field
  // Classic MASKS becomes; a hashed or encrypted column is not given it here, since Classic never rendered one.
  // Phone / Email / Web link are TEXT-storage columns carrying a FORMAT on the column (verified on-stand: Contact.
  // Phone/MobilePhone = 42, Account.Web = 44, Contact.Email = "Email"). The Freedom field is a plain crt.Input bound
  // to the column — the phone/email/web-link rendering is inherited from the column's format, there is NO field-level
  // format prop (verified on Applicant_FormPage: MobilePhone & Email are both plain crt.Input). Recognizing them keeps
  // the control right AND drops the spurious "type not recognized" field-control ⚠.
  if (["phone", "email", "weblink"].includes(t)) return { type: "crt.Input" };
  return null; // unknown scalar -> caller flags needsDecision (loud)
}
// control = the DATA type first; the classic `contentType` is only a PAGE control HINT, not the data type.
// It forces a lookup ONLY when the column really is one (has a `ref`) or when we have no entity type at all
// (fallback). A contentType-5 hint on a KNOWN scalar column with NO ref is NOT a lookup — the classic page just
// rendered a scalar via a picker, which is a read-only VALUE FROM A LINKED RECORD (linkedDisplay): keep the real
// data type (Email/Phone/Text) and flag the linked-value intent instead of mislabelling the control as a lookup.
function control(dataType, contentType, ref) {
  // `dataType` is tool/agent-assembled JSON — it can arrive as a NUMBER (this code expects Date as the
  // numeric code 8; see scalarControl). `(dataType || "").toLowerCase()` throws a TypeError on a number,
  // which escapes mapToFreedom → runMigration (called with no try/catch in migrate.mjs) and breaks the
  // documented "runMigration does NOT throw" contract. Coerce with String() first — mirrors fieldTypeLabel.
  const t = String(dataType ?? "").toLowerCase();
  if (t === "lookup") return { type: "crt.ComboBox", lookup: true };
  const scalar = scalarControl(t);
  if (contentType === CONTENT_TYPE.LOOKUP) {
    if (ref || !scalar) return { type: "crt.ComboBox", lookup: true }; // real lookup, or no entity type -> trust the hint
    return { ...scalar, linkedDisplay: true }; // scalar shown via a picker -> read-only value from a linked record
  }
  return scalar; // null -> caller emits a field-control decision
}

// Short, human data-type label for the design-spec Type column. Lookups are flagged by `ctl.lookup` (the
// caller adds the referenced object separately); Phone / Email / Web link come from the column FORMAT
// (DataValueType 42 / "Email" / 44 — Creatio stores them as text with a format), with a column-name fallback for
// when the type is missing; text carries its length when the column metadata provides it.
// The label a normalized type maps to ON ITS OWN, with no help from the resolved control. A TABLE and not an
// if-chain because every arm here is the same shape — one type in, one string out — and the chain had grown past
// Sonar's cognitive-complexity ceiling (S3776) the moment the two secret types were added, which is a signal that
// the branching carried no information. The arms that DO need the control, or the column name, stay as branches
// below, where the condition is the point.
//
// the two SECRET types are in here. `scalarControl` withholds a control for them on
// purpose, but the label fell through to plain `Text`, so the Layout table in `plan.md` — the verbatim operator
// deliverable — rendered an encrypted or hashed column indistinguishably from any other text column. The Type cell
// must never be able to read `Text` for one of these.
// The Type labels of a hashed / encrypted column: the plan's "(not migrated)" verdict, read by the field's
// deliverable status too.
const HASHED_TYPE_LABEL = "Hashed text (not migrated)";
const ENCRYPTED_TYPE_LABEL = "Encrypted text (not migrated)";
export const SECRET_TYPE_LABELS = new Set([HASHED_TYPE_LABEL, ENCRYPTED_TYPE_LABEL]);
const TYPE_LABEL = {
  phone: "Phone",
  email: "Email",
  weblink: "Web link",
  boolean: "Boolean",
  datetime: "Date/time",
  date: "Date",
  hashtext: HASHED_TYPE_LABEL,
  securetext: ENCRYPTED_TYPE_LABEL,
  integer: "Integer",
  decimal: "Decimal",
  float: "Decimal",
  money: "Decimal",
};
// The label inferred from the COLUMN NAME when the type is missing — a fallback, so it is consulted only after the
// type table has had its say, exactly as the original chain ordered them.
function labelFromColumnName(col) {
  if (/email/i.test(col)) return "Email";
  if (/phone|mobile/i.test(col)) return "Phone";
  return null;
}
// The label the resolved CONTROL implies, for the shapes the type alone does not name.
function labelFromControl(ctl, t, meta) {
  if (ctl.type === "crt.Checkbox") return "Boolean";
  if (ctl.type === "crt.PasswordInput") return "Masked text";
  if (ctl.picker === "datetime") return "Date/time";
  if (ctl.picker === "date") return "Date";
  if (ctl.multiline) return t === "richtext" ? "Rich text" : "Long text";
  return meta.length ? `Text (${meta.length})` : "Text";
}
function fieldTypeLabel(col, meta, ctl) {
  if (ctl.lookup) return "Lookup";
  // same normalization as scalarControl: numeric codes AND clio's friendly names
  const t = normalizeDvt(String(meta.type || "").toLowerCase());
  // SECRET TYPES FIRST — above the column-name fallback. The name heuristic maps /email/i to
  // "Email" and /phone|mobile/i to "Phone", so while these two sat in the generic TYPE_LABEL arm BELOW it, a
  // HASH_TEXT / SECURE_TEXT column named `UsrEmailHash`, `UsrMobilePinHash` or `UsrSecureEmail` printed in the
  // operator-facing Layout table as a migratable `Email` / `Phone` — the one label that must never be overridden
  // by a guess about the column's name, since the whole point of these two is that the value is NOT carried over.
  // The type is measured; the name is a guess. A measured secret type wins.
  if (SECRET_DVT.has(t)) return TYPE_LABEL[t];   // the SAME set `secretTypeOf` fails closed on - one source, no second list
  // Order preserved from the original chain: the three FORMAT-carried types (phone/email/weblink) beat the
  // column-name fallback, the fallback beats everything the control implies, and the remaining typed arms sit
  // in the same table as those three because the lookup cannot express a precedence between its own keys.
  if (t === "phone" || t === "email" || t === "weblink") return TYPE_LABEL[t];
  const byName = labelFromColumnName(col);
  if (byName) return byName;
  if (TYPE_LABEL[t]) return TYPE_LABEL[t];
  return labelFromControl(ctl, t, meta);
}

// Nearest existing entity columns to a (missing) bound column — ranked by longest shared substring (≥5 chars).
// Lets the "binds to a column not on the entity" decision name likely real columns (ASPAVFirepit → ASPFirepit /
// ASPPVFirepit) so the agent spots a rename/typo instead of getting a blind "unknown column".
function nearestColumns(col, cols, limit = 3) {
  const a = String(col).toLowerCase();
  const lcs = (x, y) => {
    let best = 0; const dp = new Array(y.length + 1).fill(0);
    for (let i = 1; i <= x.length; i++) { let prev = 0; for (let j = 1; j <= y.length; j++) { const t = dp[j]; dp[j] = x[i - 1] === y[j - 1] ? prev + 1 : 0; if (dp[j] > best) { best = dp[j]; } prev = t; } }
    return best;
  };
  return Object.keys(cols)
    .map((k) => [k, lcs(a, k.toLowerCase())])
    .filter(([, n]) => n >= 5)
    .sort((p, q) => q[1] - p[1])
    .slice(0, limit)
    .map(([k]) => k);
}
// BINDPARAMETER property -> [action, inverseAction] (rules are one-way -> always emit the inverse)
const PROP_ACTION = {
  Required: ["make-required", "make-optional"],
  Readonly: ["make-read-only", "make-editable"],
  Enabled: ["make-editable", "make-read-only"],
  Visible: ["show-element", "hide-element"],
};

// Standard-feature knowledge now lives in the SHARED MAPPING TABLE (`mapping-table.mjs`, the FEATURE rows): the
// same rows serve this mapper, the `--verify` gate's component types and the registry check. `FEATURE_CATALOG` is
// kept as a DERIVED view, keyed by the row's schema suffix, because it is the shape this engine's callers and
// goldens already read — the data has one home, not two.
export const FEATURE_CATALOG = Object.fromEntries(MAPPING_ROWS
  .filter((r) => r.match.by === MATCH.SCHEMA_SUFFIX && r.meta?.feature)
  .map((r) => [r.match.schemaNameSuffix, featureView(r)]));
// A feature ROW rendered in the shape the detail mapper consumes. `note` (singular) is the row's `notes`: the
// wording reaches the plan verbatim, so it is deliberately not reworded on the way through.
function featureView(r) {
  return { feature: r.meta.feature, freedom: r.meta.freedom, uiShape: r.meta.uiShape || r.uiShape || "list",
    templateProvided: !!r.meta.templateProvided, note: r.notes || null, componentType: r.verify?.componentType || null,
    requiresRegistry: !!r.meta.requiresRegistry, titled: !!r.meta.titled,
    // the structured {kind,id} gate intent, surfaced verbatim from the row so a caller resolves a
    // package/feature prerequisite BY KIND instead of parsing it out of `note`/`freedom`. null when the row gates
    // nothing (a plain component).
    gate: r.gate || null };
}
// Freedom grid model (the confirmed target convention): the left profile island is a SINGLE-column grid;
// tab/group containers are TWO columns. Classic pages use a 24-column grid, so classic field coordinates are
// CONVERTED into the target grid (see layoutConfig below) — NOT dumped verbatim. Dumping classic 24-col
// coordinates into a native 2-col Freedom container overflows (e.g. column 13 in a 2-track grid) and breaks
// the input layout — the recurring "input grid broken" build defect.
const GRID_2 = ["minmax(32px, 1fr)", "minmax(32px, 1fr)"];
const GRID_1 = ["minmax(32px, 1fr)"];
// a genuinely WIDE multi-column classic Header block (>1 col, flagged as a layout-type decision) keeps the
// full 24-col grid so its multi-column arrangement survives 1:1.
const GRID_24 = Array.from({ length: 24 }, () => "minmax(32px, 1fr)");
// The header/analytical widget catalog, the embedded-profile-card catalog and the standard card-action list now
// live in the SHARED MAPPING TABLE (`mapping-table.mjs`), where their `crt.*` types are checked against the
// component registry like every other row. What stays here are DERIVED VIEWS in the shapes this mapper's builders
// already consume, so the data has one home without rewriting the builders around it.
const WIDGET_BY_MODULE = widgetsByMatch(MATCH.MODULE_KEY);
const WIDGET_BY_CONTAINER = widgetsByMatch(MATCH.CONTAINER_NAME);
const PROFILE_CARD_BY_ENTITY = profileCardsByEntity();
const KNOWN_ACTION_ITEMS = knownCardActions();
// The profiled entity from the profile SCHEMA NAME — last-resort only, and deliberately narrow: `Account` and
// `Contact` are the two unambiguous OOTB families (AccountProfileSchema / ClientContactProfileSchema). A name
// like `RequesterProfilePage` or `UserProfilePage` says nothing reliable about the entity, so it stays
// unresolved and the mapper raises a decision instead of guessing a component that would render empty.
function guessProfiledEntity(schemaName) {
  const m = /(Account|Contact)Profile/.exec(schemaName || "");
  return m ? m[1] : null;
}
// STRUCTURAL recognition (not a name list): the module carries `masterColumnName` DIRECTLY on its
// viewModelConfig, is not the actions/DCM dashboard shape (which nests masterColumnName under
// dashboardConfig), and is not a module the widget catalog already owns. This is why ONE rule covers every
// embedded profile on every site — the pattern is uniform even when each site names its schemas differently.
function isProfileCardModule(c) {
  if (!c.masterColumnName || c.hasDashboardConfig) return false;
  return !(WIDGET_BY_MODULE[c.key] || WIDGET_BY_MODULE[c.moduleName] || WIDGET_BY_MODULE[c.schemaName]);
}
// a record-scoped CARD WIDGET (a small indicator/chart from SysWidgetDashboard) is recognised
// STRUCTURALLY by the two coordinates the migrator needs to convert it: BOTH `recordId` (the SysWidgetDashboard
// record) and `widgetKey` (which widget in it) must be present. A module missing EITHER cannot be converted, so
// it is deliberately NOT a card widget and keeps the old generic `component` decision (no silent drop). A module
// the widget catalog already owns is excluded so a known base-chrome widget is never mistaken for a card widget.
// Recognition is by the two COORDINATES, not by `moduleName`: in a classic body only a CardWidgetModule carries
// both `recordId` and `widgetKey` on `viewModelConfig`, so the name is intentionally not re-checked here — a
// differently-named module carrying both coordinates is a card widget by construction. This name-independence is
// documented in `references/classic-to-freedom-mapping.md` ("Recognise it") and pinned by a golden test.
function isCardWidgetModule(c) {
  if (!c?.recordId || !c?.widgetKey) return false;
  // Mutually exclusive with isProfileCardModule: a module that ALSO carries
  // `masterColumnName` is a linked-record PROFILE CARD, handled by mapProfileCards — which runs BEFORE mapWidgets
  // and accounts for the key. Without this guard such a module would satisfy BOTH predicates and get a profile-card
  // decision AND a card-widget decision (a double decision R1 forbids), because mapWidgets never sees
  // mapProfileCards' accountedFor. Genuine card widgets carry no `masterColumnName`, so this excludes ONLY the
  // ambiguous overlap and lets the profile-card phase win — never a real card widget.
  if (isProfileCardModule(c)) return false;
  return !(WIDGET_BY_MODULE[c.key] || WIDGET_BY_MODULE[c.moduleName] || WIDGET_BY_MODULE[c.schemaName]);
}

// A base (template-owned) field a CLIENT schema RECONFIGURED (hid / moved / re-laid-out) is excluded from the payload
// as template context — but the delta is KNOWN, so emit it as a CONCRETE applied override (what to change on the base
// field), not a punt. CHILD pages build these inline (no override list). Extracted from mapToFreedom for Sonar CC 15.
function computeBaseFieldOverrides(eff, isChildPage) {
  const overrides = [];
  if (isChildPage) return overrides;
  for (const f of eff.fields.filter((x) => x.templateOwned && x.schemaTouched)) {
    const hidden = f.visible === false;
    const lay = f.layout || null;
    const parts = [];
    if (hidden) parts.push("hide it");
    if (lay && (lay.column != null || lay.row != null)) {
      const rowPart = lay.row != null ? `, row ${lay.row}` : "";
      const spanPart = lay.colSpan != null ? ` (span ${lay.colSpan})` : "";
      parts.push(`move to column ${lay.column ?? "?"}${rowPart}${spanPart}`);
    } else if (lay) parts.push("re-lay-out (position changed)");
    const change = parts.join("; ") || "reconfigured (delta not concretely readable — inspect the client schema)";
    overrides.push({ field: f.bindTo || f.name, hidden, layout: lay, change });
  }
  return overrides;
}

export function mapToFreedom(eff, opts = {}) {
  const cols = opts.entityColumns || {};       // { column: dataType }
  // #5/#13 — localizable strings from the manifest (page + detail resources). Lets the mapper resolve a
  // classic `Resources.Strings.X` caption to its real localized text instead of shipping an opaque key.
  const resources = opts.resources || {};
  const resolveText = (raw) => {
    if (!raw) return null;
    const key = resourceKey(raw);
    return resources[key] ?? resources[raw] ?? null;
  };
  // Produce a Freedom caption VALUE from a classic caption reference: the resolved literal text if the
  // manifest carries the string, else the `$`-binding as-is, else a synthesized key from the fallback
  // name. `resolved` gates whether the caller still flags it for manual resolution (#5/#13).
  // user-visible text on the page must be a LOCALIZABLE BINDING, never an inline literal (clio
  // rejects hardcoded page text; AGENTS.md). So a caption returns the `$Resources.Strings.<key>` BINDING for
  // the page body, plus the display `text` for the PLAN ONLY, registered in `resourceStrings` so the agent
  // knows what to author. `key` = the ORIGINAL classic resource key when the schema had one, else a
  // synthesized `<name>Caption`. `resolved` = the text is known (no manual decision needed).
  const resourceStrings = {}; // resource key -> default-language text: the map the agent registers at build
  // The same keys -> { culture: text } in every culture Classic holds (only when the manifest carries
  // `resourceStrings`), and -> the Classic string each text was read from ("page · Key" / "<DetailSchema> · Key").
  const pageCultures = opts.resourceStrings || null;
  const resourceCultures = {};
  const resourceSources = {};
  const registerText = (key, t) => {
    resourceStrings[key] = t.text;
    if (t.cultures) resourceCultures[key] = t.cultures;
    resourceSources[key] = t.source;
  };
  // A page string by its Classic key or `Resources.Strings.` reference: its key, text, cultures and source, or null.
  const pageText = (raw) => {
    if (!raw) return null;
    const key = resources[resourceKey(raw)] == null ? raw : resourceKey(raw);
    if (resources[key] == null) return null;
    return { key, text: resources[key], cultures: pageCultures?.[key] ?? null, source: `page · ${key}` };
  };
  const captionKey = (raw, fallbackName) => raw
    ? resourceKey(raw)
    : (fallbackName || "") + "Caption";
  const caption = (raw, fallbackName) => {
    const key = captionKey(raw, fallbackName);
    const hit = pageText(raw) ?? pageText((fallbackName || "") + "Caption");
    const text = hit?.text ?? null;
    if (hit) registerText(key, hit);
    return { binding: "$Resources.Strings." + key, text, key, resolved: text != null, synthesized: !raw };
  };
  // #11(ii)/B2 — parsed detail-schema info { name: { entity, columns } } from the manifest, so a detail's
  // real child entity + list columns are known (and auto-named SchemaNDetail details get resolved).
  const detailSchemas = opts.detailSchemas || {};
  // parsed EMBEDDED PROFILE schemas { "AccountProfileSchema": { entity, columns } } from the
  // manifest, so a profile card's profiled entity and the columns it displayed are known facts, not guesses.
  const profileSchemas = opts.profileSchemas || {};
  // #5/#13 (fields) — entity column TITLES { column: "Mobile phone" } from get-entity-schema-properties, so a field's
  // LABEL is the human title, not the raw column code. Falls back to the page resources, then the code.
  const columnTitles = opts.columnTitles || {};
  // entityColumns entries may be a plain dataType STRING (back-compat) OR an object { type, length, ref, title }
  // (from get-entity-schema-properties) — the richer form lets the design-spec Type column show "Text (250)" and a
  // lookup's referenced object "Lookup (Contact)".
  const colMeta = (col) => { const v = cols[col]; return (v && typeof v === "object") ? v : { type: v || null }; };
  const labelFor = (col) => columnTitles[col] ?? resolveText(col) ?? resolveText(col + "Caption") ?? colMeta(col).title ?? null;
  // A field with no entity column behind it has no column title to auto-label from: its label is the Classic page
  // string, in every culture — the one its own caption names (`config.caption`, then `labelConfig.caption`), else
  // the one named after the field. Null for a column-bound field, and when the entity columns are not known.
  const pageLabelFor = (col, caption) => {
    if (!Object.keys(cols).length || cols[col] != null || columnTitles[col] != null) return null;
    return pageText(caption) ?? pageText(col) ?? pageText(col + "Caption");
  };
  // Name-bound field inserts → fields. Here, not in `mergeHierarchy`: that never receives `entityColumns`.
  eff = promoteNameBoundFields(eff, cols);
  const needsDecision = [];
  const accountedFor = new Set();

  // F9: migrate only the page's OWN content, not the platform template chain seeded for layout.
  // `fromTemplate` elements (e.g. BaseEntityPage's framework methods, base-template details) are
  // context — kept in eff.items for ancestry routing, but excluded from the payload. The full layout
  // tree (index below) still uses ALL items so base containers resolve. `baseContextExcluded` reports
  // the counts so the exclusion is transparent, not silent.
  const notTpl = (x) => !x.fromTemplate;                          // keyed categories + removals
  // F9: the MAIN / TYPED record pages migrate only the CLIENT layer — the chosen Freedom form template already
  // ships the base fields, so `templateOwned` fields are context, not payload. A CHILD edit page is different:
  // it is rebuilt as its OWN page on a mini / grid template that ships NO entity fields, so the child's base-page
  // fields (entity-column-bound, defined in the child's base `*Page` that lands in the seed chain) ARE its content
  // and MUST be built + counted (else a standard child folds to 0 fields and the template threshold undercounts).
  // Framework chrome (templateOwned but NOT column-bound — BaseModulePageV2/BasePageV2 containers/actions) stays
  // suppressed for children too. (Variant B.)
  const isChildPage = !!opts.isChildPage;
  const isContentField = (f) => !f.templateOwned || (isChildPage && !!f.bindTo);
  // An image/photo item is emitted by mapImages as a crt.ImageInput — it must NOT ALSO be emitted here as a plain
  // field. A generator/name-detected image with an explicit off-entity `bindTo` (a cross-datasource photo) otherwise
  // leaked a phantom crt.Input for its column (+ a PDS.<col> attribute), duplicating the widget and — since the
  // image's own value fell to a FILL — leaving a dangling binding. Exclude image-item names from the field payload
  // (the field-projection lacks the `generator`, so match by the item name resolved from eff.items).
  const imageItemNames = new Set((eff.items || []).filter(isImageItem).map((i) => i.name));
  const payloadFields = eff.fields.filter((f) => isContentField(f) && !imageItemNames.has(f.name));
  // A base (template-owned) field a CLIENT schema RECONFIGURED (hid / moved / re-laid-out it) is excluded from
  // the payload as template context, so its client override would silently vanish. This is NOT a decision to
  // punt — the delta is KNOWN, so emit it as a CONCRETE applied override (what to change on the existing base
  // field). The build just applies it; the parallel-analog build does not re-create the field, it modifies the
  // template's copy. Only when the change can't be read concretely does `change` fall back to "reconfigured".
  // For a CHILD page these base fields are now built inline (isContentField above), so there is NO separate
  // override list — the reconfiguration rides the built field.
  const baseFieldOverrides = computeBaseFieldOverrides(eff, isChildPage);
  const payloadRules = eff.rules.filter(notTpl);
  const payloadDetails = eff.details.filter(notTpl);
  const payloadMethods = eff.methods.filter(notTpl);
  const payloadComponents = (eff.components || []).filter(notTpl);
  const baseContextExcluded = {
    fields: eff.fields.length - payloadFields.length,
    rules: eff.rules.length - payloadRules.length,
    details: eff.details.length - payloadDetails.length,
    methods: eff.methods.length - payloadMethods.length,
    components: (eff.components || []).length - payloadComponents.length,
  };

  const index = new Map((eff.items || []).map(i => [i.name, i])); // layout tree for F3 routing (never null)
  const profileAnchors = deriveProfileAnchors(eff.items);         // RV14 — structural side-profile anchors
  const ctx = { eff, cols, resources, resolveText, caption, pageText, registerText, detailSchemas, profileSchemas, columnTitles, recordColumns: opts.recordColumns || {}, pageParameters: opts.pageParameters || new Set(), likelyParameters: opts.likelyParameters || new Set(), colMeta, labelFor, pageLabelFor,
    index, profileAnchors, payloadFields, payloadDetails, isMiniPage: !!opts.isMiniPage,
    componentAvailable: opts.componentAvailable || (() => false), registrySource: opts.registrySource || null,
    registryUnindexedVersion: opts.registryUnindexedVersion || null, featureStatus: opts.featureStatus || (() => null),
    // the run's component registry `{ index, version, source }` (migrate.mjs `runRegistryFor`), or null: decides
    // whether a row's version-gated `upgrade` target is emitted (crt.RadioGroup) or its fallback `target`.
    registry: opts.registry || null,
    // the namespace every custom request this page emits is named in (see `freedomRequest`)
    requestPrefix: normalizePrefix(opts.requestPrefix) || DEFAULT_REQUEST_PREFIX,
    // a process page's buttons (process-page.mjs `processButtonMap`): Classic element name → the Freedom buttons it becomes
    processButtons: opts.processButtons instanceof Map ? opts.processButtons : new Map() };
  // ---- fields (3-part binding) routed into a shared container builder (tabs/groups/islands, emitted once) ----
  const containers = createContainers(ctx);
  const F = mapFields(ctx, containers);
  F.needsDecision.forEach(d => needsDecision.push(d));
  F.accountedFor.forEach(a => accountedFor.add(a));

  // ---- rules ---- (pass ALL known element names so a rule targeting a tab/group/container — not just a field —
  // is recognised as a valid target, not mis-flagged as "no field for it")
  const _r = mapRules(payloadRules, payloadFields, new Set((eff.items || []).map(i => i.name)), eff.entity);
  const { pageBusinessRules, entityBusinessRules } = _r;
  _r.needsDecision.forEach(d => needsDecision.push(d));

  // ---- details: STANDARD features (A3 → Freedom analog) vs genuine custom details (Expanded list) ----
  const D = mapDetails(ctx, containers, F.profileRegion);
  D.needsDecision.forEach(d => needsDecision.push(d));
  D.accountedFor.forEach(a => accountedFor.add(a));
  // details a customer or vendor template layer declares: not this page's own, yet part of what its users saw
  const inheritedDetails = inheritedLayerDetails(eff);
  const inheritanceUnchecked = uncheckedTemplateDetails(eff.details);
  inheritanceUnchecked.forEach((name) => needsDecision.push({ kind: "detail-inheritance-unchecked", item: name,
    reason: `detail '${name}' comes from a template layer whose \`pkg\` names no package, so whether a customer or vendor layer declares it was NOT checked — supply the layer's package, then decide it like an inherited detail` }));
  inheritedDetails.forEach((d) => needsDecision.push(inheritedDetailDecision(d, chainIsComplete(eff))));
  inheritedDetails.filter((d) => d.conditions.length).forEach((d) => needsDecision.push(inheritedConditionDecision(d)));

  // ---- embedded profile cards (linked-record blocks) → the Freedom side profile ----
  const _pc = mapProfileCards(ctx);
  const profileCards = _pc.profileCards;
  _pc.needsDecision.forEach(d => needsDecision.push(d));
  _pc.accountedFor.forEach(a => accountedFor.add(a));

  // ---- Moment 4: header/analytical widgets → Freedom analogs (base-provided are NOTED, not dropped) ----
  const _w = mapWidgets(eff, { signals: opts.signals, ownSignals: opts.ownSignals, isChildPage, index, profileAnchors });
  const { widgets, chromeWidgets, dcmActive, cardWidgets, baseTabsNotMigrated } = _w;
  _w.needsDecision.forEach(d => needsDecision.push(d));
  _w.accountedFor.forEach(a => accountedFor.add(a));

  // ---- Moment 4b: the on-save duplicate check — invisible in the page body, so driven by the on-stand signal ----
  mapDedupOnSave({ signals: opts.signals, ownSignals: opts.ownSignals, isChildPage }).forEach(d => needsDecision.push(d));

  // ---- a page an EARLIER migration already built a twin of (`manifest.siblingOf`) — reuse, share or separate ----
  mapSiblingPage(opts.siblingOf).forEach(d => needsDecision.push(d));

  // ---- image / photo components → a REAL crt.ImageInput element (view+viewModel+model diffs) ----
  const _img = mapImages(eff, ctx, F);
  const images = _img.images;
  _img.needsDecision.forEach(d => needsDecision.push(d));
  _img.accountedFor.forEach(a => accountedFor.add(a));
  // merge the image element's attribute + column into the field sinks so the view-model / model configs carry them.
  Object.assign(F.attributes, _img.attributes);
  Object.assign(F.pdsColumns, _img.pdsColumns);

  // ---- Moment 5: card actions / ACTIONS menu → Freedom card actions (B7) ----
  const _ca = mapCardActions(eff);
  const cardActions = _ca.cardActions;
  _ca.needsDecision.forEach(d => needsDecision.push(d));
  _ca.accountedFor.forEach(a => accountedFor.add(a));

  // feature toggles / charts / methods → handler stubs / removals / referenced modules
  // a method a mapped component carries (its settings moved into the component) is not a handler to port
  const _rl = mapRemainingLogic(eff, payloadMethods.filter((m) => !D.carriedMethods.has(m.name)), payloadComponents);
  const handlerStubs = _rl.handlerStubs;
  const standardMethodsFiltered = _rl.standardMethodsFiltered;
  _rl.needsDecision.forEach(d => needsDecision.push(d));
  // the page writes data while it opens: the plan names it and every browser check keeps to edit mode
  const dataWritesOnOpen = [...writesOnOpen(payloadMethods), ...declaredOpenWrites(opts.openWrites)];

  // ---- imperative MEMBERS read in full, rather than for their names at most (attributes) or not at all
  // (messages / mixins / the full define() dep list) ----
  mapImperativeMembers(eff, cols, F.pageAttributes).needsDecision.forEach(d => needsDecision.push(d));

  // ---- Fix 2: LOUD unmapped-component drop ----
  const _drop = mapUnmappedDrop(eff, accountedFor, F.configGaps);
  _drop.needsDecision.forEach(d => needsDecision.push(d));
  // structure another builder owns (tabs / groups / details / scaffolding) — accounted for, not dropped
  _drop.structural.forEach(a => accountedFor.add(a));
  // Decoration is deliberately NOT added to `accountedFor` — that set means a Freedom artifact exists, and none
  // does. The ledger classifies it independently, via `isDecorationItem`.

  return {
    entity: eff.entity,
    // structural (tab + grid containers) first so field inserts resolve their parentName.
    viewConfigDiff: [...containers.structural, ...F.viewConfigDiff, ...(_img.viewConfigDiff || [])],
    viewModelConfigDiff: [{ operation: "merge", path: ["attributes"], values: F.attributes }],
    modelConfigDiff: [{ operation: "merge", path: ["dataSources", "PDS", "config", "attributes"], values: F.pdsColumns }],
    pageBusinessRules, entityBusinessRules, details: D.details, handlerStubs, standardMethodsFiltered, needsDecision,
    writesOnOpen: dataWritesOnOpen,
    // the page facts the plan-time detectors read (plan-detectors.mjs)
    planSignals: planSignalsOf(eff, payloadMethods, bodiesRun, D.details),
    ruleSourceCount: payloadRules.length, // # of declarative page/entity rule DEFINITIONS considered (before mapping) — lets a caller detect "rules existed but none mapped into Logic"
    // resource strings the page bindings reference (`$Resources.Strings.<key>` → default text): the
    // map the agent registers at build time. viewConfigDiff carries only bindings, never inline user text.
    resources: resourceStrings,
    // per-culture Classic values of those keys (present only for keys the manifest carried in every culture)
    resourceCultures,
    // the Classic string behind each key: "page · <Key>" or "<DetailSchema> · <Key>"
    resourceSources,
    // standard Creatio features replaced by their Freedom analog (A3) — NOT generic details.
    standardFeatures: D.standardFeatures,
    // standard features the run has no evidence to build (see `withheldFeature`): a Layout row each, nothing built.
    withheldFeatures: D.withheldFeatures,
    // details declared by a customer or vendor template layer (not the platform base): an "inherited — decide" row each
    inheritedDetails,
    // template details whose layers name no package, so inheritance could not be checked for them
    inheritanceUnchecked,
    // embedded profile cards (a compact card of a LINKED record) → the Freedom side profile: the native
    // compact-profile component wired by `referenceColumn`, or the read-only-fields island fallback.
    profileCards,
    // header/analytical widgets recognised → Freedom analogs (base-provided flagged).
    widgets,
    // DCM present for THIS page's entity (scoped: a child edit page does not inherit the parent's case) — the
    // coverage builder gates the case-bar / Next-steps deliverable rows on this, not on the raw inherited signal.
    dcmActive,
    // record-scoped CARD WIDGETS (SysWidgetDashboard indicators) with their coordinates (widgetKey +
    // recordId) and resolved region: the agent groups them by recordId and converts each group via the migrator's
    // ConvertCardWidgetsProcess, placing the returned Freedom element — never hand-building a chart.
    cardWidgets,
    // inherited base-template chrome (e.g. empty Recommendations container) — hidden from the plan, kept for inspection.
    chromeWidgets,
    // tabs the Classic base page shows only on a condition the page's code cannot tell: named, never built or gated.
    baseTabsNotMigrated,
    // image/photo components (generator-based) → Freedom image component.
    images,
    // base (template-provided) fields a client schema reconfigured (hide/move) — CONCRETE overrides to APPLY
    // onto the template's field (the build does not re-create base fields), not a decision to confirm.
    baseFieldOverrides,
    // "wide" ⇒ the Classic page has a populated Header block → recommend the top-area Freedom template.
    headerLayout: F.headerLayout,
    // card actions / ACTIONS-menu items to wire as Freedom card actions (B7).
    cardActions,
    // tier B — a table-emitted element's `clicked` request and the classic method behind it. The element
    // IS built; this is the wiring a build agent still has to author, published rather than left implicit.
    requestHandlers: F.requestHandlers,
    // The elements the shared mapping table emitted, so the design spec, the published `componentTypes` and the
    // `--verify` gate all speak about the same set the ChangeSet carries.
    tableElements: F.tableElements,
    // referenced UI modules pulled via define() deps — rendered UI outside the page-schema migration unit.
    referencedModules: eff.referencedModules || [],
    // F9: how many effective elements were platform-template context excluded from the payload.
    baseContextExcluded,
    // The mapper's OWN record of which classic elements it produced something for. `mapUnmappedDrop` already
    // relies on it to decide what silently vanished; the member ledger needs the same evidence, and re-deriving
    // it from `viewConfigDiff` gets it wrong (a tab becomes a structural container under a different name, a
    // detail is keyed by its schema, not its diff-item name) — which shows up as the ledger crying wolf over
    // elements that ARE mapped. One source of truth, consumed by both.
    // explicit comparator, not Array#sort's default: the ledger consumes this list, and a golden test asserts
    // byte-identical output across two runs of the same manifest.
    accountedFor: [...accountedFor].sort((a, b) => String(a).localeCompare(String(b))),
  };
}

// Container builder: emits each classic tab / group / profile-island as a Freedom container ONCE (tracking
// what's emitted) and accumulates them in `structural`. ensure* route their decisions/accountedFor into the
// CALLING phase's sinks (nd array, accounted Set) so needsDecision order matches the original single pass —
// fields and details share ONE builder (a detail-only tab must still be emitted).
// The tab component and its caption form, in ONE place (both were wrong together, so they stay together).
// A tab caption MUST be `#ResourceString(Key)#`; `$Resources.Strings.*` does not render on a tab — the same rule
// `./references/classic-to-freedom-mapping.md` states for tab / card-toggle-panel captions.
const TAB_COMPONENT = "crt.TabContainer";
const tabCaption = (c) => (c?.key ? `#ResourceString(${c.key})#` : c?.binding || "");
function createContainers(ctx) {
  const { index, caption } = ctx;
  const structural = [];            // tab + tab-grid container inserts (emitted once, only when used)
  const emittedTabs = new Map();    // tab -> resolved parent container for routed fields
  const emittedGroups = new Map();  // group name -> inner container fields route into (emitted once)
  const emittedIslands = new Map();
  function ensureTab(tab, templateOwned, nd, accounted) {
    if (emittedTabs.has(tab)) return emittedTabs.get(tab);
    accounted.add(tab);
    let parentName;
    if (templateOwned) {
      // F9×F3: a BASE-TEMPLATE tab (e.g. ESNTab) has its own equivalent on the Freedom page: a tab the chosen
      // template ships, or the one the plan builds for its widget. Synthesizing a fresh tab here would duplicate
      // it. Route the field to that tab and flag placement; never emit a new tab/grid for a template-owned tab.
      parentName = tab;
      nd.push({ kind: "base-tab-placement", item: tab,
        reason: `payload field(s) target base-template tab '${tab}' — place into its equivalent on the Freedom page (do NOT create a second tab for it); confirm the target container` });
    } else {
      // client-owned tab: the page defines it, so we build it. Its grid holds the routed fields.
      parentName = tabGridName(tab);
      const tItem = index.get(tab);
      const c = caption(tItem?.caption, tab);
      structural.push(
        // A tab is a `crt.TabContainer` under `Tabs.items`: the component registry carries crt.TabContainer
        // ("Single tab within a TabPanel") and crt.TabPanel, and a real tab insert reads
        // `{parentName:"Tabs", propertyName:"items", values:{type:"crt.TabContainer", items:[], caption:"#ResourceString(K)#"}}`.
        // The caption is a `#ResourceString(K)#`: a `$Resources.Strings.*` caption does not render on a tab.
        { operation: "insert", name: tab, parentName: "Tabs", propertyName: "items",
          values: { type: TAB_COMPONENT, items: [], caption: tabCaption(c), iconPosition: "only-text", visible: true } },
        { operation: "insert", name: parentName, parentName: tab, propertyName: "items",
          values: { type: "crt.GridContainer", columns: GRID_2 } },
      );
      // flag only when the caption is NOT resolved to real text (synthesized key, or an unresolved key
      // because no manifest.resources was supplied). A resolved literal caption needs no decision (#5/#13).
      if (!c.resolved) nd.push({ kind: "tab-caption", item: tab,
        reason: c.synthesized
          ? `synthesized caption key '${c.key}' — classic caption not in model; author the localized string for it`
          : `tab caption '${c.key}' is an unresolved resource key — pass the schema's localizable strings as manifest.resources to resolve it, or confirm the real label` });
    }
    accounted.add(parentName);
    emittedTabs.set(tab, parentName);
    return parentName;
  }
  function ensureGroup(g, parentName, nd, accounted) {
    if (emittedGroups.has(g.name)) return emittedGroups.get(g.name);
    accounted.add(g.name);
    let inner;
    // A CONTROL_GROUP is a collapsible crt.ExpansionPanel when it is a genuinely LABELLED group. The reliable
    // discriminator is whether its caption RESOLVES to real text — NOT the name pattern:
    //   • caption RESOLVES to real text (e.g. "Pricing") ⇒ LABELLED ⇒ ExpansionPanel, even when the name is the
    //     designer-auto `Tab<hex>TabLabelGroup<hex>` form (the designer stores a REAL user label under that auto
    //     key — flattening those to a grid on the name alone DROPPED real "Pricing" groups).
    //   • caption does NOT resolve: if it is a genuine ref on a MEANINGFUL name (e.g. NotesControlGroup) ⇒ still an
    //     ExpansionPanel + a [group-caption] decision to resolve; if it is an AUTO self-derived key on the
    //     `TabLabelGroup<hex>` name (never authored) OR there is no caption at all ⇒ plain crt.GridContainer, no
    //     decision (an unlabelled layout wrapper is not a missing label).
    const autoLayoutGroup = /TabLabelGroup[0-9a-f]{4,}$/i.test(g.name); // designer auto grid-layout wrapper name
    const c = g.itemType === VIEW_ITEM_TYPE.CONTROL_GROUP ? caption(g.caption, g.name) : null;
    if (c && (c.resolved || (!c.synthesized && !autoLayoutGroup))) {
      // labelled collapsible group -> crt.ExpansionPanel wrapping a grid.
      structural.push({ operation: "insert", name: g.name, parentName, propertyName: "items",
        values: { type: "crt.ExpansionPanel", caption: c.binding, collapsible: true } });
      inner = g.name + "Grid";
      structural.push({ operation: "insert", name: inner, parentName: g.name, propertyName: "items",
        values: { type: "crt.GridContainer", columns: GRID_2 } });
      if (!c.resolved) nd.push({ kind: "group-caption", item: g.name,
        reason: `group caption '${c.key}' is an unresolved resource key — pass manifest.resources to resolve it, or confirm the real label` });
    } else {
      // GRID_LAYOUT / generic container, OR an uncaptioned CONTROL_GROUP -> plain crt.GridContainer (no caption).
      inner = g.name;
      structural.push({ operation: "insert", name: inner, parentName, propertyName: "items",
        values: { type: "crt.GridContainer", columns: GRID_2 } });
    }
    emittedGroups.set(g.name, inner);
    return inner;
  }
  function ensureProfileIsland(name, accounted) {
    if (emittedIslands.has(name)) return emittedIslands.get(name);
    structural.push({ operation: "insert", name, parentName: "SideAreaProfileContainer", propertyName: "items",
      values: { type: "crt.GridContainer", columns: GRID_1 } });
    accounted.add(name);
    emittedIslands.set(name, name);
    return name;
  }
  return { structural, ensureTab, ensureGroup, ensureProfileIsland };
}

// fields (3-part binding: control + attribute + dataSource). Routes each payload field into its Freedom
// container by climbing the classic ancestry, converting the classic 24-col grid into the target grid.
// Returns viewConfigDiff/attributes/pdsColumns + its needsDecision[]/accountedFor[] + the profileRegion
// resolver the details phase reuses.
// The Freedom request name for a classic control's click, in the PROJECT's namespace (`manifest.projectConventions
// .requestPrefix`, threaded in as `opts.requestPrefix`; the engine default only when a caller gives none) and
// derived from the ELEMENT name, so two controls bound to the same classic method still get their own request (the
// classic method is a shared handler; the request is the element's own entry point).
const freedomRequest = (elementName, prefix) => `${prefix}.${elementName}Clicked`;

// Resolve a field's Freedom visibility (static false → hidden; a statically-hidden ancestor container → hidden
// too) and surface the dynamic-visibility / ancestor-visibility decisions.
//
// Hoisted OUT of `mapFields` to module scope rather than left as a closure over it. Sonar counts a
// nested function's branching against its enclosing function, so `mapFields` sat one point over the S3776 ceiling
// (16 against 15) while every one of its parts was already small. Nothing here reads `mapFields`'s locals: the two
// facts it needs from the run — whether this is a mini page, and where to file a decision — come in as arguments.
// #9b — the classic left area can group fields into MORE THAN ONE island container (e.g. ContactContainer
// + InternalRequestContainer, both under LeftModulesContainer). The island = the OUTERMOST group between
// the field and the profile anchor (groups[0]). If there is >1 distinct island, rebuild each as its own
// container in the side profile instead of flattening every field into one stack.
//
// At module scope for the same reason as `fieldVisibility` below: Sonar counts a nested function's branching
// against its enclosing function, and this one closes over nothing in `mapFields`.
const islandOf = (own) => (own.groups?.length ? own.groups[0].name : null);

// Classic's STATIC read-only signals on a field: the diff disables it (`enabled: false`) or marks it `readonly: true`.
const staticReadOnly = (f) => f.enabled === false || f.readonly === true;
function fieldVisibility(f, own, col, { isMiniPage, needsDecision }) {
  const hiddenAncestor = (own.groups || []).find((g) => g.visible === false || g.visible === "dynamic");
  let vis = f.visible !== false;
  if (hiddenAncestor?.visible === false) vis = false; // inherits a statically-hidden ancestor
  // On a MINI PAGE every add-mode field is shown/hidden BY THE ADD-MODE MECHANISM (not a rule) — flagging each
  // as a visibility-rule was pure noise; skip for mini pages. On a real form a dynamic field IS worth confirming.
  if (f.visible === "dynamic" && !isMiniPage) needsDecision.push({ kind: "visibility-rule", item: col,
    reason: `field '${col}' visibility is dynamic (bound/rule/feature) in classic — confirm the Freedom visibility rule; static mapping shows it` });
  if (hiddenAncestor) needsDecision.push({ kind: "ancestor-visibility", item: col,
    // `container` + `ancestorState` are structured so the renderer can FOLD one row per (container, state) instead of
    // repeating the same container fact once per contained field. The `reason` stays self-contained for any reader
    // that shows rows unfolded (checklist / raw needsDecision).
    container: hiddenAncestor.name, ancestorState: hiddenAncestor.visible === false ? "hidden" : "dynamic",
    reason: `field '${col}' sits inside container '${hiddenAncestor.name}' which is ${hiddenAncestor.visible === false ? "hidden (static) — the field is mapped hidden too" : "conditionally shown (dynamic/rule) in classic"}; wire the container's visibility condition onto the Freedom field/group instead of leaving it unconditionally visible` });
  return vis;
}

// A TEXT field on a declared page attribute that Classic renders MASKED (`controlConfig: { protect: true }`, a
// password-style text edit) is emitted as the Freedom password-style input `crt.PasswordInput`: editable as it was in Classic, its value masked on screen. Only
// a text field: a masked Boolean, number, date or lookup keeps its typed control, since a text input over such a value
// would hold it as free text. A field on an entity column keeps its own control whatever its masking. It is reported under the same decision kind as the hashed / encrypted columns, in its own
// row because the reason differs: the stored value is the real secret in plain storage, and the protection is the
// field's own configuration, not the column's storage. `crt.PasswordInput` is emitted only where the run's component
// registry shows the target stand carries it; elsewhere the field is a read-only `crt.Input` and the row says why.
const MASKED_CONTROL = Object.freeze({ type: "crt.PasswordInput" });
// the read-only `crt.Input` a hashed or encrypted column gets (no Freedom field renders those values safely), and a
// masked page-attribute field where the run cannot show the stand carries `crt.PasswordInput`
const READ_ONLY_INPUT = Object.freeze({ type: "crt.Input", readOnly: true });
// a plain single-line text control: what Classic's masked text edit stands for
const isPlainTextControl = (c) => !!c && c.type === "crt.Input" && !c.multiline && !c.readOnly && !c.linkedDisplay;
function maskedFieldsDecision(cols) {
  return { kind: "secret-column", item: `(${cols.length} masked fields)`,
    reason: `${cols.length} field(s) are MASKED on the classic page (\`controlConfig: { protect: true }\`, a password-style input). They are emitted as \`crt.PasswordInput\`, a password-style masked input that stays editable as it was in Classic. The masking is on screen only: the stored value is the real secret, not a hash or ciphertext, so anyone who can read the data source still reads it. \`crt.PasswordInput\` is \`compositeOnly: true\` in the vendored component index (no Designer toolbar entry): verify on a stand that the built field masks its value. DECIDE per field: keep it, or drop it, and port the save logic the classic page ran for it. Fields: ${cols.join(", ")}` };
}
function maskedFallbackDecision(cols) {
  return { kind: "secret-column", item: `(${cols.length} masked fields, not masked)`,
    reason: `${cols.length} field(s) are MASKED on the classic page (\`controlConfig: { protect: true }\`, a password-style input), and this run's component registry cannot show that the target stand carries \`crt.PasswordInput\`, the Freedom masked input. They are emitted as a READ-ONLY \`crt.Input\` instead: not editable, and the value shows UNMASKED on screen. The stored value is the real secret, not a hash or ciphertext. Supply \`manifest.componentRegistry\` (the stand's registry export) or \`manifest.platformVersion\` and re-run \`--plan --out\` to build \`crt.PasswordInput\` on a stand that has it. DECIDE per field: keep it read-only, drop it, or build the masked input by hand. Fields: ${cols.join(", ")}` };
}
// The declared page attributes whose fields stay editable although the page's own methods write them (`this.set`):
// such a field may be a value the page computes and only shows. Reported once, naming each field and its writers.
function computedAttributeFieldsDecision(rows) {
  return { kind: "field-attribute-computed", item: `(${rows.length} field(s))`,
    reason: `${rows.length} field(s) bind a declared page attribute that the page's own methods write with \`this.set\`, and no attribute dependency reacts to a user change of it. Each is emitted EDITABLE, as Classic rendered it, because nothing static marks it read-only. The value may be one the page computes and only shows: if so, make the field read-only by hand. Fields (writing methods): ${rows.join(", ")}` };
}
// The per-field noise, FOLDED into one summary decision per kind — extracted from `mapFields` so its five
// branches (collision density, unresolved controls, secret columns, split islands, missing labels) score against
// this function rather than against the loop that fills the accumulators (Sonar S3776, CC 15). Pure: it reads the
// accumulators and RETURNS the decisions, so the caller keeps ownership of `needsDecision`.
function foldFieldSummaries(acc) {
  const { collisionByContainer, fieldControlCols, secretCols, dupBoundCols, splitIslands, distinctProfileIslands,
    payloadFields, fieldsWithTitle } = acc;
  const out = [];
  const totalCollisions = [...collisionByContainer.values()].reduce((a, c) => a + c.count, 0);
  // The DESIGN-PREREQUISITE — the ONLY layout signal surfaced (not per field, and NOT a second per-page
  // "layout-collision" line: that said the same thing twice, and the per-container breakdown is engine-internal
  // noise the agent can't act on). A dense multi-column classic grid does NOT map 1:1 onto the narrow (1–2 col)
  // Freedom form; choosing the right target container/grid is a WHOLE-PAGE decision the agent must make BEFORE
  // designing — the engine only auto-relocates collisions as a fallback. Fire only when the collapse is systemic
  // so it doesn't nag pages with a stray collision or two.
  if (totalCollisions >= 12) out.push({ kind: "layout-density", item: "(page layout)",
    reason: `the classic page packs fields into a dense multi-column (up to 24-col) grid that does NOT map 1:1 onto the Freedom form's narrow (1–2 col) target — ${totalCollisions} fields collided and were auto-relocated as a fallback (rows approximate). TODO before designing: choose the optimal Freedom container/grid settings for THIS page (target column count, grouping into expansion panels / sub-groups, field spans) so the layout transfers correctly. This is a whole-page layout decision, not a field-by-field fix.` });
  // The same entity column bound by several classic items. Freedom gives each control its own NAME but they
  // share the attribute, so the value is editable in two places at once and the Layout table lists the column
  // twice, in two regions, with nothing saying they are one field. Classic did this routinely (a header field
  // repeated on a tab); Freedom is a narrower page and the repeat is usually not wanted. The engine keeps both —
  // dropping one silently is worse — and asks.
  if (dupBoundCols?.length) {
    out.push({ kind: "duplicate-binding", item: `(${dupBoundCols.length} column(s))`,
      reason: `${dupBoundCols.join(", ")} — each is bound by MORE THAN ONE classic item, so the Freedom page carries a second control (\`<col>_2\`) on the SAME attribute: one value, two editable places, and two Layout rows in different regions that nothing connects. Both are emitted rather than one dropped silently. DECIDE per column: keep both (the classic page deliberately showed it twice), or keep one and say which region loses it.` });
  }
  if (fieldControlCols.length) {
    const shown = fieldControlCols.slice(0, 12).join(", ") + (fieldControlCols.length > 12 ? ` … (+${fieldControlCols.length - 12} more)` : "");
    out.push({ kind: "field-control", item: `(${fieldControlCols.length} fields)`,
      reason: `${fieldControlCols.length} field(s): the entity column exists but its TYPE was not recognized (an unmapped/exotic DataValueType code that get-entity-schema-properties returned as a number), OR no \`manifest.entityColumns\` was supplied to resolve types, OR the field shows a page parameter of unknown type — defaulted to \`crt.Input\`. Confirm the control on-stand: ${shown}` });
  }
  // the secret columns, named IN FULL and with an accurate reason. No 12-entry cap
  // here on purpose: the whole point is that the operator can see every column whose value the classic page put
  // on screen and that this migration is NOT carrying over.
  const maskedCols = secretCols.filter((sc) => sc.type === "protect" && sc.shown).map((sc) => sc.col);
  const unmaskedCols = secretCols.filter((sc) => sc.type === "protect" && !sc.shown).map((sc) => sc.col);
  const storedSecretCols = secretCols.filter((sc) => sc.type !== "protect");
  if (maskedCols.length) out.push(maskedFieldsDecision(maskedCols));
  if (unmaskedCols.length) out.push(maskedFallbackDecision(unmaskedCols));
  if (storedSecretCols.length) {
    const parameters = storedSecretCols.filter((sc) => sc.parameter).map((sc) => `\`${sc.col}\``).join(", ");
    const unbound = parameters ? ` A page parameter keeps its place on the page, but its field is not bound to it: ${parameters}. Do not bind it to an ordinary input.` : "";
    const named = storedSecretCols.map((sc) => `${sc.col} (${sc.type === "hashtext" ? "hashed" : "encrypted"})`).join(", ");
    out.push({ kind: "secret-column", item: `(${storedSecretCols.length} fields)`,
      reason: `${storedSecretCols.length} field(s) bind a HASHED or ENCRYPTED column. The type IS recognized — Creatio stores these as HASH_TEXT / SECURE_TEXT and neither has a Freedom field that renders the value safely, and Classic's own \`generateEditControl\` throws \`UnsupportedTypeException\` for them, so no classic field existed to port. They are emitted READ-ONLY rather than as editable cleartext inputs, and the Layout table labels them "Hashed text (not migrated)" / "Encrypted text (not migrated)". DECIDE per column: drop the field, or bind a masked component if the target version has one (\`crt.PasswordInput\` is \`compositeOnly: true\` in the vendored component index — verify before promising it). Columns: ${named}.${unbound}` });
  }
  // #9b: >1 classic left-area island → each rebuilt as its own container in the side profile (above),
  // preserving the split the user sees on the classic page. Surface it as a KNOWN decision.
  if (splitIslands) out.push({ kind: "profile-island", item: [...distinctProfileIslands].join(", "),
    reason: `classic left profile area has ${distinctProfileIslands.size} distinct islands (${[...distinctProfileIslands].join(", ")}) — build EACH as its own crt.GridContainer in the side profile, preserving the classic split (NOT flattened). Do NOT merge them into one container "for simplicity" — that is a silent plan deviation. Merge ONLY if the Freedom left area genuinely cannot stack containers, and say so.` });
  // #5/#13 (fields) — if NO field label resolved to a real title, the spec shows column CODES. Nudge the
  // agent to pass get-entity-schema-properties column titles so labels read like the classic page, not raw codes.
  if (payloadFields.length && fieldsWithTitle === 0) out.push({ kind: "field-labels", item: "(all fields)",
    reason: `field labels are shown as column codes — no titles were supplied. Pass the entity's column titles (from get-entity-schema-properties) as manifest.columnTitles so labels read like the classic page (e.g. MobilePhone → "Mobile phone", ExpertiseLevel → "Specialist expertise level")` });
  return out;
}

function mapFields(ctx, containers) {
  const { cols, colMeta, labelFor, pageLabelFor, registerText, index, profileAnchors, payloadFields } = ctx;
  const { ensureTab, ensureGroup, ensureProfileIsland } = containers;
  const needsDecision = [], viewConfigDiff = [], accountedFor = new Set();
  const attributes = {}, pdsColumns = {}, { recordColumns, pageParameters, likelyParameters } = ctx;
  let fieldsWithTitle = 0;
  // R9 — faithful per-container row assignment. An explicit classic row is authoritative and kept verbatim;
  // a field with NO explicit row takes the next row not already claimed in that container. The old code kept
  // a single counter bumped on EVERY field (explicit ones too), so a container mixing explicit and auto rows
  // mis-numbered the autos — an auto field landing on an explicit field's row, or leaving gaps.
  const autoRow = {};    // parent -> next auto row to try (1-based)
  const usedCells = {};  // parent -> Set of "col:row" cells already taken (span-aware), so nothing overlaps
  const nameCount = {};
  // Cell-occupancy helpers hoisted OUT of the field loop (were re-created per field). `cells` is passed in so
  // they stay pure. A per-container placement cap bounds the relocation scan on hostile input (thousands of
  // insert-ops all colliding would otherwise be O(n²)) — the analog of the AST depth-cap; excess is flagged.
  const MAX_FIELDS_PER_CONTAINER = 500;
  const span = (start, n) => Array.from({ length: Math.max(1, n) }, (_, i) => start + i);
  const cellKeys = (c, cs, r, rs) => span(c, cs).flatMap((cc) => span(r, rs).map((rr) => cc + ":" + rr));
  const cellFree = (cells, c, cs, r, rs) => cellKeys(c, cs, r, rs).every((k) => !cells.has(k));
  const claimCells = (cells, c, cs, r, rs) => cellKeys(c, cs, r, rs).forEach((k) => cells.add(k));
  const placedCount = {};       // parent -> fields placed so far (bounds the relocation search)
  const truncatedContainers = new Set();
  // FOLD the repetitive PER-FIELD decisions — a dense classic page emits one collision/control/dup line PER
  // FIELD (~950 unactionable entries). Accumulate here; emit ONE summary per kind (per container for collisions)
  // after the loop. The relocation / control-defaulting / naming behavior is unchanged — only the reporting folds.
  const collisionByContainer = new Map(); // parent -> { count, gridCols, sample: [] }
  const fieldControlCols = [];            // cols with no resolvable control type (defaulted to crt.Input)
  const dupBoundCols = [];                // cols the classic page binds MORE THAN ONCE (col, col_2, …)
  const secretCols = [];                  // hash/secure-text cols: emitted read-only, reported on their own
  const pageAttributes = new Set();       // page attributes the ChangeSet creates (no entity column behind them)
  // Pre-resolve every field's owner once, so we can DETECT the header layout type before routing.
  // STABLE-SORT by the classic diff `order` first: the eff projection preserves Map order, but the
  // classic layout order is `order`/index — without this a field with a lower order that appears later in the
  // Map was assigned a LATER row (wrong vertical order). Fields with no explicit order keep their Map position
  // (Infinity sorts last, stably). Row assignment below then walks fields in true layout order.
  const resolved = payloadFields
    .map((f, i) => ({ f, i, own: resolveOwner(f.parent, index, profileAnchors) }))
    .sort((a, b) => ((a.f.order ?? Infinity) - (b.f.order ?? Infinity)) || (a.i - b.i));
  // Moment 1 — layout type: classic `Header` fields spanning >1 grid column == a WIDE multi-column
  // header (like Contract), NOT the narrow left profile island. In that case route them to a full-width
  // header GridContainer (preserving the multi-column grid) instead of cramming them into colSpan-1.
  const headerCols = new Set(resolved
    .filter(r => r.own.kind === "profile" && r.own.via === "Header" && r.f.layout?.column != null)
    .map(r => r.f.layout.column));
  const headerIsWide = headerCols.size > 1;
  if (headerIsWide) {
    containers.structural.push({ operation: "insert", name: "HeaderContainer", parentName: "Header", propertyName: "items",
      values: { type: "crt.GridContainer", columns: GRID_24 } });
    needsDecision.push({ kind: "layout-type", item: "Header",
      reason: `classic Header is a WIDE ${headerCols.size}-column block, not the default left profile island — mapped to a full-width header grid; confirm the target Freedom page uses a header region (no left profile) and the column layout` });
  }
  const profileRegion = (own) => (own.via === "Header" && headerIsWide) ? "HeaderContainer" : "SideAreaProfileContainer";
  const distinctProfileIslands = new Set(resolved
    .filter(r => r.own.kind === "profile" && !(r.own.via === "Header" && headerIsWide))
    .map(r => islandOf(r.own)).filter(Boolean));
  const splitIslands = distinctProfileIslands.size > 1;
  // Build the Freedom field `values` object (its own function so mapFields stays under Sonar CC 15 — S3776).
  // Closes over needsDecision/cols and bumps fieldsWithTitle; returns the values to insert.
  // Apply column-type-derived flags (lookup ref/actions, read-only, linked display, picker, multiline) to a
  // field's values object. Split out of buildFieldValues for Sonar CC 15; mutates values + needsDecision.
  const applyFieldTypeMeta = (values, col, c, meta) => {
    if (c.lookup && meta.ref) values.refSchema = meta.ref;
    if (meta.readOnly) values.readOnly = true; // explicit read-only from column metadata (mirrors/virtual)
    // read-only carried by the TYPE rather than the column (Classic forces `enabled = false` for a GUID).
    if (c.readOnly) values.readOnly = true;
    // linkedDisplay: a plain scalar shown via a picker (contentType 5, no ref) — a read-only value from a linked record.
    if (c.linkedDisplay) { values.readOnly = true; values.linkedValue = true; }
    if (c.lookup && !meta.ref && cols[col] && typeof cols[col] === "object")
      needsDecision.push({ kind: "lookup-no-ref", item: col,
        reason: `'${col}' is typed as a lookup but its entity column has no reference schema — verify the target object.` });
    if (c.lookup) { values.listActions = []; values.controlActions = []; }
    if (c.picker) values.pickerType = c.picker;
    if (c.multiline) values.multiline = true;
  };

  // Resolve the field's tooltip from classic `tip` (resource key) and `hint`. A static Resources.Strings.* hint
  // fills the tooltip only if none already; a dynamic hint (bound to a computed method) is surfaced as a decision.
  // Split out of buildFieldValues for Sonar CC 15; mutates values + needsDecision.
  const applyHintTip = (values, f, col) => {
    if (f.tip) values.tip = { content: "$" + f.tip }; // carry the classic tooltip resource key
    if (!f.hint) return;
    if (f.hint.startsWith("Resources.Strings.")) {
      if (!values.tip) values.tip = { content: "$" + f.hint };
      return;
    }
    needsDecision.push({ kind: "field-hint", item: col,
      reason: `field '${col}' tooltip is a dynamic hint bound to '${f.hint}' (computed, not a static resource)${values.tip ? " and competes with a static tip already mapped" : ""} — wire the Freedom tooltip via a handler/converter` });
  };

  const buildFieldValues = (f, col, c, meta, vis, layoutConfig) => {
    const lbl = labelFor(col);
    if (lbl != null) fieldsWithTitle++;
    const values = {
      type: c.type,
      // crt.ImageInput binds through `value`, NOT `control` (verified component contract). Every other field
      // component binds through `control`.
      ...(c.image ? { value: "$" + col } : { control: "$" + col }),
      labelPosition: c.type === "crt.Checkbox" ? "beside" : "above", visible: vis, layoutConfig,
    };
    // a column-bound field AUTO-labels from the entity column's (localized) title, so we do NOT write
    // an inline label/caption (clio rejects hardcoded page text). A field with no column binds its label to the
    // Classic page string. `titleText`/`typeLabel`/`labelKey`/`labelSource` are PLAN-only metadata.
    if (lbl != null) values.titleText = lbl;
    const pageLabel = pageLabelFor(col, index.get(f.name)?.caption);
    if (pageLabel) {
      registerText(pageLabel.key, pageLabel);
      values.label = "$Resources.Strings." + pageLabel.key;
      values.labelKey = pageLabel.key;
      values.labelSource = pageLabel.source;
    }
    values.typeLabel = fieldTypeLabel(col, meta, c);
    applyFieldTypeMeta(values, col, c, meta);
    // A field the page's own Classic diff disables (`enabled: false`) or marks `readonly` is read-only there for every
    // record; built editable it lets users change what Classic never let them. `readOnlyStatic` is plan-only metadata
    // that names the source, so the plan and `--verify` can hold the built field to it.
    if (staticReadOnly(f)) { values.readOnly = true; values.readOnlyStatic = true; }
    applyHintTip(values, f, col);
    return values;
  };
  // Route a field to its Freedom container by ancestry (own function so mapFields stays under Sonar CC 15).
  // Mutates accountedFor/needsDecision via closure; returns the parent container name.
  const routeProfileField = (own) => {
    let parent = profileRegion(own);
    // island/group wrappers between the field and the profile anchor are ACCOUNTED FOR (their fields migrate
    // into the profile) so they are not mis-flagged as "produced no Freedom element".
    for (const g of own.groups) accountedFor.add(g.name);
    // #9b: with >1 island, route this field into its OWN island container (built once), preserving the split.
    const island = islandOf(own);
    if (splitIslands && parent === "SideAreaProfileContainer" && island) parent = ensureProfileIsland(island, accountedFor);
    return parent;
  };
  const routeTabField = (own) => {
    let parent = ensureTab(own.tab, own.tabTemplateOwned, needsDecision, accountedFor);
    // C5: rebuild each client-owned tab's classic group as ExpansionPanel/GridContainer, nested; base tabs stay flat.
    if (!own.tabTemplateOwned) for (const g of own.groups) parent = ensureGroup(g, parent, needsDecision, accountedFor);
    else for (const g of own.groups) accountedFor.add(g.name); // base-tab groups: known, not rebuilt
    return parent;
  };
  const routeField = (f, own) => {
    if (own.kind === "profile") return routeProfileField(own);
    if (own.kind === "tab") return routeTabField(own);
    const why = own.why === "undefined-parent"
      ? `classic container '${own.parent}' is not defined by any schema or template — seed the base template (F2) so it resolves`
      : `classic container '${f.parent}' is defined but its parent chain never reaches a profile/tab anchor (climbed to the page root) — the base-template seed is incomplete/wrong (F2): seed the real parent template so the profile/tab it nests in is present, or confirm the target tab/group`;
    needsDecision.push({ kind: "container", item: f.name || f.bindTo, reason: `${why} — placed in ${FLAT_FALLBACK} for now` });
    return FLAT_FALLBACK; // parent chain unresolvable
  };
  // A page attribute keeps its classic static default; the ChangeSet creates it, so it is accounted for here and the
  // imperative-members pass does not ask for it to be created again (`pageAttributes`). Shared by the field pass and
  // the radio groups, so a field and a group (or an option's `enabled`) on one attribute define it the same way.
  const definePageAttribute = (attr, classic) => {
    const v = classic?.value;
    attributes[attr] = v === null || v === undefined ? {} : { value: v };
    pageAttributes.add(attr);
    accountedFor.add(attr);
  };
  // The attribute a field binds: a declared page attribute is the page's own state (no PDS path, no PDS column —
  // neither exists on the entity); a parameter of a process page is read from the page parameters, whatever the page
  // declares under its name, unless it holds a secret (`secretParameterField`); anything else is read through the primary
  // data source.
  const bindFieldAttribute = (col, pageAttr) => {
    if (pageParameters.has(col) || secretParameters.has(col)) {
      attributes[col] = secretParameters.has(col) ? {} : { modelConfig: { path: "PageParameters." + col } };
      accountedFor.add(col);
      return;
    }
    if (pageAttr) { definePageAttribute(col, pageAttr); return; }
    const column = recordColumns[col] ?? col;
    attributes[col] = { modelConfig: { path: "PDS." + column } };
    pdsColumns[column] = { path: column };
  };
  // A declared attribute whose value a field cannot hold as a plain page attribute: a lookup or a record id needs a
  // values source the field pass does not build, an enum a value list, an image lookup a SysImage reference.
  const NON_SCALAR_ATTR_TYPES = new Set([DATA_VALUE_TYPE.GUID, DATA_VALUE_TYPE.LOOKUP, DATA_VALUE_TYPE.ENUM, DATA_VALUE_TYPE.IMAGELOOKUP]);
  // One decision per attribute, however many fields (col, col_2, …) bind it.
  const reportedLookupAttrs = new Set();
  const reportLookupAttributeField = (a) => {
    if (reportedLookupAttrs.has(a.name)) return;
    reportedLookupAttrs.add(a.name);
    needsDecision.push({ kind: "field-attribute-lookup", item: a.name,
    reason: `a field is bound to '${a.name}', a lookup (or other non-scalar) attribute the classic page declares with no entity column behind it — the field is kept as a read-only linked value over PDS.${a.name}, a column that does not exist. Build it by hand: a page attribute with its values source (for a lookup, its reference schema), or bind the field to the entity column the attribute stands for` });
  };
  // A field on a declared page attribute is read-only only on Classic's STATIC signals: the field is disabled
  // (`enabled: false`) or read-only (`readonly: true`) in the diff. A value the page's own code writes
  // (`this.set("X", …)`) is not evidence enough: an init method that sets a starting value the user then toggles
  // looks the same. Such a field stays editable and is named, with its writing methods, in one folded
  // `field-attribute-computed` decision, unless an attribute `dependencies` entry lists X in its columns (the classic
  // "the user edits X and the page reacts" wiring, which settles it as an input). The writer map is built once.
  const computedAttrFields = [];
  let attrWriters = null;
  const attributeWriters = (col) => {
    if (!attrWriters) {
      const watched = new Set((ctx.eff.attributes || []).flatMap((x) => (x.dependencies || []).flatMap((d) => d.columns || [])));
      attrWriters = new Map();
      for (const m of ctx.eff.methods || []) {
        for (const w of m.facts?.writesAttrs || []) {
          if (!watched.has(w)) attrWriters.set(w, [...(attrWriters.get(w) || []), m.name]);
        }
      }
    }
    return attrWriters.get(col) || [];
  };
  // Each attribute is listed once, however many fields bind it.
  const notedComputedAttrs = new Set();
  const noteComputedAttributeField = (col, f) => {
    const writers = (staticReadOnly(f) || notedComputedAttrs.has(col)) ? [] : attributeWriters(col);
    if (!writers.length) return;
    notedComputedAttrs.add(col);
    computedAttrFields.push(`${col} (${writers.join(", ")})`);
  };
  // A masked text field on a declared page attribute: `crt.PasswordInput` where the run's registry shows the target stand carries it, otherwise the
  // read-only `crt.Input`. Either way it is named in a secret-column row, the one that matches what was emitted.
  const passwordInputShown = runCarries(ctx.registry, MASKED_CONTROL.type);
  const maskedField = (col) => {
    secretCols.push({ col, type: "protect", shown: passwordInputShown });
    return passwordInputShown ? MASKED_CONTROL : READ_ONLY_INPUT;
  };
  // A page parameter Classic masks is a masked field too, wherever its type comes from; any other field keeps its control.
  const parameterControl = (col, f, c) => (f.protect === true && pageParameters.has(col) && isPlainTextControl(c) ? maskedField(col) : c);
  // An attribute that maps a column of a related source (`columnPath`, or ViewModelColumnType ENTITY_COLUMN, numeric
  // 0) is that column's value, not page state: its field keeps the linked-value output.
  const mapsRelatedColumn = (a) => !!a.columnPath || a.columnType === "ENTITY_COLUMN" || a.columnType === 0;
  // The control for a field on a page attribute the classic view model declares, chosen from its dataValueType through
  // the same selection a column's type goes through. A declared attribute is evidence the name is view-model state, not
  // a column of a related data source, so it becomes an editable page attribute — unless its type cannot be one
  // (reported, and the linked-value output kept: null). A lookup or other non-scalar attribute takes that path even
  // when masked. A hashed or encrypted one keeps the linked-value output too (null), so its value is never put on
  // screen, and is named with the stored secrets. An attribute with no
  // type, or a code the engine does not know, is an editable crt.Input named in the field-control decision, like a
  // column whose type is not recognized. A masked text attribute is a masked field.
  const declaredAttributeField = (col, f) => {
    const a = (ctx.eff.attributes || []).find((x) => x.name === col);
    if (!a || mapsRelatedColumn(a)) return null;
    const dvt = a.dataValueType;
    const meta = { type: dvt == null ? null : String(dvt) };
    const stored = secretTypeOf(meta.type);
    if (stored) { secretCols.push({ col, type: stored }); return null; }
    const known = dvt != null && DATAVALUETYPE_CODE[meta.type] !== undefined;
    const c = known ? scalarControl(meta.type) : { type: "crt.Input" };
    if (a.isLookup || a.isCollection || NON_SCALAR_ATTR_TYPES.has(dvt) || !c) { reportLookupAttributeField(a); return null; }
    if (!known) fieldControlCols.push(col);
    const masked = known && f.protect === true && isPlainTextControl(c);
    if (!masked) noteComputedAttributeField(col, f);
    const shown = masked ? maskedField(col) : c;
    return { a, meta, c: staticReadOnly(f) ? { ...shown, readOnly: true } : shown };
  };
  // A page parameter that holds a hashed or encrypted value, by the type the page declares or the manifest gives. Its
  // field is read-only and its attribute reads nothing, so the value never reaches the screen; the parameter stays. A name
  // the plan only takes for a parameter, as no step names it, is one here too.
  const secretParameters = new Set();
  const secretParameterField = (col, meta) => {
    const declared = (ctx.eff.attributes || []).find((x) => x.name === col);
    if (!pageParameters.has(col) && (!likelyParameters.has(col) || (declared && mapsRelatedColumn(declared)))) return null;
    const type = secretTypeOf(meta.type) || secretTypeOf(declared?.dataValueType);
    if (!type) return null;
    secretParameters.add(col);
    secretCols.push({ col, type, parameter: true });
    return { col, meta: { ...meta, type }, missingColumn: false, nearMissing: [], c: READ_ONLY_INPUT, elName: fieldElementName(col), pageAttr: null };
  };
  // #4: unique element name derived from the column; the same column bound by several classic items → col, col_2,
  // col_3 (a NORMAL configurator pattern, resolved at design time — no decision), so none is dropped.
  // Unique element names are not the whole answer: the second control still binds the SAME attribute, so the
  // built page shows one value in two places and the plan's Layout table lists the column twice in two
  // different regions, where nothing connects them. A per-field line here is folded away and
  // came back as nothing at all — a run shipped `UsrNotes` in the top area and `UsrNotes_2` on a tab, both on
  // `$UsrNotes`, and nobody saw it until the page was open. Collected here, summarised once below.
  const fieldElementName = (col) => {
    nameCount[col] = (nameCount[col] || 0) + 1;
    if (nameCount[col] === 2) dupBoundCols.push(col);
    return nameCount[col] === 1 ? col : `${col}_${nameCount[col]}`;
  };
  // Resolve a field's column, control type and unique element name (own function for Sonar CC 15). Splits the two
  // unresolved-control causes: a MISSING bound column → virtual-field decision naming nearest columns; a resolved
  // column whose TYPE didn't map → folded field-control summary. Mutates needsDecision/fieldControlCols/nameCount.
  const resolveFieldControl = (f) => {
    const col = f.bindTo || f.name || "Field";
    const meta = colMeta(col);
    const secret = secretParameterField(col, meta);
    if (secret) return secret;
    const haveCols = Object.keys(cols).length > 0;
    const missingColumn = !!f.bindTo && haveCols && !(col in cols);
    // Only when the entity columns were supplied and lack the name: without them a declared attribute may as well be
    // a column override (an `Owner` attribute carrying a lookupListConfig), which must keep its column binding.
    const declared = missingColumn ? declaredAttributeField(col, f) : null;
    // A page parameter is no value of a related record: the user fills it, or the process does.
    const linked = missingColumn && !pageParameters.has(col);
    if (declared) return { col, meta: declared.meta, missingColumn: false, nearMissing: [], c: declared.c, elName: fieldElementName(col), pageAttr: declared.a };
    // A bound column NOT on the entity is (almost always) a companion value shown FROM A RELATED DATA SOURCE
    // (e.g. Contact.Phone/Email/BirthDate on an Employee page via the Contact lookup). Freedom shows this
    // natively — add the related data source's column through the lookup and bind the input to it READ-ONLY.
    // So it is NOT a ⚠ assumption: it is mapped as a LINKED value on the field itself (values.linkedValue in
    // the loop below → the designspec renders the concrete cross-datasource recipe in the layout row). We keep
    // the nearest existing columns only as a secondary hint for the rarer renamed/typo case.
    const nearMissing = linked ? nearestColumns(col, cols) : [];
    const ctl = control(meta.type, f.contentType, meta.ref);
    // a HASH_TEXT / SECURE_TEXT column is FAIL-CLOSED here. `scalarControl` withheld
    // the control deliberately, so the caller must not undo that one line later by defaulting to an editable
    // cleartext `crt.Input`, so the ChangeSet bound a hashed or encrypted column to a live editable field. Emitted
    // read-only instead (`applyFieldTypeMeta` reads `c.readOnly`), and reported under its own decision kind rather
    // than folded into the "type was not recognized" bucket, which was untrue for these two.
    // `controlConfig.protect` is read only for a field on a declared page attribute (`declaredAttributeField`) or on a
    // page parameter; an entity column keeps its own control whatever the field's masking.
    const secretType = storedSecretType(ctl, linked, meta);
    if (!ctl && !linked && !secretType) fieldControlCols.push(col);   // (a) only — a missing column is NOT double-flagged
    if (secretType) secretCols.push({ col, type: secretType });
    const plain = ctl || (secretType ? READ_ONLY_INPUT : { type: "crt.Input" });
    const c = parameterControl(col, f, plain);
    return { col, meta, missingColumn: linked, nearMissing, c, elName: fieldElementName(col), pageAttr: null };
  };
  // Convert the classic 24-col grid coords to the TARGET Freedom grid (profile 1-col / tab 2-col / wide header
  // 24-col), assign a collision-free (span-aware) cell, and return the layoutConfig. Own function for Sonar CC 15;
  // mutates the per-container grid state (usedCells/placedCount/autoRow/truncatedContainers) + collisionByContainer.
  // Grid geometry: map a classic field's (column/colSpan) onto the Freedom target grid (1/2/24 cols),
  // clamped to the grid's right edge so a full-width field in col 2 (or an over-wide header) can't claim a
  // phantom column and overflow. Split out of computeLayout for Sonar CC 15.
  const gridGeometry = (cl, own) => {
    const profileGridCols = (own.via === "Header" && headerIsWide) ? 24 : 1;
    const gridCols = own.kind === "profile" ? profileGridCols : 2;
    let column, colSpan;
    if (gridCols === 1) { column = 1; colSpan = 1; }
    else if (gridCols === 2) {
      column = (cl.column ?? 0) >= 12 ? 2 : 1;      // classic right half (col >= 12) -> Freedom column 2
      colSpan = (cl.colSpan ?? 24) >= 24 ? 2 : 1;   // classic full-width -> span both columns, else one
    } else {
      column = cl.column != null ? cl.column + 1 : 1; // wide header: preserve the classic 24-col grid 1:1
      colSpan = cl.colSpan != null ? cl.colSpan : 24;
    }
    column = Math.min(Math.max(1, column), gridCols);
    colSpan = Math.max(1, Math.min(colSpan, gridCols - column + 1));
    return { column, colSpan, gridCols };
  };

  // Auto-flow row: place at the next free row, scanning down (bounded by MAX_FIELDS_PER_CONTAINER).
  // `geom` = { column, colSpan, rowSpan, gridCols } from gridGeometry (bundled to stay under Sonar's param limit).
  const autoFlowRow = (parent, geom, cap, cells) => {
    const { column, colSpan, rowSpan } = geom;
    let cur = autoRow[parent] || 1;
    if (!cap) { const limit = cur + MAX_FIELDS_PER_CONTAINER; while (cur < limit && !cellFree(cells, column, colSpan, cur, rowSpan)) cur++; }
    autoRow[parent] = cur + 1;
    return cur;
  };

  // Explicit classic row: honor it, but if the 24→N collapse (or a rowSpan overlap) dropped this onto an
  // occupied cell, scan down to the next free row and fold the bump into one per-container collision summary.
  const explicitRowResolve = (explicitRow, parent, geom, col, cap, cells) => {
    const { column, colSpan, rowSpan, gridCols } = geom;
    let row = explicitRow;
    if (cap || cellFree(cells, column, colSpan, row, rowSpan)) return row;
    const limit = row + MAX_FIELDS_PER_CONTAINER;
    while (row < limit && !cellFree(cells, column, colSpan, row, rowSpan)) row++;
    let cc = collisionByContainer.get(parent);
    if (!cc) { cc = { count: 0, gridCols, sample: [] }; collisionByContainer.set(parent, cc); }
    cc.count++; if (cc.sample.length < 6) cc.sample.push(col);
    return row;
  };

  const computeLayout = (f, own, parent, col) => {
    const cl = f.layout || {};
    const { column, colSpan, gridCols } = gridGeometry(cl, own);
    // rowSpan is clamped the same way (a hostile 1e9 would OOM the 2-D walk).
    const rowSpan = Math.max(1, Math.min(cl.rowSpan ?? 1, MAX_FIELDS_PER_CONTAINER));
    const geom = { column, colSpan, rowSpan, gridCols };
    const cells = usedCells[parent] || (usedCells[parent] = new Set());
    const cap = (placedCount[parent] = (placedCount[parent] || 0) + 1) > MAX_FIELDS_PER_CONTAINER; // relocation scan bound
    if (cap && !truncatedContainers.has(parent)) {
      truncatedContainers.add(parent);
      needsDecision.push({ kind: "layout-truncated", item: parent,
        reason: `container '${parent}' holds more than ${MAX_FIELDS_PER_CONTAINER} fields — collision relocation is bounded past this point (rows may be approximate). This is far beyond any real page; confirm the input is not malformed.` });
    }
    const explicitRow = cl.row != null ? cl.row + 1 : null;
    const row = explicitRow == null
      ? autoFlowRow(parent, geom, cap, cells)
      : explicitRowResolve(explicitRow, parent, geom, col, cap, cells);
    claimCells(cells, column, colSpan, row, rowSpan);
    return { column, row, colSpan, rowSpan };
  };
  for (const { f, own } of resolved) {
    const parent = routeField(f, own);
    const { col, meta, c, elName, missingColumn, nearMissing, pageAttr } = resolveFieldControl(f);
    const layoutConfig = computeLayout(f, own, parent, col);
    const vis = fieldVisibility(f, own, col, { isMiniPage: ctx.isMiniPage, needsDecision });
    const values = buildFieldValues(f, col, c, meta, vis, layoutConfig);
    // A column not on the entity → a LINKED cross-datasource value: mark it read-only + linkedValue so the design
    // spec maps it via the Freedom "column from a related data source" recipe (not a ⚠ assumption). Carry the
    // nearest existing columns for the secondary renamed-column case.
    if (missingColumn) { values.readOnly = true; values.linkedValue = true; if (nearMissing.length) values.linkedNearest = nearMissing; }
    viewConfigDiff.push({ operation: "insert", name: elName, values, parentName: parent, propertyName: "items" });
    bindFieldAttribute(col, pageAttr);
  }
  // ---- the kinds the SHARED MAPPING TABLE emits itself (tier A and tier B first wave) -------------
  // Placement deliberately goes through the SAME `routeField` / `computeLayout` closures the fields above use:
  // a second placement path would compute its own rows and overlap the fields already claiming those grid cells.
  // Emission order is the classic layout order (`order`), like the field pass, so a radio group between two
  // fields keeps its position instead of landing after them.
  const requestHandlers = [];                 // tier B: the element is built, its imperative wiring is a stub
  // Every element emitted straight from a table row, published so the plan can SAY what the engine built. Without
  // this sink a `crt.Label`/`crt.Button`/`crt.Link` lands in the ChangeSet and appears in no table, in no
  // `componentTypes` list and in no `--verify` row — built, ungated and undocumented. (`crt.IconRadioButton`
  // reaches the Layout table on its own, because it carries `values.control` and that is what `isField` keys on.)
  const tableElements = [];
  const configGaps = new Map();               // element -> why its row could NOT be emitted (feeds the typed ⚠)
  const allItems = ctx.eff.items || [];
  // parent -> its children, indexed once. Own fn so its branches score against itself, not against mapFields
  // (Sonar CC 15) — the same reason `routeField` / `computeLayout` below are their own functions.
  const indexChildren = () => {
    const byParent = new Map();
    for (const it of allItems) {
      if (!it.parent) continue;
      const bucket = byParent.get(it.parent);
      if (bucket) bucket.push(it); else byParent.set(it.parent, [it]);
    }
    return byParent;
  };
  const childrenByParent = indexChildren();
  const orderedChildren = (name) => [...(childrenByParent.get(name) || [])].sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity));
  // Everything one candidate produces WHILE its props are being resolved, held until the element really emits:
  // `claimed` sub-items, `decisions` (caption gaps) and `handlers` (tier-B wiring). Buffered rather than pushed
  // straight to the page sinks because a candidate can still fall short of its row's tier on a later required
  // prop — and a plan that asks the reader to author a caption for a control the engine deliberately did NOT
  // build is the same cry-wolf noise the drop sweep exists to avoid.
  const newSink = () => ({ claimed: [], decisions: [], handlers: [] });
  // A caption for a table-emitted element: the localizable BINDING for the page body, plus the same unresolved-key
  // decision the tab/group builders raise (an unresolved key is a real gap — the built page would show nothing).
  const elementCaption = (it, sink) => {
    const c = ctx.caption(it.caption, it.name);
    if (!c.resolved) sink.decisions.push({ kind: "element-caption", item: it.name,
      reason: c.synthesized
        ? `element '${it.name}' has no classic caption in the model — a caption key '${c.key}' was synthesized; author the localized string for it or confirm the element needs no visible text`
        : `caption '${c.key}' on '${it.name}' is an unresolved resource key — pass the schema's localizable strings as manifest.resources to resolve it, or confirm the real text` });
    return c.binding;
  };
  // MENU / MENU_ITEM descendants of a button, folded into ONE `menuItems` array. Recursive because classic nests
  // the items under an intermediate MENU element as often as directly under the button.
  const menuEntriesOf = (owner, sink) => {
    const out = [];
    for (const child of orderedChildren(owner.name)) {
      if (child.itemType === VIEW_ITEM_TYPE.MENU) { sink.claimed.push(child.name); out.push(...menuEntriesOf(child, sink)); continue; }
      if (child.itemType !== VIEW_ITEM_TYPE.MENU_ITEM || accountedFor.has(child.name)) continue; // built as a process button of its own
      sink.claimed.push(child.name);
      const entry = { caption: elementCaption(child, sink) };
      // The classic per-item click, kept per item: `clicked` is an OUTPUT on `crt.MenuItem` in every checked
      // platform version, so the wiring does not have to collapse onto the owning button. `values` carries ONLY
      // the `request` — the classic method behind it is engine knowledge and goes on the worklist, exactly like a
      // button's; emitting it inside `menuItems` would put a key no component contract declares on the built page.
      if (child.handlers?.click) {
        const request = freedomRequest(child.name, ctx.requestPrefix);
        entry.clicked = { request };
        sink.handlers.push({ request, element: child.name, componentType: "crt.MenuItem",
          classicHandler: child.handlers.click, tier: rowForItem(child)?.tier ?? null });
      }
      out.push(entry);
    }
    return out;
  };
  // The radio group's options: the CHILD items carrying a literal `value`. Their captions are the option captions —
  // the pair the ticket names, captured at parse time precisely so this row can consume both at once.
  const optionEntriesOf = (owner, sink) => {
    const out = [];
    for (const child of orderedChildren(owner.name)) {
      if (child.optionValue === null || child.optionValue === undefined) continue;
      sink.claimed.push(child.name);
      out.push({ value: child.optionValue, caption: elementCaption(child, sink) });
    }
    return out;
  };
  // One propMap entry -> the value to emit, or null when this element cannot source it.
  const resolveSource = (spec, it, sink) => {
    if (spec.from === SOURCE.LITERAL) return spec.value;
    if (spec.from === SOURCE.CAPTION) return elementCaption(it, sink);
    if (spec.from === SOURCE.VALUE_ATTR) return it.valueBindTo ? "$" + it.valueBindTo : null;
    if (spec.from === SOURCE.OPTION_CHILDREN) { const o = optionEntriesOf(it, sink); return o.length ? o : null; }
    if (spec.from === SOURCE.MENU_CHILDREN) { const m = menuEntriesOf(it, sink); return m.length ? m : null; }
    // The group side of option ELEMENTS: the group carries an empty `items` and each option is its own child insert
    // (`emitRadioGroup`), so the group can only emit when the options were collected first.
    if (spec.from === SOURCE.OPTION_ELEMENTS) return sink.options?.length ? [] : null;
    return null;
  };
  // A candidate is CLIENT-authored, has no `generator` (in Classic a generator override wins over the itemType
  // switch — the element is whatever it draws, so the table must not answer for it), is not the native page title,
  // is not an image the image builder already emits, and is not one of the standard ACTIONS-menu items:
  // `mapCardActions` claims those by NAME and wires them as Freedom card actions, so emitting one here as well
  // would build the same classic action twice — once as a card action and once as a form button.
  // Selection + emission in ONE inner fn, so neither the candidate chain nor the loop scores against `mapFields`
  // (Sonar CC 15) — the same reason the placement helpers above are their own functions.
  const emitFromTable = () => {
    const candidates = allItems
      .filter((it) => (!it.templateOwned || replacesTemplateButton(it)) && !it.generator && !isPrimaryDisplayItem(it) && !isImageItem(it)
        && !KNOWN_ACTION_ITEMS.has(it.name))
      .map((it, n) => ({ it, n, row: rowForItem(it) }))
      .filter((x) => x.row?.ownedBy === OWNER.TABLE)
      .sort((a, b) => ((a.it.order ?? Infinity) - (b.it.order ?? Infinity)) || (a.n - b.n));
    for (const { it, row } of candidates) {
      // A row with a version-gated `upgrade` (RADIO_GROUP -> crt.RadioGroup) emits it only where the run's registry
      // carries it and an emitter for that upgrade type exists; otherwise the row's own `target` is emitted.
      const sel = resolveRowTarget(row, ctx.registry);
      if (emitProcessButtons(it, row)) continue;
      const emitUpgrade = sel.upgraded ? UPGRADE_EMITTERS[sel.target.componentType] : null;
      if (emitUpgrade) emitUpgrade(it, sel.target);
      else emitTableElement(it, row, sel);
    }
  };
  // The emitter of each `upgrade` component type. An upgrade is a generic row field, but its shape is not: a type
  // with no emitter here keeps its row's fallback `target` rather than being built as a radio group.
  const UPGRADE_EMITTERS = { "crt.RadioGroup": (it, target) => emitRadioGroup(it, target) };
  // ONE candidate's emission. Own fn for the same Sonar CC reason as the placement helpers above: inside the loop
  // every guard here also carried the loop's nesting weight, which is what pushed `mapFields` over the budget.
  // The row's `propMap` resolved against ONE element: the emitted `values`, plus the REQUIRED sources this element
  // could not supply. Own fn for Sonar CC 15, like the placement helpers above.
  const resolveProps = (it, target, sink) => {
    const values = { type: target.componentType };
    const missing = [];
    for (const [prop, spec] of Object.entries(target.propMap || {})) {
      const v = resolveSource(spec, it, sink);
      if (v === null || v === undefined) {
        if (spec.required) missing.push(`${prop} (from classic ${spec.from})`);
        continue;
      }
      values[prop] = v;
    }
    return { values, missing };
  };
  // An element's place on the page, shared by every table emission. Placement deliberately goes through the SAME
  // `routeField` / `computeLayout` closures the fields use (see above).
  const placeElement = (it, values) => {
    const own = resolveOwner(it.parent, index, profileAnchors);
    const parent = routeField(it, own);
    values.layoutConfig = computeLayout(it, own, parent, it.name);
    if (!fieldVisibility(it, own, it.name, { isMiniPage: ctx.isMiniPage, needsDecision })) values.visible = false;
    return parent;
  };
  // The EMITTED element name goes through the same uniquifier the field pass uses. A field is emitted under its
  // COLUMN name, not its classic element name, so a classic LABEL named `Name` beside a field element bound to
  // column `Name` produced TWO inserts called `Name` in one container — applying that diff overwrites one control
  // with the other.
  const uniqueName = (name) => {
    nameCount[name] = (nameCount[name] || 0) + 1;
    return nameCount[name] === 1 ? name : `${name}_${nameCount[name]}`;
  };
  // The Classic template's button that a button of the page's own stands for (see `processButtonMap`).
  const replacesTemplateButton = (it) => (ctx.processButtons.get(it.name) || []).some((b) => !b.reuse && !b.unplaced && b.name !== it.name);
  // A process button ends or keeps the process step, and the process element decides which: the runtime appends the
  // completion to whatever a completing button sends. So it declares no request, the record save, or — when Classic
  // filled page parameters first — a request of the page's own that sets them; an exit that keeps the step open closes
  // the page.
  const PROCESS_CLICK = {
    [BUTTON_REQUEST.NONE]: () => null,
    [BUTTON_REQUEST.CLOSE]: () => CLOSE_PAGE_REQUEST,
    [BUTTON_REQUEST.SAVE]: () => SAVE_RECORD_REQUEST,
    [BUTTON_REQUEST.OWN]: (b) => freedomRequest(b.name, ctx.requestPrefix),
  };
  const emitProcessButton = (it, row, b) => {
    const sink = newSink();
    const values = { type: row.target.componentType, caption: elementCaption({ caption: b.captionKey ?? it.caption, name: b.name }, sink) };
    const parent = placeElement(it, values);
    const request = PROCESS_CLICK[b.request](b);
    if (request) values.clicked = { request };
    if (b.request === BUTTON_REQUEST.OWN)
      sink.handlers.push({ request, element: b.name, componentType: row.target.componentType, classicHandler: b.handler, tier: row.tier });
    const elName = uniqueName(b.name);
    needsDecision.push(...sink.decisions);
    requestHandlers.push(...sink.handlers);
    viewConfigDiff.push({ operation: "insert", name: elName, values, parentName: parent, propertyName: row.target.slot });
    tableElements.push({ classic: b.classic, element: elName, componentType: row.target.componentType, classicKind: itemKindName(it),
      parent, tier: row.tier, caption: values.caption, request, folded: null, process: b.behaviour });
  };
  // Every Freedom button one Classic element becomes. False when the element still has to be built as itself: no process
  // button, or a menu some of whose items do something else.
  const emitProcessButtons = (it, row) => {
    const buttons = ctx.processButtons.get(it.name);
    if (!buttons) return false;
    buttons.filter((b) => !b.reuse && !b.unplaced).forEach((b) => emitProcessButton(it, row, b));
    needsDecision.push(...buttons.filter((b) => b.unplaced).map((b) => ({ kind: "process-menu-item", item: b.classic,
      reason: `${b.own ? "a click on" : "the menu of"} '${it.name}' ${b.own ? "itself runs" : "also holds"} '${b.caption || b.handler}' (classic handler ${b.handler}), which does not end the process step. The menu items that do became buttons of their own, so the menu is not built — decide whether this action gets a button of its own, or is not needed` })));
    const menu = menuItemsUnder(it.name);
    const taken = new Set(buttons.map((b) => b.classic));
    menu.filter((m) => taken.has(m)).forEach((m) => accountedFor.add(m));
    if (!taken.has(it.name) && menu.some((m) => !taken.has(m))) return false;
    accountedFor.add(it.name);
    menusUnder(it.name).forEach((m) => accountedFor.add(m));
    return true;
  };
  const menusUnder = (name) => orderedChildren(name).filter((c) => c.itemType === VIEW_ITEM_TYPE.MENU).flatMap((c) => [c.name, ...menusUnder(c.name)]);
  const menuItemsUnder = (name) => [name, ...menusUnder(name)].flatMap((n) => orderedChildren(n)).filter((c) => c.itemType === VIEW_ITEM_TYPE.MENU_ITEM).map((c) => c.name);
  const emitTableElement = (it, row, sel = null) => {
    const sink = newSink();                   // sub-items absorbed + decisions/handlers held until it really emits
    const { values, missing } = resolveProps(it, row.target, sink);
    // A row is tier A/B for the KIND; a single ELEMENT can still fall short of it — a radio group with no option
    // children, a button with no caption. Emitting a half-configured element would be the silent-drop failure in a
    // new costume, so the instance degrades to the typed ⚠ instead, carrying the exact reason.
    if (missing.length) {
      configGaps.set(it.name, `its Freedom target (${row.target.componentType}) needs ${missing.join(" and ")}, which this classic element does not carry`);
      return;
    }
    const parent = placeElement(it, values);
    // Tier B: the view is automatic, the behaviour is not. The element gets its `clicked` request and the request
    // goes on the worklist — the classic method it came from is already a stub row of its own (the engine resolves
    // a control's click binding as that method's trigger), so this adds the WIRING, not a second copy of the method.
    if (row.target.events?.clicked && it.handlers?.click) {
      const request = freedomRequest(it.name, ctx.requestPrefix);
      values.clicked = { request };
      sink.handlers.push({ request, element: it.name, componentType: row.target.componentType, classicHandler: it.handlers.click, tier: row.tier });
    }
    // `accountedFor` and `tableElements.classic` keep the CLASSIC name: that is what the drop sweep and the reader
    // match on; only the emitted name is uniquified.
    const elName = uniqueName(it.name);
    needsDecision.push(...sink.decisions);
    requestHandlers.push(...sink.handlers);
    viewConfigDiff.push({ operation: "insert", name: elName, values, parentName: parent, propertyName: row.target.slot });
    // Report it as a table element ONLY when it is not already a FIELD. `isField` (designspec) keys on
    // `values.control`, so a control-bound element — `crt.IconRadioButton` is the first — is ALREADY carried by the
    // field row, the field count and the field gate. Publishing it here as well gave it TWO Layout rows and two
    // coverage rows for one control, against the repo's own "exactly one Layout row per emitted control" rule.
    // The test is the emitted `values.control`, not the row's propMap, so the two predicates cannot drift.
    if (values.control == null) {
      tableElements.push({ classic: it.name, element: elName, componentType: row.target.componentType, classicKind: itemKindName(it),
        parent, tier: row.tier, caption: values.caption ?? values.label ?? null,
        request: values.clicked?.request || null, folded: sink.claimed.length ? [...sink.claimed] : null, process: null });
    }
    accountedFor.add(it.name);
    sink.claimed.forEach((c) => accountedFor.add(c));
    // A radio group's selection IS an entity column, so it needs the same attribute + PDS column a field gets —
    // without them the `control` binding points at an attribute nothing defines and the control never loads.
    if (row.target.propMap?.control && it.valueBindTo) {
      attributes[it.valueBindTo] = { modelConfig: { path: "PDS." + it.valueBindTo } };
      pdsColumns[it.valueBindTo] = { path: it.valueBindTo };
    }
    // The run fell back to the row's target while the index DOES carry the upgrade on some version: the registry
    // could not show that the target stand has it (no stand export, no pinned version), so say what a stand that has
    // it would get and how to ask for it. Silent when the index carries the upgrade nowhere.
    if (sel?.availableIn?.length) needsDecision.push({ kind: "registry-upgrade-available", item: it.name,
      reason: `${itemKindName(it)} '${it.name}' was built as ${row.target.componentType}, which every indexed platform version renders. ${row.upgrade.componentType} — the closer match, with named options business rules can address — is in the component registry for ${sel.availableIn.join(", ")}, but ${upgradeRemedy(row.upgrade.componentType)}` });
  };
  // Why the run could not show the target stand carries the upgrade, and the one remedy that changes that. A run that
  // already pinned a version the index does not know, or named an export that could not be read, asked for a specific
  // stand: telling it to pin a version would repeat what it did, so only the stand's own export is named.
  const upgradeRemedy = (upgradeType) => {
    const rerun = `and re-run \`--plan --out\` to build ${upgradeType} on a stand that has it`;
    const unindexed = ctx.registry?.unindexedVersion || ctx.registryUnindexedVersion;
    if (ctx.registry?.source === "unreadable-export")
      return `the component registry the manifest named could not be read, so the run fell back to the vendored index and cannot show that the target stand carries it. Supply a readable \`manifest.componentRegistry\` (the stand's registry export) ${rerun}`;
    if (unindexed)
      return `the pinned platform version '${unindexed}' is not in the engine's vendored component index, so only the target stand's own registry export can show it carries it. Supply \`manifest.componentRegistry\` (the stand's registry export) ${rerun}`;
    return `this run's registry cannot show that the target stand carries it. Supply \`manifest.componentRegistry\` (the stand's registry export) or \`manifest.platformVersion\` ${rerun}`;
  };

  // ---- RADIO_GROUP -> crt.RadioGroup, the version-gated upgrade of the RADIO_GROUP row --------------------------
  // The group is built with `items: []` and ONE named crt.RadioGroupItem child per built classic option (the classic
  // option element's own name), because that is how crt.RadioGroup stores options and what lets a business rule or a
  // package address a single option; a split group also gets hidden copies of the other groups' options (below). Every piece below is its own fn for Sonar CC 15.
  const radioGroups = [];                     // every built group { name, attr, options, spec }, for the split-group pass
  // The classic binding without a ContentBuilder `$` prefix (`value: { bindTo: "$UsrAttr" }`), and whether it had
  // one: the `$` prefix is how a ContentBuilder page names a page attribute, so it is evidence of its own.
  const radioAttr = (it) => {
    if (typeof it.valueBindTo !== "string") return { attr: null, dollar: false };
    return { attr: it.valueBindTo.replace(/^\$/, "") || null, dollar: it.valueBindTo.startsWith("$") };
  };
  // What the group is bound to, from positive evidence only:
  // - `column`: the entity columns carry the name — the PDS attribute + column the fallback emits;
  // - `attribute`: a `$` binding or an attribute the classic view model declares — a view-model attribute with no PDS
  //   path (a PDS path would point at a column that does not exist);
  // - `missing-column`: entity columns were supplied and carry neither — the PDS binding is kept and the group is
  //   reported, because guessing "page attribute" would build a group whose value is never saved;
  // - `unknown`: no entity columns and no other evidence — the PDS binding the fallback emits is kept.
  const radioBinding = (attr, dollar) => {
    const classic = (ctx.eff.attributes || []).find((a) => a.name === attr) || null;
    if (ctx.cols[attr] != null) return { kind: "column", type: ctx.colMeta(attr).type, classic };
    if (dollar || classic) return { kind: "attribute", type: null, classic };
    return { kind: Object.keys(ctx.cols).length ? "missing-column" : "unknown", type: null, classic };
  };
  const LOOKUP_TYPES = new Set([DATA_VALUE_TYPE.GUID, DATA_VALUE_TYPE.LOOKUP]);
  const GUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  // The column type as clio spells it ("Lookup", "Guid") or as a numeric code ("10", "0"), normalized like every
  // other column type the mapper reads. A binding with no type at all (no column, no declared dataValueType) whose
  // every option value is a record id is a lookup group too: custom values cannot hold record ids either way.
  const isLookupBinding = (b, options) => ["lookup", "guid"].includes(normalizeDvt(String(b?.type ?? "").toLowerCase()))
    || b?.classic?.isLookup === true || LOOKUP_TYPES.has(b?.classic?.dataValueType)
    || (b?.type == null && b?.classic?.dataValueType == null && options.length > 0
      && options.every((c) => typeof c.optionValue === "string" && GUID_RX.test(c.optionValue)));
  // The option children: classic child items carrying a literal `value` (the same test `optionEntriesOf` uses).
  const radioOptionsOf = (it, sink) => {
    const out = orderedChildren(it.name).filter((c) => c.optionValue !== null && c.optionValue !== undefined);
    out.forEach((c) => sink.claimed.push(c.name));
    return out;
  };
  // Why THIS group cannot be built as crt.RadioGroup, or null. Each reason names what the reader has to port by hand;
  // the drop sweep prefixes it with `classic RADIO_GROUP '<name>'`, so the ⚠ is typed by kind.
  const radioGap = (it, attr, binding, options) => {
    if (attr && isLookupBinding(binding, options))
      return `it is bound to the lookup (Guid) ${binding.kind === "attribute" ? "attribute" : "column"} '${attr}' — crt.RadioGroup custom values cannot hold record ids, and the lookup values source is not mapped; rebuild the group on that lookup column by hand (Values source: Lookup)`;
    if (options.length) return null;
    const kids = orderedChildren(it.name).length;
    if (kids) return `its Freedom target (crt.RadioGroup) needs option elements, and none of its ${kids} child item(s) carries a literal option value (the legacy card format, or options filled from code) — port the options by hand`;
    return "its Freedom target (crt.RadioGroup) needs option elements, and its options are not declared in the schema (built in code) — port them by hand, or bind the group's `items` to an attribute the page fills";
  };
  const radioOptionCaption = (child, optName) => {
    const key = `${optName}_caption`;
    const hit = ctx.pageText(child.caption) ?? ctx.pageText(child.name + "Caption");
    if (hit) ctx.registerText(key, hit);
    else {
      const named = child.caption ? ` ('${child.caption}')` : "";
      needsDecision.push({ kind: "element-caption", item: optName,
        reason: `radio group option '${optName}' has no caption the page strings resolve${named} — author the localized string for resource '${key}'` });
    }
    return `#ResourceString(${key})#`;
  };
  const radioOptionSource = (spec, child, optName) => {
    if (spec.from === SOURCE.OPTION_VALUE) return child.optionValue;          // typed: true/false, numbers, text
    if (spec.from === SOURCE.OPTION_CAPTION) return radioOptionCaption(child, optName);
    if (spec.from === SOURCE.OPTION_DISABLED) return child.enabled === false ? true : null;
    return null;
  };
  // An option Classic never shows (a static `visible: false`) is not built: a built option is shown, so building it
  // would offer a value Classic never offered (the only hidden options are a split group's copies of options other
  // groups build). It is reported, never dropped silently, and having no built option it is copied into no group.
  const reportHiddenRadioOption = (child, groupName) => needsDecision.push({ kind: "radio-option-hidden", item: child.name,
    reason: `radio group option '${child.name}' (group '${groupName}', value ${JSON.stringify(child.optionValue)}) is hidden in Classic (visible: false), so it is not built — a record that already holds that value shows it as an extra, disabled option. Build the option and hide it with a page business rule ("Hide elements") if it must stay addressable` });
  // What a bound `enabled` names, when the option can bind its `disabled` to it: a Boolean entity column, or a Boolean
  // page attribute the classic view model declares. A view-model method, an unknown name, a non-Boolean column or
  // attribute, or a binding that carries a classic converter (Classic used the CONVERTED value) yields null. A
  // declared attribute with no `dataValueType` is not Boolean, like a column of unknown type: Classic read its value
  // by truthiness, which an inverted Boolean binding does not reproduce for every value it may hold.
  const isBooleanDvt = (t) => normalizeDvt(String(t ?? "").toLowerCase()) === "boolean";
  const radioEnabledKind = (name, converter) => {
    if (converter) return null;
    if (ctx.cols[name] != null) return isBooleanDvt(ctx.colMeta(name).type) ? "column" : null;
    const declared = (ctx.eff.attributes || []).find((a) => a.name === name);
    return declared && isBooleanDvt(declared.dataValueType) ? "attribute" : null;
  };
  // A bound `enabled` becomes the option's live `disabled`, inverted. The column or page attribute it reads is defined
  // the way a group bound to it would define it, unless the page already defines it.
  const bindOptionEnabled = (name, kind, groupName) => {
    if (!Object.hasOwn(attributes, name)) {
      const classic = (ctx.eff.attributes || []).find((a) => a.name === name) || null;
      bindRadioAttribute(name, { kind, classic }, groupName);
    }
    return "$" + name + " | crt.InvertBooleanValue";
  };
  const reportOptionEnabled = (optName, groupName, name, converter) => {
    const why = converter
      ? `through the classic converter '${converter}', which a plain binding would drop`
      : "which is neither a Boolean entity column nor a Boolean page attribute the classic page declares (a view-model method, a non-Boolean or untyped column or attribute, or a name the page does not define)";
    needsDecision.push({ kind: "radio-option-rule", item: optName,
      reason: `radio group option '${optName}' (group '${groupName}') is enabled by '${name}' ${why} — port '${name}' as a converter or a page attribute and bind the option's disabled to it (inverted)` });
  };
  const applyOptionEnabled = (child, values, optName, groupName) => {
    const name = child.handlers?.enabled;
    if (!name) return;
    const converter = child.handlerConverters?.enabled ?? null;
    const kind = radioEnabledKind(name, converter);
    if (kind) values.disabled = bindOptionEnabled(name, kind, groupName);
    else reportOptionEnabled(optName, groupName, name, converter);
  };
  // One option child insert, returned as { name, value, values } for the split-group pass (null when it is not built). A bound
  // `visible` cannot be expressed on the option itself: it becomes a business rule on the named option ("Hide
  // elements"), raised as a decision naming the option and the attribute.
  const emitRadioOption = (child, groupName, spec) => {
    if (child.visible === false) { reportHiddenRadioOption(child, groupName); return null; }
    const optName = uniqueName(child.name);
    const values = { type: spec.componentType };
    for (const [prop, s] of Object.entries(spec.propMap || {})) {
      const v = radioOptionSource(s, child, optName);
      if (v !== null && v !== undefined) values[prop] = v;
    }
    applyOptionEnabled(child, values, optName, groupName);
    viewConfigDiff.push({ operation: "insert", name: optName, values, parentName: groupName, propertyName: spec.slot });
    if (child.visible === "dynamic") {
      const by = child.handlers?.visible ? `the classic attribute '${child.handlers.visible}'` : "a bound classic condition";
      needsDecision.push({ kind: "radio-option-rule", item: optName,
        reason: `radio group option '${optName}' (group '${groupName}') is shown by ${by}, which an option element cannot bind — add a page business rule that hides option '${optName}' while that condition is false` });
    }
    return { name: optName, value: child.optionValue, values };
  };
  const bindRadioAttribute = (attr, binding, groupName) => {
    if (binding.kind === "attribute") { definePageAttribute(attr, binding.classic); return; }
    attributes[attr] = { modelConfig: { path: "PDS." + attr } };
    pdsColumns[attr] = { path: attr };
    if (binding.kind !== "missing-column") return;
    const near = nearestColumns(attr, ctx.cols);
    const hint = near.length ? ` (nearest entity columns: ${near.join(", ")})` : "";
    needsDecision.push({ kind: "radio-group-binding", item: groupName,
      reason: `radio group '${groupName}' is bound to '${attr}', which is neither a column of the entity${hint} nor an attribute the classic page declares — it is kept bound to PDS.${attr}, so its value is saved only if that column exists. Confirm the column (a renamed column: rebind the group), or declare '${attr}' as a page attribute` });
  };
  const emitRadioGroup = (it, target) => {
    const sink = newSink();
    const { attr, dollar } = radioAttr(it);
    const binding = attr ? radioBinding(attr, dollar) : null;
    const options = radioOptionsOf(it, sink);
    const gap = radioGap(it, attr, binding, options);
    if (gap) { configGaps.set(it.name, gap); return; }
    sink.options = options;
    const { values, missing } = resolveProps(it, target, sink);
    if (missing.length) {
      configGaps.set(it.name, `its Freedom target (${target.componentType}) needs ${missing.join(" and ")}, which this classic element does not carry`);
      return;
    }
    values.control = "$" + attr;
    const parent = placeElement(it, values);
    const elName = uniqueName(it.name);
    needsDecision.push(...sink.decisions);
    viewConfigDiff.push({ operation: "insert", name: elName, values, parentName: parent, propertyName: target.slot });
    const built = options.map((child) => emitRadioOption(child, elName, target.children)).filter(Boolean);
    accountedFor.add(it.name);
    sink.claimed.forEach((c) => accountedFor.add(c));
    bindRadioAttribute(attr, binding, elName);
    radioGroups.push({ name: elName, attr, options: built, spec: target.children });
  };
  // A SPLIT group: one attribute shown in several classic groups, each with its own options. Each becomes its own
  // crt.RadioGroup, and crt.RadioGroup shows a value that is not among its options as an extra, disabled option,
  // where Classic left the other group empty. A value it carries as a HIDDEN option shows nothing selected instead,
  // so after its own options each group gets a `visible: false` copy of every other group's built option whose value
  // it lacks (deduplicated by value, the first occurrence wins). The copies are option children like the others, so
  // they add no Layout row and, having no classic element, nothing to the drop sweep. A copy carries the built
  // option's value and caption under the children spec's own keys, plus the spec's `hidden` key, so a renamed propMap
  // key cannot leave the copies on the old one.
  const COPY_SOURCES = new Set([SOURCE.OPTION_VALUE, SOURCE.OPTION_CAPTION]);
  const hiddenCopyValues = (spec, o) => {
    const values = { type: spec.componentType };
    for (const [prop, s] of Object.entries(spec.propMap || {})) if (COPY_SOURCES.has(s.from) && prop in o.values) values[prop] = o.values[prop];
    values[spec.hidden.prop] = spec.hidden.value;
    return values;
  };
  const emitHiddenRadioCopies = (group, others) => {
    const seen = new Set(group.options.map((o) => o.value));
    for (const o of others.flatMap((g) => g.options)) {
      if (seen.has(o.value)) continue;
      seen.add(o.value);
      const values = hiddenCopyValues(group.spec, o);
      viewConfigDiff.push({ operation: "insert", name: uniqueName(group.name + "_" + o.name), values, parentName: group.name, propertyName: group.spec.slot });
    }
  };
  const emitSplitRadioCopies = () => {
    const byAttr = new Map();
    for (const g of radioGroups) byAttr.set(g.attr, [...(byAttr.get(g.attr) || []), g]);
    for (const groups of byAttr.values()) {
      if (groups.length < 2) continue;
      for (const g of groups) emitHiddenRadioCopies(g, groups.filter((x) => x !== g));
    }
  };
  emitFromTable();
  emitSplitRadioCopies();

  needsDecision.push(...foldFieldSummaries({ collisionByContainer, fieldControlCols, secretCols, dupBoundCols,
    splitIslands, distinctProfileIslands, payloadFields, fieldsWithTitle }));
  if (computedAttrFields.length) needsDecision.push(computedAttributeFieldsDecision(computedAttrFields));
  // headerLayout — the Classic page carries a WIDE, populated Header block (fields in the header, not just the
  // title). This is the signal that the Freedom target should be the top-area template (area on top), so the
  // header elements land in TopAreaProfileContainer rather than being crammed into the narrow left profile.
  return { viewConfigDiff, attributes, pdsColumns, needsDecision, accountedFor, profileRegion,
    // tier-B wiring (an emitted element's `clicked` request) and the per-element reasons a
    // table-emitted kind could NOT be built, which the drop sweep quotes instead of a generic "no mapping".
    requestHandlers, configGaps, tableElements,
    // the page attributes the fields and radio groups create (no entity column): `mapImperativeMembers` does not ask for them
    pageAttributes,
    headerLayout: headerIsWide ? "wide" : null };
}

// details: STANDARD features (A3 → Freedom analog) vs genuine custom details (Expanded list). Dedups by
// signature, ensures the owning tab exists (via the shared container builder), and resolves titles/columns
// from manifest.detailSchemas. Returns details[]/standardFeatures[] + its needsDecision[]/accountedFor[].
// A bundled detail's inline-editable-grid config (dinfo.addMode.editableGrid) → the `editable` shape the design
// spec renders ("Editable list" + how to enable it); any other detail → null (a standard Expanded list whose
// add/edit/delete rides the child edit page). Extracted from buildCustomDetail so the new-logic doesn't pile onto
// mapDetails' cognitive complexity (Sonar S3776) and can carry its own golden.
function detectDetailAddMechanism(dinfo) {
  const am = dinfo?.addMode;
  if (!am?.editableGrid) return null;
  // no `enableVia` build recipe: HOW to make a Freedom grid inline-editable (`crt.DataGrid`
  // editable/itemsCreation properties, resolved via get-component-info) is builder mechanics the build step owns —
  // the plan states the human fact (this detail is inline-editable, and WHICH columns), not the component wiring.
  return {
    columns: am.editableColumns?.length ? am.editableColumns : null,
    addVia: am.lookup ? "add existing via lookup" : null,
  };
}

function mapDetails(ctx, containers, profileRegion) {
  const { index, profileAnchors, detailSchemas, pageText, registerText, payloadDetails, componentAvailable, registrySource, registryUnindexedVersion, featureStatus } = ctx;
  const { ensureTab } = containers;
  const needsDecision = [], details = [], standardFeatures = [], withheldFeatures = [], accountedFor = new Set(), carriedMethods = new Set();
  // #11 dedup: the SAME detail (schema+entity+FK) can be declared under more than one key or re-placed
  // across schemas → without dedup it is emitted TWICE (once resolved into a tab, once with tab:null).
  // Resolve each placement first, then collapse by signature, KEEPING the entry whose parent resolves to
  // a tab (the real placement) and dropping the phantom.
  const detailSig = (d) => [d.schemaName, d.entitySchemaName, d.detailColumn, d.masterColumn].join("|");
  // place the detail in its owning TAB (ancestry-resolved), preserving order. Own fn for Sonar CC 15.
  const resolvePlacement = (d) => {
    const own = d.parent ? resolveOwner(d.parent, index, profileAnchors) : { kind: "unresolved" };
    const profileTab = own.kind === "profile" ? profileRegion(own) : null;
    const tab = own.kind === "tab" ? own.tab : profileTab;
    return { own, tab };
  };
  const bySig = new Map();
  for (const d of payloadDetails) {
    accountedFor.add(d.key); if (d.schemaName) accountedFor.add(d.schemaName);
    const { own, tab } = resolvePlacement(d);
    const sig = detailSig(d);
    const cur = bySig.get(sig);
    if (!cur) bySig.set(sig, { d, tab, own });
    else if (cur.tab == null && tab != null) { cur.d = d; cur.tab = tab; cur.own = own; } // prefer a resolved placement
    else if (!cur.d.caption && d.caption) cur.d = { ...cur.d, caption: d.caption }; // else keep first, backfill caption on a COPY (don't mutate the shared input detail — mapToFreedom stays pure)
  }
  // A standard Creatio feature is recognised by the detail SCHEMA name, OR (when auto-named SchemaNDetail hides
  // it) by its file-storage ENTITY (*File → Attachments) / ContactCommunication. Own fn for Sonar CC 15.
  const matchDetailFeature = (d, dentity, dinfo) => {
    // ONE resolution, in the table's own documented order: exact schema name, then longest suffix, then the
    // ENTITY fallbacks. `meta.byEntity` is what tells the plan the match was inferred rather than named.
    const r = resolveFeatureRow(d.schemaName, dentity, { detailColumn: d.detailColumn, columns: dinfo?.columns ?? null });
    return { feat: r ? featureView(r) : null, featByEntity: !!r?.meta?.byEntity };
  };
  // A standard feature → its Freedom analog (A3), NOT a rebuilt detail. Records the feature + a decision.
  const emitStandardFeature = (d, dentity, tab, feat, featByEntity, listTitle = null) => {
    const settings = feat.feature === FEATURE_CONNECTIONS ? connectionSettings(d, ctx) : null;
    if (settings) {
      settings.needsDecision.forEach((x) => needsDecision.push(x));
      settings.carriedMethods.forEach((m) => { carriedMethods.add(m); accountedFor.add(m); });
    }
    standardFeatures.push({ feature: feat.feature, freedom: feat.freedom, classicDetail: d.schemaName, detailKey: d.key || null, entity: dentity, tab, templateProvided: !!feat.templateProvided, inferredFromEntity: featByEntity, uiShape: feat.uiShape || "list", note: feat.note || null,
      caption: listTitle?.text ?? null, captionKey: listTitle?.key ?? null, captionSource: listTitle?.source ?? null,
      ...(settings ? { element: d.key, connections: settings.connections } : {}),
      ...(awaitsPlacement(d) ? { unplaced: true } : {}) });
    const featWhat = featByEntity ? `detail over the entity '${dentity}' (classic schema '${d.schemaName}') is the` : `classic '${d.schemaName}' is the`;
    const featProvided = feat.templateProvided
      ? " — some Freedom form templates ship it and some do not: read the chosen one on the stand, then merge onto the component it ships or insert one"
      : "; confirm the exact Freedom component + wiring";
    const featInferred = featByEntity ? ` — inferred from the entity name; confirm this is ${feat.feature} and not a business detail` : "";
    const featNote = feat.note ? ` — ${feat.note}` : "";
    needsDecision.push({ kind: "standard-feature", item: d.schemaName || dentity,
      reason: `${featWhat} ${feat.feature} feature → use ${feat.freedom} (A3 replacement, NOT a generic detail)${featProvided}${featInferred}${featNote}` });
  };
  // The decisions a genuine (non-feature) related list raises: unresolved name, unplaced tab, undeterminable
  // editability, its SEPARATE child edit-page migration, and an unresolved caption. Own fn for Sonar CC 15.
  const flagDetailIssues = (d, dinfo, dentity, tab, detailTitle, detailTexts) => {
    if (/^Schema\d+Detail$/.test(d.schemaName || "") && !dinfo) {
      const childEntityNote = dentity ? ` (child entity '${dentity}')` : "";
      needsDecision.push({ kind: "detail-unresolved", item: d.schemaName,
        reason: `detail schema '${d.schemaName}' is an auto-generated classic name${childEntityNote} — fetch its schema and pass it as manifest.detailSchemas (get-classic-page-sources gathers these automatically) to resolve the real columns and caption before building; do NOT ship a related list under a placeholder name` });
    }
    if (d.parent && !tab) needsDecision.push({ kind: "detail-placement", item: d.schemaName || d.key,
      reason: `could not resolve which tab detail '${d.key}' belongs to (parent '${d.parent}' unresolved) — confirm target tab` });
    // editability lives in the detail's OWN config. When bundled (dinfo), the INLINE-EDITABLE-GRID case is read
    // from the grid config (buildCustomDetail → `editable`); any other bundled detail is a standard related list
    // whose add/edit/delete happens through the child EDIT PAGE (surfaced next as `detail-editpage`), so there is
    // nothing extra to decide. Only a detail whose schema was NOT bundled is genuinely undeterminable — flag THAT.
    if (!dinfo) needsDecision.push({ kind: "detail-editability", item: d.schemaName || d.key,
      reason: `allowed detail actions (view-only vs add/edit/delete) can't be read — the detail's own schema was not bundled. Pass it via manifest.detailSchemas["${d.schemaName || d.key}"] (get-classic-page-sources gathers these); an inline-editable grid then resolves from its grid config, otherwise it defaults to standard add/edit/delete via the child edit page. Or confirm view-only.` });
    needsDecision.push({ kind: "detail-editpage", item: dentity || d.schemaName || d.key,
      reason: `related list '${d.schemaName || d.key}' opens the '${dentity || "child entity"}' record form on add/edit — that Freedom edit page (and mini page, if the classic detail used one) is a SEPARATE migration: ensure a Freedom form for '${dentity || "the child entity"}' exists, or migrate it as a follow-on page` });
    if (!detailTitle) needsDecision.push(detailCaptionDecision(d));
    for (const t of detailTexts) if (t.text == null) needsDecision.push(detailTextDecision(d, t));
  };
  // Build the emitted detail record (Expanded / inline-Editable list) — editable-grid intent + columns.
  const buildCustomDetail = (d, dinfo, dentity, tab, detailTitle, detailTexts) => {
    const editable = detectDetailAddMechanism(dinfo);
    if (detailTitle) registerText(detailTitle.key, detailTitle);
    for (const t of detailTexts) if (t.text != null) registerText(t.key, t);
    details.push({
      composite: editable ? "Editable list" : "Expanded list", entity: dentity, detailSchema: d.schemaName,
      caption: detailTitle?.text ?? null, tab, order: d.order ?? null, dataSourceScope: "viewElement",
      // the title's page key and Classic source, and the texts the detail body shows (its `Resources.Strings.*`)
      captionKey: detailTitle?.key ?? null, captionSource: detailTitle?.source ?? null,
      texts: detailTexts,
      columns: dinfo?.columns?.length ? dinfo.columns : null,
      editable,
      // the Classic element name of the detail: the plan names the list's quick filters and grid after it
      element: d.key || null,
      // what users can do with the list besides its columns; null when the detail's schema was not bundled
      features: detailFeaturesOf(d, dinfo),
      ...(awaitsPlacement(d) ? { unplaced: true } : {}),
      dependency: d.detailColumn ? { attributePath: d.detailColumn, relationPath: "PDS." + (d.masterColumn || "Id") } : null,
      actions: "unresolved",
      note: d.detailColumn ? null : "child FK (detailColumn) not in details block — resolve from detail schema",
    });
  };
  // A list-shaped standard feature is titled like any related list: its Classic title in every culture. No title is
  // a `detail-caption` decision only when the page names one (`captionName`) or the detail's strings were supplied;
  // with neither, the list keeps its standard title. Component-shaped features carry no list title.
  const standardFeatureTitle = (d, dinfo, feat) => {
    if ((feat.uiShape || "list") !== "list" && !feat.titled) return null;
    const title = classicDetailTitle(d, dinfo, pageText);
    if (title) registerText(title.key, title);
    else if (d.captionName || dinfo?.strings) needsDecision.push(detailCaptionDecision(d));
    return title;
  };
  // Emit ONE deduped placement: a standard feature (A3 analog) or a rebuilt custom detail. Own fn for Sonar CC 15.
  const emitDetail = ({ d: declared, tab, own }) => {
    // A `build` answer to the unplaced question puts the detail back: it is built like a placed one, and its tab is
    // then the open question.
    const answered = declared.parent ? null : featureStatus([unplacedConfirmId(declared)]);
    const d = answered?.status === "build" ? { ...declared, placementApproved: true } : declared;
    // Ensure the OWNING tab is emitted as a container so a tab holding ONLY details is still built (+ caption).
    if (own?.kind === "tab") ensureTab(own.tab, own.tabTemplateOwned, needsDecision, accountedFor);
    const dinfo = detailSchemas[d.schemaName];       // #11(ii)/B2 — real child entity + list columns, when supplied
    const dentity = d.entitySchemaName || dinfo?.entity || null;
    const { feat, featByEntity } = matchDetailFeature(d, dentity, dinfo);
    // A detail Classic declares but never places is not shown there: building it, a standard feature included, adds a
    // surface the user never had, so it waits for their approval.
    if (!d.parent) needsDecision.push(unplacedDetailDecision(d, feat?.feature, chainIsComplete(ctx.eff), answered));
    if (d.placementApproved) needsDecision.push({ kind: "detail-placement", item: d.schemaName || d.key,
      reason: `the user approved building detail '${d.key}', which Classic placed in no tab — confirm target tab` });
    if (feat?.requiresRegistry && !componentAvailable(feat.componentType)) {
      const decided = featureStatus(withheldIds(feat.feature, d.schemaName || d.key));
      needsDecision.push(unavailableFeatureDecision(d, feat, registrySource, registryUnindexedVersion, decided));
      // A `build` answer builds it as if the registry carried it; anything else keeps its Classic place on record.
      if (decided?.status !== "build") { withheldFeatures.push(withheldFeature(d, dentity, tab, feat, dinfo, ctx, registrySource)); return; }
    }
    if (feat) { emitStandardFeature(d, dentity, tab, feat, featByEntity, standardFeatureTitle(d, dinfo, feat)); return; }
    const detailTitle = classicDetailTitle(d, dinfo, pageText);
    const detailTexts = classicDetailTexts(d, dinfo);
    flagDetailIssues(d, dinfo, dentity, tab, detailTitle, detailTexts);
    buildCustomDetail(d, dinfo, dentity, tab, detailTitle, detailTexts);
  };
  for (const entry of bySig.values()) emitDetail(entry);
  return { details, standardFeatures, withheldFeatures, needsDecision, accountedFor, carriedMethods };
}

// THE DETAIL FEATURE INVENTORY on the mapped detail: the body scan (`scanDetailFeatures`) plus the page element each
// quick filter becomes. The element name is published so `--verify` can find the built control by name and type.
// null when the detail's schema was not bundled: the inventory is then unknown, not empty.
function detailFeaturesOf(d, dinfo) {
  const f = dinfo?.features;
  if (!f) return null;
  const owner = d.key || d.schemaName || "Detail";
  return { ...f, quickFilters: (f.quickFilters || []).map((q) => ({ ...q, element: `${owner}QuickFilterBy${q.attribute}` })) };
}

// A detail Classic declares but never places on the page (no diff item puts it in a tab) is not shown to its users.
// Nothing is built or dropped on the engine's say-so, a blanket hide rule included: the user approves either way.
// The text says no more than the input supports: the engine sees only the FETCHED layers, so a detail no fetched layer
// places was hidden from users only when the parent chain is known to be complete. With a missing, skeletal or partial
// seed a layer that was not fetched may place it, and the question says so instead of asserting what users saw.
// The answer is recorded on the question's own confirm row (`confirm:detail-unplaced:<item>`): `build` builds the
// detail and asks for its tab (`detail-placement`); any other answer, or none, builds nothing for it.
const unplacedConfirmId = (d) => `confirm:detail-unplaced:${d.schemaName || d.key}`;
const awaitsPlacement = (d) => !d.parent && !d.placementApproved;
const UNPLACED_SEEN = {
  complete: "no layer of the page's complete chain places it in a tab, so its users never saw it",
  partial: "no FETCHED layer places it in a tab, but the parent chain is not known to be complete (no seed, or a skeletal or partial one): a layer missing from the manifest may place it. Complete the chain before answering",
};
function unplacedDetailDecision(d, feature, chainComplete, answered = null) {
  const item = d.schemaName || d.key;
  const what = feature ? `the ${feature} detail '${item}'` : `detail '${item}'`;
  const seen = chainComplete ? UNPLACED_SEEN.complete : UNPLACED_SEEN.partial;
  const base = { kind: "detail-unplaced", item, chainComplete, ...(feature ? { feature } : {}), ...(answered ? { decidedBy: answered.key } : {}) };
  if (answered?.status === "build") {
    return { ...base, reason: `${what} is declared on the Classic page; ${seen}. Answered build (${answered.decision || answered.key}): it is built, and its tab is the \`detail-placement\` question` };
  }
  return { ...base, reason: `${what} is declared on the Classic page; ${seen}. Answer build or Won't do on this row; a build answer builds it and then asks for its tab. Nothing is built for it until the user answers` };
}
// Whether the merged chain is complete enough to say what Classic users saw: a real seed that is neither skeletal nor
// partial, or a page verified to have no parent template.
const chainIsComplete = (eff) => {
  const q = eff?.seedQuality;
  return eff?.noParentTemplate === true || (!!q && q.seeded && !q.looksSkeletal && !q.possiblyPartial);
};

// The packages of the Creatio platform itself: Creatio's own `Crt…` and `Terrasoft…` packages and the base ones. A
// template layer from any other package (a customer's or a vendor's) carries details its users saw on this page, so
// each becomes a plan row instead of silent context. A layer whose `pkg` is blank names no package, so its details
// are reported as not checked.
const PLATFORM_PACKAGE = /^(?:Crt\w*|Base|NUI|UIv2|Platform\w*|Core|Terrasoft\w*)$/i;
// A layer's `pkg` is the package name itself (what `get-classic-page-sources` writes, e.g. `Samarasoft.Logging`), or
// `Schema/Package` (the form the module contract documents); either way the package is the part after any `/`.
const layerPackage = (pkg) => { const s = String(pkg || "").trim(); return s.slice(s.indexOf("/") + 1).trim() || null; };
const nonPlatformLayer = (pkg) => { const p = layerPackage(pkg); return !!p && !PLATFORM_PACKAGE.test(p); };
export const isPlatformPackage = (pkg) => { const p = layerPackage(pkg); return !!p && PLATFORM_PACKAGE.test(p); };
function inheritedLayerDetails(eff) {
  return (eff.details || []).filter((d) => d.fromTemplate && (d.provenance || []).some(nonPlatformLayer))
    .map((d) => {
      const layer = (d.provenance || []).findLast(nonPlatformLayer);
      return { key: d.key, schemaName: d.schemaName || null, entity: d.entitySchemaName || null, layer, parent: d.parent || null,
        conditions: [...layerConditions(eff, layer), ...visibleBinding(eff, d.key)] };
    });
}
// THE CONDITIONS A TEMPLATE LAYER PUTS ON ITS DETAIL: every access check in a method body of the layer that declares
// it. The layer is the link, not the call path: a layer hides its tab through helpers of its own (`removeTab`) and
// binds `visible` to an attribute a service answer sets, so only the layer holds all of a detail's conditions.
function layerConditions(eff, layer) {
  const checks = (eff.methods || []).flatMap((m) => (m.layers || []).filter((l) => l.pkg === layer)
    .flatMap((l) => (l.facts?.accessChecks || []).map((c) => ({ ...c, method: m.name }))));
  const byKey = new Map();
  for (const c of checks) if (!byKey.has(`${c.kind} ${c.name}`)) byKey.set(`${c.kind} ${c.name}`, c);
  return [...byKey.keys()].sort((a, b) => a.localeCompare(b)).map((k) => byKey.get(k));
}
// A detail whose element, or any container it sits in (its tab, a group), has `visible` bound to a page value is shown
// only when that value says so, whether or not the layer's checks that set it were recognised. One condition per bound
// element, the detail's own first.
export const VISIBLE_BINDING = "visible-binding";
function visibleBinding(eff, key) {
  const byName = new Map((eff.items || []).map((i) => [i.name, i]));
  const bound = [];
  const seen = new Set();
  for (let item = byName.get(key); item && !seen.has(item.name); item = byName.get(item.parent)) {
    seen.add(item.name);
    if (item.visible === "dynamic") bound.push({ kind: VISIBLE_BINDING, name: item.name });
  }
  return bound;
}
const CONDITION_LABEL = { "operation-right": "operation right", "sys-setting": "system setting", "feature-toggle": "feature", service: "service",
  [VISIBLE_BINDING]: "`visible` binding of the element" };
// One condition as plan text: its kind, its name in code quotes, and the method that checks it. `escape` is the
// table cell's escaping, applied to the names only, so the code quotes stay quotes.
export function conditionText(c, escape = (x) => x) {
  const method = c.method ? " (" + escape(c.method) + ")" : "";
  return `${CONDITION_LABEL[c.kind] || c.kind} \`${escape(c.name)}\`${method}`;
}
export const conditionsText = (conditions, escape) => conditions.map((c) => conditionText(c, escape)).join(", ");
// What the detail shows only to some users. No recommendation, as for the detail itself: whether those users still
// need the guard is the user's call.
function inheritedConditionDecision(d) {
  const name = d.schemaName || d.key;
  // the detail's own Won't do leaves no list to guard, so it closes this question too
  return { kind: "detail-inherited-condition", item: name, layer: d.layer, conditions: d.conditions, dropsWith: [`confirm:detail-inherited:${name}`],
    reason: `detail '${name}' is shown in Classic only as the template layer '${d.layer}' allows: it checks ${conditionsText(d.conditions)}. Decide: port these conditions to the Freedom page, or drop them — the list then shows to every user who can open the page` };
}
// Template details whose layers name no package at all: whether they are inherited from a customer or vendor layer
// was NOT checked, which the plan has to say rather than show an empty list that reads as "nothing inherited".
function uncheckedTemplateDetails(details) {
  return (details || []).filter((d) => d.fromTemplate && !(d.provenance || []).some(layerPackage)).map((d) => d.schemaName || d.key);
}
// No recommendation either way: whether a vendor's or a customer's inherited detail still belongs on the page is the
// user's call, and a recommendation is the answer they would give without reading the question.
// Like the unplaced question, it claims what Classic users saw only as far as the input supports: placed in a tab, or
// placed by no layer of a complete chain; with an incomplete chain an unfetched layer may place it.
function inheritedDetailDecision(d, chainComplete) {
  const name = d.schemaName || d.key;
  const over = d.entity ? " (over '" + d.entity + "')" : "";
  let seen = `placed in '${d.parent}', so Classic users saw it on this page`;
  if (!d.parent) seen = chainComplete ? UNPLACED_SEEN.complete : UNPLACED_SEEN.partial;
  return { kind: "detail-inherited", item: name, layer: d.layer, placed: !!d.parent, chainComplete,
    reason: `detail '${name}'${over} comes from the template layer '${d.layer}', not from the page's own schema; ${seen}. Inherited — decide: build it as a related list (name the tab) or Won't do` };
}

// A standard feature the run does not build, kept with everything a later build reads: the Classic tab, title and
// element name, and the `connections` tips. Nothing is registered or carried for it — no page string, no method
// marked carried — so a page that never gets the component owes nothing for it.
export const FEATURE_UNAVAILABLE = "feature-component-unavailable";
// Its decision is recorded once, on either of two ids: its Layout row's `feature:<Feature>` or its confirm item.
// `withheldIds` is THE order both are read in — by the mapper, the Layout row and the confirm row alike.
export const withheldFeatureId = (feature) => `feature:${feature}`;
export const withheldConfirmId = (item) => `confirm:${FEATURE_UNAVAILABLE}:${item}`;
export const withheldIds = (feature, item) => [withheldFeatureId(feature), withheldConfirmId(item)];
function withheldFeature(d, dentity, tab, feat, dinfo, ctx, registrySource) {
  const quiet = { ...ctx, registerText: () => {} };
  const title = (feat.uiShape || "list") !== "list" || feat.titled ? classicDetailTitle(d, dinfo, ctx.pageText) : null;
  const settings = feat.feature === FEATURE_CONNECTIONS ? connectionSettings(d, quiet) : null;
  return { feature: feat.feature, freedom: feat.freedom, componentType: feat.componentType, classicDetail: d.schemaName,
    item: d.schemaName || d.key, entity: dentity, tab, uiShape: feat.uiShape || "list",
    caption: title?.text ?? null, captionKey: title?.key ?? null, captionSource: title?.source ?? null,
    ...(settings ? { element: d.key, connections: settings.connections } : {}),
    withheld: { kind: FEATURE_UNAVAILABLE, registrySource: registrySource || null } };
}

// Classic hands the "Connected to" detail a tip per connection column through the page hook `onGetPageTips`
// (BasePageV2 subscribes it for the detail and the detail merges each tip into that connection's field). The Freedom
// component reads the same setting from its `connections` entry: `{ code, tooltip }`, the tooltip a page string
// `<Element>_<Code>_tooltip`. The method is then carried, not ported. A hook whose body is not one static map is
// left as a method to port, and named in a decision so the tips are not lost silently.
// The component shows the connections its `connections` lists FIRST, in that order, then the rest of the object's —
// so a page that carries tips for some connections shows those first; the decision says so.
const CONNECTION_TIPS_METHOD = "onGetPageTips";
const COLUMN_CODE = /^[A-Za-z_]\w{0,127}$/;
function connectionSettings(d, ctx) {
  const { eff, pageText, registerText } = ctx;
  const out = { connections: [], needsDecision: [], carriedMethods: [] };
  const hook = (eff.methods || []).find((m) => m.name === CONNECTION_TIPS_METHOD);
  if (!hook) return out;
  const tips = hook.facts?.returnsStrings;
  // the detail key and each code become part of a page-string key and a `#ResourceString(...)#` macro, so only a
  // column-name shape passes; one key that does not leaves the whole map a method to port — never carried in part
  const badKeys = tips ? [d.key, ...Object.keys(tips)].filter((k) => !COLUMN_CODE.test(k ?? "")) : [];
  if (!tips || badKeys.length) {
    const quote = (k) => `'${k}'`;
    const quotedKeys = badKeys.map(quote).join(", ");
    const why = tips
      ? `names ${quotedKeys}, which is not a column name, so no tip is carried`
      : "has a body that is not one static `return { Column: text }` map";
    out.needsDecision.push({ kind: "connection-settings", item: CONNECTION_TIPS_METHOD,
      reason: `'${CONNECTION_TIPS_METHOD}' sets the tips of the "Connected to" connections, but ${why} — port each tip by hand to the \`connections\` entry of '${d.key}' (\`{ code, tooltip }\`)` });
    return out;
  }
  for (const [code, value] of Object.entries(tips)) {
    const key = `${d.key}_${code}_tooltip`;
    const hit = value.resource ? pageText(value.resource) : { text: value.literal, cultures: null, source: `${CONNECTION_TIPS_METHOD} literal` };
    if (hit) registerText(key, { ...hit, key });
    else out.needsDecision.push({ kind: "connection-settings", item: key,
      reason: `the tip of connection '${code}' is the page string '${value.resource}', which the manifest does not carry — supply the page resources, or author \`${key}\` by hand` });
    out.connections.push({ code, tooltip: `#ResourceString(${key})#` });
  }
  out.carriedMethods.push(CONNECTION_TIPS_METHOD);
  if (!out.connections.length) return out;
  out.needsDecision.push({ kind: "connection-settings", item: d.key,
    reason: `the tips of ${out.connections.length} connection(s) (${out.connections.map((c) => c.code).join(", ")}) are carried to the \`connections\` property of '${d.key}'; the component shows the listed connections first, then the rest of the object's — reorder the list in the Page designer if the object's order matters` });
  return out;
}

// A standard feature whose component the run's registry does not carry: nothing is built in the detail's place —
// neither the component nor a related list over the storage entity, which shows the object's settings, not the
// record's connections. The decision names which registry answered, so "your stand lacks it" reads apart from
// "nobody asked your stand".
const REGISTRY_ANSWER = {
  "stand-export": "the target stand's component registry does not carry it",
  "vendored-pinned": "the vendored component index does not carry it for the pinned platform version",
  "unreadable-export": "the component registry the manifest named could not be read, so the run fell back to the vendored index and its presence on the target stand is unknown",
};
function unavailableFeatureDecision(d, feat, registrySource, unindexedVersion, decided = null) {
  const item = d.schemaName || d.key;
  if (decided?.status === "build") {
    return { kind: FEATURE_UNAVAILABLE, item, feature: feat.feature, decidedBy: decided.key,
      reason: `classic '${item}' is the ${feat.feature} feature → ${feat.freedom}; no registry of the target stand shows \`${feat.componentType}\`, and the planning decision ${decided.decision || "(no D<N>)"} (\`${decided.key}\`) builds it anyway. Before building, confirm on the stand that \`${feat.componentType}\` resolves (\`get-component-info\`) and that every feature flag it needs is ON; \`--verify\` gates the built component` };
  }
  const answer = REGISTRY_ANSWER[registrySource]
    || (unindexedVersion
      ? `the pinned platform version '${unindexedVersion}' is not in the engine's vendored component index, so its presence on the target stand is unknown — only that stand's component registry export can confirm it`
      : "no registry of the target stand was supplied (`manifest.componentRegistry`), so its presence is unknown");
  return { kind: FEATURE_UNAVAILABLE, item, feature: feat.feature, ...(decided ? { decidedBy: decided.key } : {}),
    reason: `classic '${d.schemaName || d.key}' is the ${feat.feature} feature → ${feat.freedom}, and ${answer}. Nothing is built in its place: keep the page without it, or — on a stand that carries \`${feat.componentType}\` — re-run the plan with that stand's component registry export in \`manifest.componentRegistry\` (the export inline, \`{ resolvedTargetVersion, components: [{ componentType, inputs, outputs }] }\`, or \`{ "file": "<path>" }\`)` };
}

// A related list's title in Classic's order (`BaseEntityPage.getDetailInfo`, then `BaseDetailV2.initDefaultCaption`):
// the page string named by `details.<X>.captionName`, the page string `<X>DetailCaptionOnPage`, the detail's own
// `Caption` string. The detail schema's caption (`title`) is never a title. Null when none of the three is readable.
function classicDetailTitle(d, dinfo, pageText) {
  const onPage = pageText(d.captionName) ?? pageText(d.key ? d.key + "DetailCaptionOnPage" : null);
  if (onPage) return onPage;
  const own = dinfo?.strings?.Caption;
  if (!own) return null;
  return { text: defaultCultureText(own), cultures: own, source: `${d.schemaName} · Caption`, key: detailTextKey(d, "Caption") };
}
// The texts a detail's body shows (`Resources.Strings.<Key>`), each read from the detail's own strings: text and
// cultures, or `text: null` when the manifest does not carry that string.
function classicDetailTexts(d, dinfo) {
  return (dinfo?.textKeys || []).map((k) => {
    const cultures = dinfo.strings?.[k] ?? null;
    return { key: detailTextKey(d, k), classicKey: k, text: cultures ? defaultCultureText(cultures) : null, cultures,
      source: `${d.schemaName} · ${k}` };
  });
}
// A detail string's page key, namespaced by the detail's placement so two details' `Caption` never share a key.
const detailTextKey = (d, k) => `${d.key || d.schemaName}_${k}`;
function detailCaptionDecision(d) {
  const named = d.captionName ? `the page string '${d.captionName}' (captionName), ` : "";
  return { kind: "detail-caption", item: d.schemaName || d.key,
    reason: `related list '${d.key}' has no Classic title — none of ${named}the page string '${d.key}DetailCaptionOnPage' or the '${d.schemaName}' detail's own Caption string could be read. Confirm the title; do NOT invent one, and do NOT use the detail schema's caption` };
}
function detailTextDecision(d, t) {
  return { kind: "detail-text", item: t.source,
    reason: `the '${d.schemaName}' detail shows the string '${t.classicKey}', and its Classic text could not be read — confirm the text; do NOT invent one or reuse a nearby caption` };
}

// The en-US text of a `{ culture: text }` map, else its first culture's.
export function defaultCultureText(cultures) {
  if (!cultures || typeof cultures !== "object") return null;
  return typeof cultures["en-US"] === "string" ? cultures["en-US"] : (Object.values(cultures).find((v) => typeof v === "string") ?? null);
}

// Moment 5: card actions / ACTIONS menu → Freedom card actions (B7). Returns needsDecision[] / accountedFor[].
function mapCardActions(eff) {
  const needsDecision = [], accountedFor = [];
  // static toolbar buttons + custom actions surfaced from getActions bodies (navigate*/goTo*), so a real
  // action like navigateToTaxesByCountriesLookup isn't silently lost (its body is imperative → review).
  const cardActions = [...(eff.items || []).filter(i => KNOWN_ACTION_ITEMS.has(i.name)).map(i => i.name), ...(eff.cardActionHints || [])];
  for (const i of (eff.items || [])) if (KNOWN_ACTION_ITEMS.has(i.name)) accountedFor.push(i.name);
  // #8c — the page launches a business process imperatively (a "Run process" action). Surface it as a
  // Freedom "Run process" card action + a decision naming the process(es) so it isn't lost.
  if (eff.processLaunch) {
    if (!cardActions.includes("RunProcess")) cardActions.push("RunProcess");
    const processNote = eff.processNames?.length ? ` (${eff.processNames.join(", ")})` : "";
    // A process the code names is started by the button itself: the drop rule does not apply to it, and with no
    // ProcessInModules binding its surface is the one the Classic button is on.
    const namedProcessNote = eff.processNames?.length ? `. The drop rule does NOT apply to a process the code names (${eff.processNames.join(", ")}): the Classic button starts it directly, so when ProcessInModules binds it nowhere, place it as a MENU ITEM in the Actions button of the surface the Classic button is on — FORM for a record-page button, LIST for a section button — by the same placement rules. Its user-task pages are listed under **Processes this page starts**` : "";
    needsDecision.push({ kind: "process-launch", item: eff.processNames?.length ? eff.processNames.join(", ") : "RunProcess",
      reason: `the classic page launches a business process imperatively${processNote} — READ ITS BINDING first: ProcessInModules by the section's SysModule/Id tells which module(s) it is bound to — the LIST/registry module, the record CARD/form module, or BOTH. Place it as a MENU ITEM in the template's existing Actions button on EACH surface it is bound to (do NOT assume list-only or form-only; never a standalone button): LIST → the list Actions button (ActionButton in ListPageV3), processRunType ForTheSelectedRecords + dataSourceName PDS; FORM → the form page's OWN Actions button in the header action area (the template's ActionButtonsContainer), placed at the END of that container next to the CloseButton (last position), run for the CURRENT record ($Id). Label the item with the process DISPLAY Caption (VwSysProcess), never its technical code. Launch via crt.RunBusinessProcessRequest, passing the record Id into the record param from the process signature. None connected on a surface ⇒ nothing there; none anywhere ⇒ drop the button${namedProcessNote}` });
  }
  const hasGetActions = (eff.methods || []).some(m => m.name === "getActions" && !m.fromTemplate);
  if (cardActions.length || hasGetActions) needsDecision.push({ kind: "card-action", item: "ACTIONS",
    reason: `card actions / ACTIONS-menu → Freedom card actions (B7): ${cardActions.join(", ") || "getActions"}. ` +
      `Custom getActions items${(eff.cardActionHints || []).length ? " incl. " + eff.cardActionHints.join(", ") : ""} are built imperatively — review the getActions body to wire them.` });
  return { cardActions, needsDecision, accountedFor };
}

// ---- Imperative MEMBERS: attributes / messages / mixins / module deps -----------------------------------
// These blocks reach the effective page now (see engine.mjs `mergeNamedFacts`). Each carries behaviour with a
// documented Freedom target, and each would otherwise produce NOTHING — no ChangeSet entry, no decision, no count.
// A `lookupListConfig.filters` filter and a declarative FILTRATION rule are the same user-visible behaviour
// ("this lookup is filtered") reached two ways; only the declarative one was ever mapped, so the imperative one
// could not even be compared against it.
//
// Only CLIENT-authored members produce decisions (`fromTemplate` = inherited base-template context). The full
// set — context included — still reaches the member ledger, so nothing is dropped for being inherited.

// Modules that carry no page behaviour of their own: the framework root and pure styling. Everything else is a
// real dependency (constants modules hold the lookup GUIDs a rule compares against, utility modules hold logic)
// and is surfaced. Kept deliberately SHORT — a module wrongly called inert is a silently dropped member.
const INERT_MODULE_RX = /^(?:terrasoft|ext-base|Ext|sandbox|css!)/;
// A module's bare name. The `mixins` map holds the NAMESPACED id (`Terrasoft.X`, `Usr.X`) while `define()` lists the
// bare one, so the two must be compared on the last segment — matching a fixed `Terrasoft.` prefix would miss every
// mixin from a custom package.
const bareModule = (n) => String(n ?? "").split(".").pop();

// Classic binds a field explicitly (`bindTo`) OR by NAME — an insert named for an entity column IS a field on it.
// Both forms must be promoted: a name-bound insert left alone is neither field nor structure, so it falls out as an
// `unmapped-component` "port manually or confirm drop" and its column never reaches the Layout table at all.
// GUARDS — a matching name alone is not enough: an item named for a column can still be a container carrying its
// own sub-items, and promoting it would drop those children. Skip structure, captioned/generator items, and
// anything that PARENTS another item. Stamp `bindTo` on the ITEM too, else `mapUnmappedDrop` still reports it and the
// container holding these fields still reads as an unmapped block. Client-authored only — template-owned base
// fields are context (F9).
function promoteNameBoundFields(eff, cols) {
  const items = eff.items || [];
  if (!items.length || !cols || !Object.keys(cols).length) return eff;
  const parents = new Set(items.map((i) => i.parent).filter(Boolean));
  const STRUCTURAL = new Set([VIEW_ITEM_TYPE.CONTROL_GROUP, VIEW_ITEM_TYPE.DETAIL, VIEW_ITEM_TYPE.GRID_LAYOUT]);
  const promoted = items.filter((i) =>
    !i.templateOwned && !i.bindTo && Object.hasOwn(cols, i.name)
    && !isImageItem(i)
    && !i.isTab && !i.caption && !i.generator
    && !STRUCTURAL.has(i.itemType) && !parents.has(i.name));
  if (!promoted.length) return eff;
  const names = new Set(promoted.map((i) => i.name));
  return { ...eff,
    items: items.map((i) => (names.has(i.name) ? { ...i, bindTo: i.name } : i)),
    // Keep this projection aligned with engine.mjs effective field rows; promoted fields are synthetic entries for
    // name-bound diff items that did not pass through that engine projection.
    fields: [...eff.fields, ...promoted.map((i) => ({ name: i.name, bindTo: i.name, parent: i.parent,
      contentType: i.contentType, order: i.order ?? null, layout: i.layout || null, tip: i.tip || null,
      hint: i.hint || null, visible: i.visible ?? null, provenance: i.provenance,
      templateOwned: !!i.templateOwned, schemaTouched: !!i.schemaTouched }))] };
}

// (a) an imperatively filtered lookup — the imperative twin of a FILTRATION business rule
function lookupFilterDecision(a) {
  const keys = a.lookupFilterKeys.length ? ", keys: " + a.lookupFilterKeys.join(", ") : "";
  const on = a.referenceSchema ? " on " + a.referenceSchema : "";
  return { kind: "attribute-lookup-filter", item: a.name,
    detail: `${a.lookupFilters} filter(s)${keys}${on}`,
    reason: `attribute '${a.name}' filters its lookup IMPERATIVELY via lookupListConfig.filters (${a.lookupFilters} filter(s)${keys})${on} — this is NOT a declarative businessRules FILTRATION and does NOT come across as one. Rebuild it as a Freedom lookup filter handler (or an entity business rule when the filter is static); resolve any lookup-record GUID in the filter to its display name on-stand first` };
}

// (b) `dependencies` — the classic "these columns changed → call this method" wiring. This IS the trigger.
function dependencyDecision(a, d) {
  const cols = d.columns.join(", ");
  const handled = d.methodName ? ` handled by '${d.methodName}'` : "";
  return { kind: "attribute-dependency", item: `${a.name} ← ${cols || "?"}`,
    reason: `attribute '${a.name}' declares a dependency on column(s) ${cols || "(unnamed)"}${handled} — in Freedom this is an on-change request handler (or a converter when the value is purely derived). The TRIGGER is this dependency, not the method's name` };
}

// (d) a VIRTUAL attribute — on the view model with NO entity column behind it and none of the imperative shapes
// above. It is the page's own UI STATE (an editability/mode flag, a collection backing a menu), read by bindings
// and rule conditions. The field pipeline never emits it because there is no column to bind, so without this it
// was the single largest silent drop after the methods themselves.
function virtualAttributeDecision(a) {
  const dvt = a.dataValueType == null ? "" : ` (dataValueType ${a.dataValueType})`;
  const def = a.value == null ? "" : `, default ${JSON.stringify(a.value)}`;
  const coll = a.isCollection ? ", a COLLECTION" : "";
  return { kind: "attribute-virtual", item: a.name,
    // `detail` = what differs BETWEEN rows of this kind. The ⚠ Imperative members table prints it per row and states
    // the shared explanation once, so the same paragraph is not repeated on every row of the kind.
    detail: [dvt.trim(), def.replace(/^, /, ""), coll.replace(/^, /, "")].filter(Boolean).join(" · ") || null,
    reason: `virtual view-model attribute '${a.name}'${dvt}${def}${coll} — declared on the classic view model with NO entity column behind it, so no field insert carries it. It is page UI state (an editability/mode flag, a collection backing a menu or list): create it as a Freedom view-model attribute (with its default) and re-wire whatever read it — a binding, a business rule condition, or a handler. Confirm what reads it before deciding it is unused` };
}

function messageDecision(m) {
  const dir = m.direction == null ? "direction unresolved" : String(m.direction);
  const mode = m.mode == null ? "" : ", " + m.mode;
  return { kind: "message", item: m.name, detail: `${dir}${mode}`,
    reason: `sandbox message '${m.name}' (${dir}${mode}) — cross-surface wiring whose counterpart lives in ANOTHER schema (a detail, a module, a section), OUTSIDE this page's migration unit. Find the counterpart before building: in Freedom this becomes a handler-mediated request, a shared service, or an explicit event replacement — never a silent drop. A subscribe with no publisher found is an unresolved thread, not "no behaviour"` };
}

// every decision one attribute contributes — each shape is independent, so an attribute can raise several
function attributeDecisions(a, hasColumn) {
  const out = [];
  if (a.lookupFilters > 0) out.push(lookupFilterDecision(a));
  for (const d of a.dependencies) out.push(dependencyDecision(a, d));
  // (c) a function-valued sub-key (a computed default, a dynamic caption) is imperative logic on the attribute
  if (a.fnKeys.length) out.push({ kind: "attribute-imperative", item: a.name,
    detail: `function key(s): ${a.fnKeys.join(", ")}`,
    reason: `attribute '${a.name}' defines ${a.fnKeys.join(", ")} as a FUNCTION — a computed value/state the engine reads as present but cannot evaluate; implement it as a Freedom converter, virtual attribute or handler and confirm the computed result` });
  if (!a.lookupFilters && !a.dependencies.length && !a.fnKeys.length && !hasColumn(a.name))
    out.push(virtualAttributeDecision(a));
  return out;
}

// ---- the per-method decision text, assembled from the body evidence ----
// A trivial passthrough and an externally-assigned method each get a decision that SAYS SO, rather than asking
// for a port that has nothing to port here. Suppressing either would re-create the silent drop this removes.
const triggerPhrase = (t) =>
  t.kind === "attribute-dependency" ? `${t.attribute} changes (${t.columns.join(", ")})` : `${t.element}.${t.property}`;

// the evidence clauses appended to a real method's reason: what it does, what it reads/writes, what it publishes
function evidenceClauses(ev) {
  if (!ev) return "";
  const parts = [];
  if (ev.kinds.length) parts.push(`; body does: ${ev.kinds.join(", ")}`);
  if (ev.readsAttrs.length || ev.writesAttrs.length)
    parts.push(`; reads ${ev.readsAttrs.join(", ") || "—"} → writes ${ev.writesAttrs.join(", ") || "—"}`);
  if (ev.publishes.length || ev.subscribes.length) {
    const traffic = [...ev.publishes.map((p) => "publish " + p), ...ev.subscribes.map((s) => "subscribe " + s)];
    parts.push(`; messages: ${traffic.join(", ")}`);
  }
  return parts.join("");
}

function methodReason(stub) {
  const where = stub.lines ? ` (L${stub.lines.start}-${stub.lines.end})` : "";
  const trig = stub.triggers.length ? stub.triggers.map(triggerPhrase).join(" / ") : null;
  if (stub.externalRef) {
    const alsoTrig = trig ? `; triggered by ${trig}` : "";
    return `method '${stub.sourceMethod}' is ASSIGNED FROM '${stub.externalRef}' — its body is not in this schema, so the behaviour to port lives in that module (a define() dependency). Read it there${alsoTrig}, then implement the Freedom equivalent. Do NOT report it as "no logic" just because this body has none`;
  }
  if (stub.trivial)
    return `method '${stub.sourceMethod}'${where} is a passthrough override (calls the base implementation only) — no behaviour of its own to port; confirm the Freedom template provides the base behaviour, then mark it accounted-for`;
  const trigClause = trig
    ? `, triggered by ${trig}`
    : ", trigger unresolved — trace the control/hook/message that calls it, do not infer it from the name";
  return `imperative logic${where}${trigClause}${evidenceClauses(stub.evidence)} — implement as a Freedom handler, converter or virtual attribute (a declarative business rule only when it is genuinely declarative)`;
}

// `pageAttributes`: attributes the ChangeSet already creates as view-model attributes (a radio group's page
// attribute) — not virtual attributes left for someone to create, so no `attribute-virtual` decision asks for them.
function mapImperativeMembers(eff, cols, pageAttributes = new Set()) {
  const needsDecision = [];
  const client = (xs) => (xs || []).filter((x) => !x.fromTemplate);
  const hasColumn = (n) => !!(cols && Object.hasOwn(cols, n)) || pageAttributes.has(n);
  const moduleDeps = client(eff.moduleDeps).map((d) => d.name);
  const mixinCovers = (m) => {
    const module = m.module || m.name;
    const exact = moduleDeps.filter((d) => d === module);
    if (exact.length) return exact;
    const sameBare = moduleDeps.filter((d) => bareModule(d) === bareModule(module));
    return sameBare.length === 1 ? sameBare : [];
  };

  for (const a of client(eff.attributes)) needsDecision.push(...attributeDecisions(a, hasColumn));
  for (const m of client(eff.messages)) needsDecision.push(messageDecision(m));
  // `covers` — the other member ids this one decision accounts for. A mixin is declared twice (in `mixins` and as a
  // `define()` dependency) and the ledger tracks both; the aggregate below does not list mixin modules, so without
  // this the dep member has no route to `decision` and the coverage gate blocks. Bare-name fallback is allowed only
  // when it resolves to a single actual define() dep; otherwise two modules with the same last segment must stay loud.
  for (const m of client(eff.mixins)) needsDecision.push({ kind: "mixin", item: m.name, detail: m.module || null,
    covers: mixinCovers(m),
    reason: `the page mixes in '${m.module || m.name}' — its members are defined in ANOTHER schema, so none of its behaviour appears in this page body. Read the mixin and port what it contributes to THIS page (an entity-parameterized mixin can also carry actions and messages); confirm whether the Freedom template already provides an equivalent` });

  // module deps: ONE aggregated decision (the per-module rows live in the member ledger, which is where
  // completeness is proven) — a decision per dep would bury the worklist in framework noise.
  // A module that already has a row of its own (a mixin, a referenced UI module) is excluded: the aggregate carries
  // what nothing else does, and listing it here as well states the same member twice.
  const ownRow = new Set([...client(eff.mixins).flatMap(mixinCovers), ...(eff.referencedModules || [])]);
  const deps = moduleDeps.filter((n) => !INERT_MODULE_RX.test(n) && !ownRow.has(n));
  if (deps.length) needsDecision.push({ kind: "module-dep", item: deps.join(", "), modules: deps,
    reason: `the page declares ${deps.length} further define() dependenc(ies) with no row of their own — constants/enum modules hold the lookup GUIDs its rules compare against, and utility modules hold logic it calls. Confirm what each contributes to the page and where it goes in Freedom; a dependency whose contribution you cannot name is an unresolved thread` });

  return { needsDecision };
}

// feature toggles, catalog-miss charts, methods → handler stubs, client removals, referenced UI modules.
// STANDARD Creatio-classic page methods — framework lifecycle / validation-scaffolding / dialog callbacks that
// carry no business logic to port. They are NOT surfaced in the Logic table nor as `method` decisions (they were
// pure noise: every migration listed init/onSaved/setValidationConfig… as "imperative → review"). Only CUSTOM
// business methods (validators, on<Field>Changed, get<X>Filter, domain helpers) remain. Applies uniformly to the
// form, mini, typed and detail/child pages (they all fold through mapRemainingLogic). Extend ONLY with GENERIC
// framework/scaffolding names — NEVER a domain/data method (e.g. a get<Entity>Collection): a domain name carries
// portable logic, so suppressing it silently drops a real client override. (The broader question — how to treat a
// client override of ANY boxed base method faithfully — is out of this tool's scope and tracked as its own task.)
// Framework/scaffolding method names that carry no page-specific business behaviour. Excluded from the Logic table,
// the ⚠ Imperative logic worklist and the `method` decisions — and EXPORTED because the member ledger must still
// count them: it resolves a name in this set to `context` (excluded by design, counted), never `unaccounted`.
// A STANDARD NAME IS NOT A STANDARD METHOD. `init`, `onSaved`, `onEntityInitialized`, `onSaveButtonClick` and the
// rest are scaffolding when a schema merely re-declares them — and are DOMAIN LOGIC when a customer overrode one
// and put save/load behaviour inside it. Filtering on the name alone dropped that second case from the imperative
// worklist AND classified it as `context` in the coverage ledger, so a plan could pass coverage with a customer's
// inline save behaviour silently absent: the exact failure the ledger exists to make impossible.
//
// The BODY decides, from facts the parse already produced — a pure `callParent(arguments)` passthrough or an empty
// body declares no behaviour of its own. NO FACTS ⇒ NOT scaffolding: a method whose body could not be parsed has
// not been shown to be trivial, and a visible row someone must look at is the recoverable error. These are PAYLOAD
// methods (a schema layer authored them), so this is not the base chain's hundreds of framework methods —
// `fromTemplate` still keeps those out.
export const isScaffoldingMethod = (m) => {
  if (!m || !STANDARD_CLASSIC_METHODS.has(m.name)) return false;
  const f = m.facts;
  return !!f && !!(f.callParentOnly || f.isEmpty);
};
export const STANDARD_CLASSIC_METHODS = new Set([
  "init", "onSaved", "onEntityInitialized", "setValidationConfig", "createValidator", "asyncValidate",
  "getDefaultValues", "onGetSelectResult", "getSelectedButton", "onAnswerYes", "onAnswerNo",
  "subscribeSandboxEvents", "initializeReferenceParametersValues", "getServiceRequest", "onSaveButtonClick",
]);

// ---------------------------------------------------------------------------
// The INVERSE call graph. `triggers[]` is read off DECLARATIONS — an attribute
// dependency, a bound control property — so a method invoked from another
// method's BODY had no trigger at all and its row printed `⚠ unresolved`. That
// reads as "nobody knows what runs this" when the answer is one hop away and the
// parser already recorded it: `facts.calls` holds every callee path the body
// calls. Inverting that map costs one pass and turns an orphan row into a child
// of the row that calls it — which is also how it should be PORTED (a helper
// moves with its caller, not as a handler of its own).
// ---------------------------------------------------------------------------

// What a port of a method must be checked against on the built page, read off the Classic source: the columns an
// `addColumnValidator` call guards with it (`validates`) and the entities its own queries read (`queries`). Keys
// only when there is something to carry.
function validatedColumns(methods) {
  const out = new Map();
  for (const m of methods) {
    for (const { column, method } of m.facts?.columnValidators || []) {
      if (!method) continue;
      if (!out.has(method)) out.set(method, new Set());
      out.get(method).add(column);
    }
  }
  return out;
}
function portTargetsOf(name, facts, guarded) {
  const validates = [...(guarded.get(name) || [])].sort((a, b) => a.localeCompare(b));
  // A method that registers validators guards the columns it registers them on.
  for (const { column } of facts?.columnValidators || []) if (!validates.includes(column)) validates.push(column);
  return { ...(validates.length ? { validates } : {}), ...(facts?.queries?.length ? { queries: facts.queries } : {}) };
}

// `this.foo` / `this.foo.bind` / `this.foo.call` → "foo". Only `this.`-rooted
// paths: `esq.addColumn` or `Terrasoft.each` are framework calls, not siblings.
function internalCallTarget(path) {
  const m = /^this\.([A-Za-z_$][A-Za-z0-9_$]*)/.exec(path);
  return m ? m[1] : null;
}

// callee name → the methods whose bodies call it. Built from ALL payload methods,
// STANDARD ones included: a helper is very often invoked from `init` /
// `onEntityInitialized`, and those are filtered out of the worklist — indexing
// only custom methods would leave such a row `⚠ unresolved` while its caller sat
// one hop away, which is the exact failure this inversion exists to fix.
function buildCallerIndex(methods) {
  const idx = new Map();
  for (const m of methods) {
    for (const c of m.facts?.calls || []) {
      const target = internalCallTarget(c);
      if (!target || target === m.name) continue; // self-recursion says nothing about what starts it
      if (!idx.has(target)) idx.set(target, new Set());
      idx.get(target).add(m.name);
    }
  }
  return idx;
}

// ---------------------------------------------------------------------------
// PAGES THAT WRITE DATA WHEN THEY OPEN. A Classic page whose open
// hook reaches a data-writing call — the counter idiom `postSysSettingsValue
// ("XLastNumber", next)` that assigns the next number, an insert / update
// query, the number generator, a save — changes the stand every time anything
// opens it. A browser check opens pages, so it would use up such numbers
// without anyone noticing.
// The walk starts at the hooks the platform runs while the page opens and
// follows `this.<method>` calls through the page's own methods, so a helper one
// hop away (`onEntityInitialized → mbAssignNumber`) is found where it writes.
// A body that calls `this.callParent` runs the client layer below it too, so the
// walk reads that layer's body as well: a top layer whose `onEntityInitialized`
// only subscribes to a message and calls `callParent` would otherwise hide the
// counter its base layer writes.
// ---------------------------------------------------------------------------
const OPEN_HOOKS = ["init", "onEntityInitialized", "onRender"];

// One entry per method that writes and is reached from an open hook: `{ hook, path, method, writes, addModeOnly }`,
// `path` the call chain from the hook to the method. A write is add-mode only when the code proves it: the write, or a
// call on its path, sits inside an add-mode branch (`addModeOnlyCalls` / `addModeOnly` of the facts). A method is
// listed once, and a path that reaches it OUTSIDE add mode wins over one inside it: "every open" is the label that
// keeps a check from opening the page, so it is never lost to the path the walk happened to take first.
export function writesOnOpen(methods) {
  const byName = new Map((methods || []).filter((m) => m?.facts).map((m) => [m.name, m]));
  const found = new Map();
  const visited = new Set();
  for (const hook of OPEN_HOOKS) if (byName.has(hook)) walkFromHook(hook, byName, found, visited);
  return [...found.values()];
}
// Breadth-first from one hook, each method once per mode (`visited` is shared across hooks): a method already reached
// outside add mode has nothing left to tell. The array iterator sees the entries pushed while it runs.
function walkFromHook(hook, byName, found, visited) {
  const queue = [{ pathTo: [hook], addMode: false }];
  for (const { pathTo, addMode } of queue) {
    const name = pathTo.at(-1);
    if (visited.has(`${name}|false`) || visited.has(`${name}|${addMode}`)) continue;
    visited.add(`${name}|${addMode}`);
    // The add-mode branch of an upper body holds its `callParent` too: the layer below then runs for a new card only.
    let layerMode = addMode;
    for (const [i, layer] of bodiesRun(byName.get(name)).entries()) {
      layerMode = walkBody({ hook, name, pathTo, layer: i === 0 ? null : layer.pkg, facts: layer.facts, addMode: layerMode },
        byName, found, queue);
    }
  }
}
// One body of the method: keep its writes, queue the page methods it calls, and return the mode the layer below runs in.
function walkBody({ hook, name, pathTo, layer, facts: f, addMode }, byName, found, queue) {
  const path = layer ? [...pathTo, `callParent (${layer})`] : pathTo;
  keepWrites(found, { hook, path, method: name, layer, addMode, writes: f.dataWrites || [] });
  const guarded = new Set(f.addModeOnlyCalls || []);
  for (const c of f.calls) {
    const next = internalCallTarget(c);
    if (next && byName.has(next)) queue.push({ pathTo: [...path, next], addMode: addMode || guarded.has(c) });
  }
  return addMode || f.calls.some((c) => CALL_PARENT_RX.test(c) && guarded.has(c));
}
// The bodies one call of a method runs, top layer first: the effective body and, while a body calls `this.callParent`,
// the client layer below it. A base-template layer ends the chain: its bodies are layout context, not this page's code.
// A method built without its stack (`layers`) is its one effective body.
const CALL_PARENT_RX = /(?:^|\.)callParent$/;
function bodiesRun(m) {
  const out = [];
  for (const l of m.layers || [{ pkg: null, seed: false, facts: m.facts }]) {
    if (l.seed || !l.facts) break;
    out.push(l);
    if (!l.facts.calls.some((c) => CALL_PARENT_RX.test(c))) break;
  }
  return out;
}
// THE OPEN WRITES THE ANALYSIS DECLARED (`manifest.openWrites`): a write the page runs while it opens from code the
// bundle does not carry — a mixin body, a module the page calls — which the walk above cannot read. Each entry is
// `{ via, hook?, writes?: [{ call, target? }], addModeOnly?, evidence? }`; `via` names the code that writes. A write is
// add-mode only when the entry says so, and an entry that names no write still marks the page, through `via`: a
// declared write the engine cannot type is a page that writes, the safe reading.
function declaredOpenWrites(entries) {
  if (!Array.isArray(entries)) return [];
  return entries.filter((e) => e && typeof e === "object" && typeof e.via === "string" && e.via.trim()).map((e) => {
    const hook = typeof e.hook === "string" && e.hook.trim() ? e.hook.trim() : "onEntityInitialized";
    const addModeOnly = e.addModeOnly === true;
    const listed = (Array.isArray(e.writes) ? e.writes : []).filter((w) => w && typeof w.call === "string" && w.call.trim());
    const writes = (listed.length ? listed : [{ call: e.via.trim() }])
      .map((w) => ({ call: w.call.trim(), target: typeof w.target === "string" && w.target.trim() ? w.target.trim() : null, addModeOnly }));
    return { hook, path: [hook, `${e.via.trim()} (declared)`], method: e.via.trim(), declared: true, writes, addModeOnly };
  });
}
// Keep one entry per method body: the first one found, replaced only by a path that makes it write on every open.
function keepWrites(found, { hook, path, method, layer, addMode, writes }) {
  if (!writes.length) return;
  const ws = writes.map((w) => ({ call: w.call, target: w.target, addModeOnly: addMode || w.addModeOnly === true }));
  const entry = { hook, path, method, ...(layer ? { layer } : {}), writes: ws, addModeOnly: ws.every((w) => w.addModeOnly) };
  const key = layer ? `${method}|${layer}` : method;
  const prev = found.get(key);
  if (!prev || (prev.addModeOnly && !entry.addModeOnly)) found.set(key, entry);
}

// Walk callers upward until something ANSWERS what starts the chain: a caller
// with a declared trigger (then the row's real trigger is that declaration,
// reached `via` the chain) or a standard lifecycle method (then the platform
// calls it, which is itself the answer). Neither found → the honest partial
// answer, "called from X", which still beats `⚠ unresolved`.
//
// `seen` breaks cycles (mutual recursion is common in classic helpers) and the
// caller sets are sorted so the result never depends on iteration order.
const byCodeUnit = (a, b) => {
  if (a === b) return 0;
  return a < b ? -1 : 1;
};

function resolveInternalTrigger(name, callerIdx, byName, seen = new Set()) {
  if (seen.has(name)) return null;
  seen.add(name);
  // Explicit comparator (Sonar S2871). It reproduces the default sort's code-unit order EXACTLY — the plan
  // rows are emitted in this order and the goldens pin it, so `localeCompare` (which orders `a` before `Z`)
  // would silently rewrite every mixed-case row list.
  const callers = [...(callerIdx.get(name) || [])].sort(byCodeUnit);
  // EVERY caller travels with the answer, not just the one that resolved. A helper called from two places is ported
  // differently from one called from a single site, and dropping the rest would hide that from the reader.
  const all = callers.length > 1 ? { callers } : {};
  let partial = null;
  for (const caller of callers) {
    const m = byName.get(caller);
    const declared = m?.triggers || [];
    if (declared.length) return { kind: "internal", from: caller, root: caller, rootTrigger: declared[0], ...all };
    if (STANDARD_CLASSIC_METHODS.has(caller)) return { kind: "internal", from: caller, lifecycle: caller, ...all };
    partial ||= { kind: "internal", from: caller, ...all };
    const up = resolveInternalTrigger(caller, callerIdx, byName, seen);
    if (up) {
      // `from` is the IMMEDIATE caller and `via` the hops between it and the root — so `via` must never repeat
      // `from` (it rendered as "from onContractInserted via onContractInserted") nor end on the root, which the
      // trigger already names. Build the chain from this caller upward, drop duplicates, then peel off the head.
      const chain = [caller, ...(up.from && up.from !== caller ? [up.from] : []), ...(up.via || [])]
        .filter((v, i, a) => v && a.indexOf(v) === i && v !== up.root);
      return { ...up, from: caller, via: chain.slice(1), ...all };
    }
  }
  return partial;
}

// A DORMANT method: nothing in Classic starts it. No declared trigger, no caller the call index found, and its name
// occurs nowhere in the Classic sources beyond its own definition — so no `callback: this.onX`, no
// `Ext.bind(this.onX)`, no `sandbox.subscribe(…, this.onX)`, no string naming it either; the call index alone sees
// only `this.onX(…)` calls. Any doubt keeps a normal row: a body that could not be read, a method assigned from
// another module, an override of a lower layer's method (the base may call it), a source the count could not see —
// and a page whose base chain is absent or may be partial (an override would look like a page's own method) or that
// mixes in another schema (the mixin may call it).
function isDormant(stub, m, eff) {
  const q = eff.seedQuality || {};
  if (!q.seeded || q.looksSkeletal || q.possiblyPartial || (eff.mixins || []).length) return false;
  return !!m && m.referenced === false && (m.stack || []).length === 1 && !!m.facts && !stub.externalRef;
}

// Returns handlerStubs[] + its own needsDecision[].
function mapRemainingLogic(eff, payloadMethods, payloadComponents) {
  const needsDecision = [];
  // feature toggles gate WHICH elements render — the ChangeSet is the full static UNION of blocks/fields;
  // the rendered page shows one feature-state (e.g. old ProductCategoryBlock vs new one). Flag for review;
  // which feature gates which element lives in method bodies (imperative → judgment).
  if ((eff.features || []).length) needsDecision.push({ kind: "feature-toggle", item: eff.features.join(", "),
    reason: `page uses feature toggles (${eff.features.join(", ")}) that gate element visibility — mapping is the full union of blocks/fields; the live page renders one feature-state. Review which feature-gated blocks/fields to migrate (gating is in method bodies).` });

  // charts/widgets not in the catalog -> B9/B10 (generic). An embedded PROFILE CARD is excluded: mapProfileCards
  // already mapped it to a concrete component, so repeating it here as "propose the closest component" would both
  // duplicate the worklist and read as if the target were still unknown. A CARD WIDGET is likewise
  // excluded: mapWidgets emitted a concrete card-widget decision for it, so a generic component entry here would
  // duplicate the worklist and re-vague a target that is now actionable.
  for (const c of payloadComponents)
    if (!(WIDGET_BY_MODULE[c.key] || WIDGET_BY_MODULE[c.moduleName]) && !isProfileCardModule(c) && !isCardWidgetModule(c)) needsDecision.push({ kind: "component", item: c.key,
      // name the embedded schema when the config carries one (`config.schemaName`) — a real classic body rarely
      // sets `moduleName`, so the old text degraded to a useless "module '?'".
      reason: `module '${c.moduleName || c.schemaName || "?"}' (chart/widget) — propose closest standard Freedom component, confirm with user` });

  // methods -> handler stubs. Each stub carries the BODY EVIDENCE the engine read (which framework calls it makes,
  // which attributes it reads/writes, which messages it moves, its line span) and its RESOLVED trigger, so the plan
  // states what a method does instead of labelling every one of them "review". `category` is derived from that same
  // evidence and never from the method's name.
  // STANDARD framework/scaffolding methods are excluded first: only CUSTOM business methods reach
  // the ⚠ Imperative logic worklist and the `method` decisions, so the plan stops listing init/onSaved/validator
  // config as "imperative → review" on every page. They remain MEMBERS — the coverage ledger counts them as
  // `context` via `STANDARD_CLASSIC_METHODS` (same treatment as an inert module dep), never as a silent drop.
  const customMethods = payloadMethods.filter(m => !isScaffoldingMethod(m));
  // The NAMES this filter removed, published rather than only counted. A behaviour-analysis run (SKILL.md step
  // 5.1) enumerates every member of the surface, so its method count is legitimately HIGHER than the stub count;
  // without the excluded names the difference reads as a contradiction and gets reconciled by hand. It is a
  // deterministic filter — publishing the names makes the reconciliation a set difference instead of a diff.
  const standardMethodsFiltered = payloadMethods.filter(m => isScaffoldingMethod(m)).map(m => m.name);
  const guarded = validatedColumns(payloadMethods);
  const handlerStubs = customMethods.map(m => {
    const f = m.facts || null;
    return {
      sourceMethod: m.name,
      category: categorize(f),
      // a pure `callParent(arguments)` passthrough / an empty body declares no behaviour of its own: it is a
      // member (it stays in the ledger) but it is NOT work to port, and listing it as such buries the real logic.
      trivial: !!(f && (f.callParentOnly || f.isEmpty)),
      lines: f?.lines || null,
      // the method is assigned from another module (`x: VisaHelper.Method`) — its behaviour is defined outside
      // this page body, so the port target is that module, not a body the reader can look up in this schema
      externalRef: f?.externalRef || null,
      // the define() dependency that body is read from, or null when the reference names none (`this.x`, a platform
      // member, a local): only a reference with a module can be asked for that body's card
      externalModule: f?.externalModule || null,
      // `calls` is capped for payload size; `callsTotal` is what the body actually made, so a renderer can say how
      // much the cap hid instead of presenting the retained slice as the whole list.
      evidence: f ? { kinds: f.kinds, calls: f.calls.slice(0, 12), callsTotal: f.calls.length, readsAttrs: f.readsAttrs, writesAttrs: f.writesAttrs,
        publishes: f.publishes, subscribes: f.subscribes, readsResources: f.readsResources, truncated: f.truncated } : null,
      triggers: m.triggers || [],
      draft: true,
      ...portTargetsOf(m.name, f, guarded),
    };
  });
  // Fill the trigger of every row the DECLARATION pass left empty, from the inverse call graph. Declared triggers
  // are untouched: a declaration is what the platform actually binds, an internal call is one step below it.
  const callerIdx = buildCallerIndex(payloadMethods);
  const byName = new Map(payloadMethods.map((m) => [m.name, m]));
  for (const stub of handlerStubs) {
    if (stub.triggers.length) continue;
    const t = resolveInternalTrigger(stub.sourceMethod, callerIdx, byName);
    if (t) stub.triggers = [t];
    else if (isDormant(stub, byName.get(stub.sourceMethod), eff)) stub.dormant = true;
  }
  for (const stub of handlerStubs) needsDecision.push({ kind: "method", item: stub.sourceMethod, reason: methodReason(stub) });

  // removals (B6) — NOT surfaced as decisions. A removed element is simply OUT of the final effective scope: a
  // parallel fresh Freedom rebuild builds the ALIVE set (which already excludes removed items), so "the client
  // removed X" needs no action — you just don't build X. Flagging removals only added noise (a re-laid-out base
  // element read as a "deletion to confirm"). The final scope is the answer; removals are not a worklist item.
  // (`eff.removed` is still available for diagnostics; it just does not generate ⚠ decisions.)

  // Fix 3: referenced UI modules (define() deps that render UI OUTSIDE this page's diff)
  // e.g. CasesEstimateLabel → the SLA response/solution timer + its START/END buttons. The migration
  // unit is the page schema, so these modules' rendered controls are invisible to schema analysis and are
  // NOT in this ChangeSet. Surface them for a manual Freedom port instead of under-reporting the surface.
  for (const rm of (eff.referencedModules || []))
    needsDecision.push({ kind: "referenced-module", item: rm,
      reason: `page composes UI from referenced module '${rm}' (declared in define() deps + own CSS) — its rendered controls (buttons/labels/timers) are OUTSIDE the page-schema migration unit and are NOT in this ChangeSet; port it manually to Freedom or confirm the target template provides it` });
  return { handlerStubs, standardMethodsFiltered, needsDecision };
}

// The ⚠ TEXT for one dropped element. Lifted out of `mapUnmappedDrop`'s loop (Sonar CC 15): the five arms are a
// flat dispatch on what the engine knows about the element, and inside the loop each of them also carried the
// loop's own nesting weight.
//
// Only CUSTOM (non-template) items reach here — template-owned buttons are skipped by the caller. The ⚠ states the
// kind and that no Freedom element was produced for it; it does NOT name a target component, because choosing one
// is the mapping task and a target asserted here would pre-empt that decision.
function dropReason(i, kind, configGaps) {
  // A BUTTON is recognised by its stated kind; the name suffix is the fallback for an untyped item only.
  // `itemTypeUnresolved` gates the name fallback: the schema DID state a kind, the engine's pinned table just
  // could not resolve it, so this is not the untyped case Change 4 reserves the suffix for. Without the gate an
  // element named `FancyButton` stating an unknown member produced output byte-identical to a genuinely untyped
  // `FancyButton`, and the ⚠ sent the operator to read the page instead of to extend the table.
  const isBtn = i.itemType === VIEW_ITEM_TYPE.BUTTON
    || (itemRole(i) === null && !i.itemTypeUnresolved && i.name.endsWith("Button"));
  const captionNote = i.caption ? ` (caption ${i.caption})` : "";
  const generatorNote = i.generator ? ` (generator ${i.generator})` : "";
  if (isBtn)
    return `custom button '${i.name}' has no Freedom mapping — wire it as a Freedom card action (its click handler is imperative; review the getActions/onClick body)`;
  // PROGRESS_BAR is the ONE member of the 29 that `generateStandardItem` has no `case` for — the name does not
  // appear in ViewGeneratorV2 at all — so Classic sends it to `default -> generateModelItem` (L626-628) and it
  // renders by its COLUMN's type, not as an indicator. The real Classic indicator arrives from the other
  // direction entirely: `DataValueType.STAGE_INDICATOR` (37) -> `generateStageIndicator` ->
  // `Terrasoft.BaseProgressBar` (L2520-2521, L2347-2358). So "no Freedom counterpart for PROGRESS_BAR" would
  // send the operator hunting for an analog of something Classic never drew. Keeping the role UNMAPPED rather
  // than mirroring the field path is a DELIBERATE divergence (engine-internals.md): mirroring would emit a
  // silent `crt.Input`, and hiding the element is the one thing this engine must not do.
  if (i.itemType === VIEW_ITEM_TYPE.PROGRESS_BAR)
    return `classic PROGRESS_BAR '${i.name}'${captionNote}${generatorNote} produced no Freedom element, and Classic has NO dispatch branch for this kind either — \`generateStandardItem\` falls through to the field path, so on the classic page this element rendered by its COLUMN's type, not as an indicator. Check what that column is before porting: a real classic progress bar comes from a \`STAGE_INDICATOR\` column, not from this itemType. If the column is ordinary, this element was very likely already inert on the classic page — confirm drop`;
  // The kind HAS a mapping in the shared table; THIS element could not fill its target's required config. Saying
  // "map this kind to its Freedom counterpart" would send the reader to add a row that already exists.
  if (configGaps.has(i.name))
    return `classic ${kind} '${i.name}'${captionNote} has a Freedom mapping, but ${configGaps.get(i.name)} — read the classic body for the missing part (or confirm the element was already inert) rather than adding a mapping`;
  if (kind)
    return `classic ${kind} '${i.name}'${captionNote}${generatorNote} (and its sub-items) produced no Freedom element — the element's KIND is known, so this is a missing MAPPING rather than unknown UI: map ${kind} to its Freedom counterpart, or confirm drop`;
  // The body DID state a kind (handover item 3). Saying "states NO itemType" here points the operator at the page,
  // when the thing to fix is this engine's table. Note the runtime does not distinguish these two either —
  // `generateStandardItem`'s `default` sends both to `generateModelItem` (CrtNUI 7.8.0 L626-628) — so the engine is
  // deliberately LOUDER than Classic here, which is the point of a migration analyser: what the runtime silently
  // swallows is exactly what a reader must be told.
  if (i.itemTypeUnresolved)
    return `classic component '${i.name}'${captionNote}${generatorNote} (and its sub-items) produced no Freedom element, and its schema STATES a kind this engine could not resolve — the gap is the engine's pinned \`AST_VIEW_ITEM_TYPE\` table (engine.mjs), NOT the page: add the member for this platform version and re-run, then map the kind it turns out to be. Do not port this by hand until the kind is known`;
  return `classic component '${i.name}'${captionNote}${generatorNote} (and its sub-items) produced no Freedom element, and its schema states NO itemType — non-standard UI (a LABEL/CONTAINER micro-widget block, e.g. an SLA timer) outside the standard record-page vocabulary; port manually to a Freedom custom component or confirm drop`;
}

// Fix 2: LOUD unmapped-component drop — any alive CLIENT-authored item the mapper produced nothing for is
// surfaced (one decision per dropped subtree root), instead of silently vanishing. Reads the final accountedFor.
function mapUnmappedDrop(eff, accountedFor, configGaps = new Map()) {
  const needsDecision = [];
  // Candidate = alive, CLIENT-authored (non-template) item the mapper produced NOTHING for. The element's KIND
  // decides (ITEM_ROLE): structural layout is skipped because another builder owns it, decoration is recorded as
  // `chrome`, anything else surfaces as a TYPED ⚠ naming its kind.
  //
  // An element's NAME decides nothing. A name-shaped guess (`…Grid` is scaffolding, `…Group` is a container) can
  // only ever agree or disagree with the kind the schema already states, and where the schema states no kind the
  // guess is unfalsifiable — an item the engine knows nothing about is a decision to raise, not a name to pattern
  // match. The one structural signal that stays is `hasMappedDesc` below: a container whose subtree produced
  // Freedom elements is a real layout box, which is evidence from the mapping, not from the name.
  // A classic primary-display label (caption `getPrimaryDisplayColumnValue`) shows the record's primary display
  // value as a header title — the Freedom form/mini page provides this NATIVELY (its page title is bound to the
  // entity's primary display column). So it maps to the native page title: nothing to build, and NOT an unmapped
  // micro-widget. Treat it (and therefore its container, e.g. HeaderColumnContainer) as accounted-for — silently,
  // with no ⚠ message.
  const isPrimaryDisplay = isPrimaryDisplayItem;
  const byName = new Map((eff.items || []).map(i => [i.name, i]));
  // A CONTAINER whose subtree DID produce Freedom elements is a real layout container (a profile island, a
  // photo wrapper, a header column block), NOT an unmapped micro-widget — whatever its name says. Flagging those
  // was a false "port manually or drop" for a block whose fields/image were already migrated. Mark every ancestor
  // of an accounted-for item as "has a mapped descendant" and never surface it. The genuine SLA-timer case — a
  // container whose ENTIRE subtree mapped to nothing — has no accounted descendant, so it still surfaces.
  // Mark every ancestor of a mapped item as "has a mapped descendant" (own fn for Sonar CC 15) — a container
  // whose subtree produced Freedom elements is a real layout container, never an unmapped micro-widget.
  const markMappedAncestors = () => {
    const marked = new Set();
    for (const i of (eff.items || [])) {
      const mapped = accountedFor.has(i.name) || !!i.bindTo
        || i.itemType === VIEW_ITEM_TYPE.DETAIL || i.itemType === VIEW_ITEM_TYPE.CONTROL_GROUP
        || isPrimaryDisplay(i); // primary-display title → native page title (accounts for its container too)
      if (!mapped) continue;
      for (let p = i.parent, guard = 0; p && !marked.has(p) && guard < 64; guard++) {
        marked.add(p);
        p = byName.get(p)?.parent;
      }
    }
    return marked;
  };
  const hasMappedDesc = markMappedAncestors();
  // The mirror of `hasMappedDesc`. A LEAF CONTROL renders its own internals — an image's tip, a control's parts —
  // so an item inside one is already built and must not be flagged for a manual port. Test the ancestor for being a
  // bound field or an image, NOT for `accountedFor`: regions and anchors are accounted for too, and keying on that
  // suppresses every item on the page. A container is only a layout box, so its children stay in the sweep.
  const insideMappedControl = (i) => {
    for (let p = i.parent, guard = 0; p && guard < 64; guard++) {
      const a = byName.get(p);
      if (a && (a.bindTo || isImageItem(a))) return true;
      p = a?.parent;
    }
    return false;
  };
  // One alive item's verdict: `skip` (already resolved elsewhere), `structural` (accounted for, just not here) or
  // `dropped` (the mapper produced nothing for it). Its own fn so the guard chain sits at nesting level 0 — inside
  // the collect loop each guard also carried the loop's nesting weight, which is what pushed that function over the
  // Sonar cognitive-complexity budget (S3776).
  //
  // `structural` matters as much as `dropped`: it is what this deliberately skips because the elements ARE
  // accounted for, just not by THIS function — a tab / control group / detail (the container + detail builders emit
  // those), pure scaffolding the mapper rebuilds, the primary-display title (native Freedom page title), and a real
  // layout container whose subtree produced Freedom elements. Without that set the member ledger reads every one of
  // them as a silent drop and flags MAPPED elements as gaps — a gate that cries wolf teaches the reader to ignore
  // it. `templateOwned` / `bindTo` return `skip` on purpose: the ledger already resolves those to `context`
  // (inherited) and to the bound column's own `mapped` row.
  const dropVerdict = (i) => {
    if (i.templateOwned || i.bindTo) return "skip";
    const role = itemRole(i);
    if (role === ROLE.STRUCT || i.isTab) return ROLE.STRUCT;
    // Before `accountedFor`: decoration is an outcome of its own, and the ledger needs the verdict even for an
    // item some builder also touched.
    if (role === ROLE.DECOR) return ROLE.DECOR;
    if (accountedFor.has(i.name)) return "skip";
    if (insideMappedControl(i)) return ROLE.STRUCT;        // part of a control the mapper already built
    if (isPrimaryDisplay(i)) return ROLE.STRUCT;           // record title → native Freedom page title; nothing to port, no ⚠
    if (hasMappedDesc.has(i.name)) return ROLE.STRUCT;     // real layout container — its subtree produced Freedom elements
    return "dropped";
  };
  // Sort every alive item into the two sets by its verdict; the classification itself lives in `dropVerdict`.
  const collectDropped = () => {
    const dropped = new Set();
    const structural = new Set();
    for (const i of (eff.items || [])) {
      const verdict = dropVerdict(i);
      if (verdict === ROLE.STRUCT) structural.add(i.name);
      else if (verdict === "dropped") dropped.add(i.name);
      // ROLE.DECOR needs no set: the ledger reads it from `isDecorationItem`, which is a pure function of the
      // element's kind, so collecting a list here would be a second copy of the same fact.
    }
    return { dropped, structural };
  };
  const { dropped, structural } = collectDropped();
  // Flag only the ROOT of each dropped subtree (whose parent is not itself dropped) → ONE decision per
  // block, not one per leaf: the SLA timer surfaces as a single "port this block" item, not six.
  for (const i of (eff.items || [])) {
    if (!dropped.has(i.name) || (i.parent && dropped.has(i.parent))) continue;
    // Lead with the element's real classic kind, so the reader can tell a known kind without a mapping (a
    // `RADIO_GROUP`) from a genuinely bespoke block.
    const kind = itemKindName(i);
    needsDecision.push({ kind: "unmapped-component", item: i.name, itemKind: kind,
      reason: dropReason(i, kind, configGaps) });
  }
  return { needsDecision, structural: [...structural] };
}

// Map ONE classic rule into its Freedom page/entity business rule, or a needsDecision when it can't be mapped.
// Mutates the three sinks — keeps the ruleType dispatch (and its nesting) out of mapRules's loop.
const LOOKUP_GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
// The `lookup-value` row's `item`: fixed, so the evidence id derived from it survives a rule being added.
const LOOKUP_VALUE_ITEM = "business-rule conditions";
// The `object-wide-scope` row's `item`: fixed for the same reason.
const OBJECT_WIDE_SCOPE_ITEM = "entity business rules";
// The checklist deliverable that holds a page's entity rules, apart from its page rules, so declining the object-wide
// scope closes exactly the entity rules.
export const ENTITY_RULES_DELIVERABLE = "entity-rules";
function mapOneRule(r, pageBusinessRules, entityBusinessRules, needsDecision, entityName) {
  if (r.ruleType === "FILTRATION") {
    const filter = r.filterColumn
      ? { columnPath: r.filterColumn, comparisonType: r.comparison ?? null, value: r.value ?? null, dataValueType: r.dataValueType ?? null }
      : null;
    // Gap 4: a "static" filter needs a comparison AND a constant value. Many FILTRATIONs are dynamic
    // (filter by another column / macro) → no constant here; don't present a half-filter as complete.
    const complete = !!(filter && typeof r.comparison === "number" && r.value !== null && r.value !== undefined);
    // A Classic FILTRATION belongs to one page; Freedom has a lookup filter only in entity rules, so the rule this
    // becomes applies on every page and list of the object. `entity` names that object for the plan's rule row.
    entityBusinessRules.push({ action: "apply-static-filter", targetAttribute: r.attr, filter, complete, entity: entityName || null,
      conditions: r.conditions, note: "entity-level — applies on ALL pages and lists of the object; filter rooted on target lookup's reference schema; resolve lookup constants via odata-read",
      provenance: r.provenance });
    // incomplete FILTRATIONs are FOLDED into one concrete worklist line in mapRules (naming each lookup + its
    // filter column) — a per-rule vague "resolve the value" punt read as N separate assumptions.
  } else if (r.ruleType === "BINDPARAMETER") {
    const acts = PROP_ACTION[r.property];
    if (!acts) { needsDecision.push({ kind: "rule", item: r.attr, reason: `BINDPARAMETER property '${r.property}' unmapped` }); return; }
    pageBusinessRules.push({ action: acts[0], element: r.attr, inverseAction: acts[1],
      conditions: r.conditions,
      note: "page-level; ALSO create the inverse rule (opposite condition -> inverseAction)",
      provenance: r.provenance });
  } else {
    // symbolic/unknown ruleType — the enum did not resolve to a number; do NOT guess (would corrupt logic).
    needsDecision.push({ kind: "rule", item: r.attr,
      reason: `rule '${r.attr}' ruleType is '${r.ruleType}' (enum unresolved) — resolve and re-map, do not assume` });
  }
}

// rules → page/entity business rules (declarative). Returns its own needsDecision[].
function mapRules(payloadRules, payloadFields, knownElements = new Set(), entity = null) {
  // The merge marks an unread entitySchemaName as "?": that is no name to list pages by or to print as one.
  const entityName = entity && entity !== "?" ? entity : null;
  const pageBusinessRules = [], entityBusinessRules = [], needsDecision = [];
  for (const r of payloadRules) mapOneRule(r, pageBusinessRules, entityBusinessRules, needsDecision, entityName);
  // C4: flag a rule ONLY when its target resolves to NOTHING on the page — neither a mapped field NOR any known
  // element (tab / group / container). Business rules legitimately target more than fields: hiding a TAB or GROUP
  // hides all its fields, so a rule targeting `…TabLabel` / `…Group…` is valid, not a dangling reference. Those
  // must not be mis-flagged as "no field for it"; only a target absent from the whole page (an entity-only
  // column with no element, or a stale binding) is surfaced.
  const emittedCols = new Set(payloadFields.map(f => f.bindTo || f.name));
  const ruleTargets = new Set(
    [...pageBusinessRules.map(r => r.element), ...entityBusinessRules.map(r => r.targetAttribute)].filter(Boolean));
  for (const t of ruleTargets) if (!emittedCols.has(t) && !knownElements.has(t))
    needsDecision.push({ kind: "rule-target-missing", item: t,
      reason: `business rule targets '${t}' but the page has no element for it — neither a mapped field nor a tab/group/container. It is likely an entity-only column or a stale binding; verify the Freedom target provides the element (or the rule is obsolete).` });
  // FOLD the incomplete FILTRATIONs (dynamic / column-reference lookup filters — no static constant) into ONE
  // CONCRETE line naming each lookup and its filter column(s). The engine already captured the filter column, so
  // a per-rule "resolve the target column/comparison/value" punt was both vague and noisy (read as N assumptions).
  // A column-reference filter is a normal Freedom lookup filter — present it as such, grouped per lookup.
  foldIncompleteFilters();
  foldLookupValueRules();
  foldObjectWideScope();
  return { pageBusinessRules, entityBusinessRules, needsDecision };

  // ONE row per page asks the user to accept the object-wide reach of every entity rule this page produces. `item`
  // is fixed (it is the evidence id); the targets ride in `reason`.
  function foldObjectWideScope() {
    const targets = [...new Set(entityBusinessRules.map((r) => r.targetAttribute).filter(Boolean))];
    if (!targets.length) return;
    const entity = entityName || "the object";
    const listPages = entityName ? `run \`list-pages\` by entity ${entityName}`
      : "read this page's entity on-stand (its `entitySchemaName`), run `list-pages` by it";
    needsDecision.push({ kind: "object-wide-scope", item: OBJECT_WIDE_SCOPE_ITEM,
      reason: `the Classic page filters ${targets.join(", ")} for THIS page only, but Freedom page rules have no lookup `
        + `filter, so each becomes an entity business rule that applies on ALL pages and lists of ${entity}. Before `
        + `building, ${listPages} and name its other Freedom pages when you ask the user. `
        + "Accepted: build the entity rules. Declined: build none of them; record the answer as its own D<N> in "
        + "`decisions.md` (not migrated — add manually: Freedom page rules have no lookup filter) and close the "
        + `\`Entity business rules × N\` row \`wont-do\` under it: \`manifest.deliverableStatus\` key `
        + `\`<pageKey>#${ENTITY_RULES_DELIVERABLE}\` at plan approval, \`--decide D<N> --wont-do --row <task>:<n>\` on `
        + "that row during the build. The page's own `Business rules × N` row is not part of the answer and is still built" });
  }

  // A condition comparing against a lookup-record GUID reads as an opaque id, so the display name is resolved
  // on-stand before the rule is rebuilt. ONE row per page, and the targets ride in `reason`: `item` is the
  // evidence id, and an id that moves when a rule is added detaches the status recorded against it.
  function foldLookupValueRules() {
    const carries = (r) => LOOKUP_GUID.test(JSON.stringify(r));
    const targets = [...new Set([
      ...pageBusinessRules.filter(carries).map((r) => r.element),
      ...entityBusinessRules.filter(carries).map((r) => r.targetAttribute),
    ].filter(Boolean))];
    if (!targets.length) return;
    needsDecision.push({ kind: "lookup-value", item: LOOKUP_VALUE_ITEM,
      reason: `the conditions on ${targets.join(", ")} compare against lookup-record GUIDs; resolve each GUID to `
        + "its display name on-stand before building, so the rule reads correctly" });
  }

  // FOLD incomplete FILTRATIONs (dynamic / column-reference lookup filters, no static constant) into ONE concrete
  // line naming each lookup + its filter column(s). Own fn for Sonar CC 15; closes over entityBusinessRules/needsDecision.
  function foldIncompleteFilters() {
    const incompleteFilters = entityBusinessRules.filter((r) => !r.complete);
    if (!incompleteFilters.length) return;
    const byTarget = new Map();
    for (const r of incompleteFilters) {
      if (!byTarget.has(r.targetAttribute)) byTarget.set(r.targetAttribute, new Set());
      if (r.filter?.columnPath) byTarget.get(r.targetAttribute).add(r.filter.columnPath);
    }
    const parts = [...byTarget.entries()].map(([t, cols]) => cols.size ? `${t} by ${[...cols].join("/")}` : `${t} (filter column unresolved)`);
    // State what is already built and what is missing from it: these rows are folded FROM `entityBusinessRules`, so
    // the rule exists with its target and filter column. Telling the reader to "reproduce" it sends them to rebuild
    // what the ChangeSet already carries; only the comparison (and any constant) failed to resolve statically.
    needsDecision.push({ kind: "entity-filter", item: `(${byTarget.size} lookup${byTarget.size === 1 ? "" : "s"})`,
      reason: `${byTarget.size} lookup field(s) carry a DYNAMIC / column-reference classic filter (restrict the dropdown by a related column, no static constant): ${parts.join(", ")}. The entity business rule for each is ALREADY in this ChangeSet, carrying the target lookup and the column to filter by — what it does NOT carry is the comparison, which could not be read statically. COMPLETE the emitted rule with the comparison (and any constant it compares against); do not rebuild it from scratch.` });
  }
}

// A classic image/photo item (generator-based, no bindTo, or an image-named component).
function isImageItem(i) {
  if (i.templateOwned) return false; // a base-template Photo/Logo is layout context, not client payload
  const genImg = i.generator && /image/i.test(i.generator);
  const nameImg = !i.bindTo && i.itemType !== VIEW_ITEM_TYPE.DETAIL && i.itemType !== VIEW_ITEM_TYPE.CONTROL_GROUP && !i.isTab
    && (/^(?:Photo|Image|Logo|Avatar|Thumbnail|Picture)\d*$/i.test(i.name) || /(?:Photo|Logo|Avatar|Thumbnail|Picture)$/.test(i.name));
  return !!(genImg || nameImg);
}

// image / photo components → a REAL crt.ImageInput element in the ChangeSet (not just a plan row). Emits the
// three diffs a field needs — view (crt.ImageInput, bound through `value`, NOT `control`), viewModel attribute,
// model column — so the agent BUILDS it and `--verify` counts it (the old side-channel `cs.images` rendered a
// plan row but nothing to build → the image silently never got added). Placement reuses the field router's owner
// resolution + profile region. Binding target = the entity's IMAGELOOKUP (16) column (the only type crt.ImageInput
// can bind): an explicit generator-config column > the SOLE IMAGELOOKUP column on the entity > a `<FILL>` slot with
// the concrete recipe. A related-object photo (Contact.Photo on Employee) is the cross-datasource case (§#3): the
// column is not on THIS entity → bind `value` through the lookup path, read-only (same pattern as a linked field).
// Resolve an image's binding column. Explicit config column (i.imageColumn / i.bindTo) > the entity's SOLE IMAGELOOKUP
// column (bound to AT MOST ONE image — the rest collide → FILL) > FILL. `haveCols` guard: with NO entityColumns we
// can't say "not on the entity", so an explicit column is treated on-entity (not misclassified cross-datasource).
// Only an ON-ENTITY column is a real bindable attribute (`bound`); a cross-datasource one falls to a FILL (§#1 —
// otherwise `value:"$col"` dangles, since the attribute is declared only for on-entity). Extracted for Sonar CC 15.
function resolveImageBinding(i, cols, soleImageCol, soleUsed) {
  const ownCol = i.imageColumn || i.bindTo || null;
  let boundCol = ownCol, soleCollision = false, usedSole = soleUsed;
  if (!boundCol && soleImageCol) {                     // AUTO fallback: a column-less image takes the sole IMAGELOOKUP…
    if (!soleUsed) { boundCol = soleImageCol; usedSole = true; }
    else soleCollision = true;                         // …unless a prior image already reserved it.
  } else if (boundCol && boundCol === soleImageCol) {
    // An EXPLICIT bind to the sole IMAGELOOKUP column reserves it too. A SECOND image resolving to that column —
    // by auto-fallback OR by another explicit bind — is the SAME collision: two crt.ImageInput must not share one
    // column. Resolve it identically to the auto path: keep the FIRST on the column, FILL the second (drop its
    // bind → boundCol null) and raise the image-column decision. (A guard firing only on the auto
    // path, so TWO explicit binds to soleImageCol both resolved to it — two widgets silently on one column.)
    if (soleUsed) { soleCollision = true; boundCol = null; }
    else usedSole = true;
  }
  const haveCols = Object.keys(cols || {}).length > 0;
  const onEntity = !!boundCol && (!haveCols || boundCol in cols);
  const crossDs = !!boundCol && haveCols && !(boundCol in cols); // column is on a RELATED object (via a lookup), not this entity
  const bound = boundCol && onEntity ? boundCol : null;
  return { boundCol, bound, onEntity, crossDs, soleCollision, usedSole };
}

// Map ONE image item → its crt.ImageInput element, image record, optional attribute/pdsColumn, and decisions.
// Extracted from mapImages so the loop stays under the cognitive-complexity budget (S3776). `soleUsed` in →
// `usedSole` out advances the sole-IMAGELOOKUP-taken state across the loop.
function mapOneImage(i, ctx, F, soleImageCol, soleUsed) {
  const { index, profileAnchors, cols, colMeta } = ctx;
  const decisions = [];
  // placement: a photo lives in the profile island on most pages; a tab-placed / unresolved-parent image falls back
  // to the general container — a genuine placement gap, so surface a decision (not a silent misplacement).
  const own = i.parent ? resolveOwner(i.parent, index, profileAnchors) : { kind: "unresolved" };
  const parentName = own.kind === "profile" ? F.profileRegion(own) : FLAT_FALLBACK;
  if (own.kind !== "profile") {
    const ownerNote = own.kind === "tab" ? `tab '${own.tab}'` : "unresolved parent";
    decisions.push({ kind: "image-placement", item: i.name,
      reason: `image '${i.name}' does not resolve to the side profile (owner: ${ownerNote}) — placed in ${FLAT_FALLBACK} as a fallback. Confirm its target container (a photo usually belongs in the profile island; a tab-placed image keeps its tab).` });
  }
  const { boundCol, bound, onEntity, crossDs, soleCollision, usedSole } = resolveImageBinding(i, cols, soleImageCol, soleUsed);
  const attr = bound || `${i.name}_value`;
  const values = { type: "crt.ImageInput", value: "$" + attr, size: "large", borderRadius: "medium", positioning: "cover", readOnly: crossDs };
  const element = { operation: "insert", name: i.name, parentName, propertyName: "items", values };
  const image = { classic: i.name, generator: i.generator || null, parent: i.parent, column: boundCol, crossDs, filled: !bound };
  if (soleCollision) decisions.push({ kind: "image-column", item: i.name,
    reason: `image '${i.name}' has no own column and the entity's sole IMAGELOOKUP column '${soleImageCol}' is already bound to another image — two crt.ImageInput widgets must not share one column. Pick or create a DISTINCT ImageLookup column for it (left as a FILL until then).` });
  let attrEntry, pdsEntry = null;
  if (boundCol && onEntity) {
    attrEntry = { key: attr, value: { modelConfig: { path: "PDS." + boundCol } } };
    pdsEntry = { key: boundCol, value: { path: boundCol } };
    // crt.ImageInput binds ONLY an IMAGELOOKUP column — a binary Image / Text URL binds but shows/uploads nothing
    // (silent runtime fail), so surface a real decision.
    if (!isImageLookupType(colMeta(boundCol).type)) decisions.push({ kind: "image-column", item: boundCol,
      reason: `image '${i.name}' would bind to '${boundCol}', which is NOT an IMAGELOOKUP (16) column — crt.ImageInput can bind ONLY an "Image link" column (references SysImage), never a binary Image or a Text URL. Create/point at an ImageLookup column, or the image shows nothing and uploads fail silently.` });
  } else {
    // FILL / cross-datasource / collision: `value` is `$<name>_value`. Declare a PLACEHOLDER view-model attribute for
    // it so the binding is NOT dangling (it resolves to a real declared attribute) — its `modelConfig.path` is a
    // <FILL> the agent completes with the real IMAGELOOKUP column / related-object lookup path per the layout recipe.
    // No pdsColumn yet (the datasource column is unknown until resolved). Fixes the round-4 residue where the value
    // referenced an attribute that was never declared.
    const hint = crossDs ? "the related-object lookup path (read-only)" : "the entity's IMAGELOOKUP (16) column";
    attrEntry = { key: attr, value: { modelConfig: { path: `<FILL: bind to ${hint}>` } } };
  }
  return { element, image, attrEntry, pdsEntry, decisions, usedSole };
}

function mapImages(eff, ctx, F) {
  const { cols, colMeta } = ctx;
  const images = [], viewConfigDiff = [], attributes = {}, pdsColumns = {}, needsDecision = [], accountedFor = [];
  // the entity's IMAGELOOKUP column(s) — the usual binding target (Contact.Photo / Account.Logo). Exactly one ⇒
  // safe to auto-bind ONE image; zero or many ⇒ leave a FILL (don't guess which, don't invent a non-existent column).
  const imageLookupCols = Object.keys(cols || {}).filter((c) => isImageLookupType(colMeta(c).type));
  const soleImageCol = imageLookupCols.length === 1 ? imageLookupCols[0] : null;
  let soleUsed = false;
  for (const i of (eff.items || [])) {
    if (!isImageItem(i)) continue;
    accountedFor.push(i.name);
    const r = mapOneImage(i, ctx, F, soleImageCol, soleUsed);
    soleUsed = r.usedSole;
    viewConfigDiff.push(r.element);
    images.push(r.image);
    if (r.attrEntry) attributes[r.attrEntry.key] = r.attrEntry.value;
    if (r.pdsEntry) pdsColumns[r.pdsEntry.key] = r.pdsEntry.value;
    needsDecision.push(...r.decisions);
  }
  return { images, viewConfigDiff, attributes, pdsColumns, needsDecision, accountedFor };
}

// The Freedom wiring for ONE recognised profile card + the decision text the agent acts on. Split out so the
// native-component branch and the no-native-analog fallback each read as one thing.
function profileCardTarget(c, entity, info) {
  const native = entity ? PROFILE_CARD_BY_ENTITY[entity] : null;
  // F9 — a card declared by a SEED (parent-template) layer is template context, not client payload: the Freedom
  // counterpart template may already ship it. Say so instead of claiming it as content to build (mirrors how
  // mapWidgets marks a base-provided widget).
  const baseNote = c.fromTemplate
    ? " This card comes from the parent-template layer, not the page's own schema — confirm whether the Freedom counterpart template already provides it before adding a second one."
    : "";
  // the columns the CLASSIC card displayed (from the profile schema's own diff, when its body was supplied) —
  // this is what tells the agent which values the native card does NOT cover and must be added beside it.
  const cols = info?.columns?.length ? info.columns : null;
  const colsNote = cols ? ` The classic card showed: ${cols.join(", ")}.` : "";
  const flags = Object.keys(c.displayFlags || {}).filter((k) => c.displayFlags[k]);
  const flagsNote = flags.length ? ` Display flags on the classic config: ${flags.join(", ")} — check the corresponding value is still visible.` : "";
  // `profileColumnName` is NOT a display concern: the classic blank slate used it to pre-fill the back-reference
  // when the user ADDED a new linked record. Say that plainly so it is not mistaken for a second binding.
  const backRef = c.profileColumnName
    ? ` The classic blank slate could CREATE the linked record, pre-filling '${c.profileColumnName}' on the new ${entity || "profiled"} record with the master record — reproduce that only if the Freedom page must offer creating it (otherwise the lookup's own select is enough).`
    : "";
  if (native) {
    const pkgNote = native.pkg
      ? ` Requires package '${native.pkg}' as a dependency of the page's package — confirm it is installed on the target environment (list-packages) BEFORE building; the component does not render without it.`
      : "";
    return {
      freedom: native.type, package: native.pkg, fields: cols,
      reason: `embedded profile card '${c.key}' (classic '${c.schemaName || "?"}', profiled entity '${entity}') → Freedom '${native.type}' in the SIDE PROFILE: insert it into the side-profile container (e.g. 'SideAreaProfileFieldFlexContainer') with 'readonly': true and 'referenceColumn' pointing at a view-model attribute over the master lookup — declare '{ modelConfig: { path: "PDS.${c.masterColumnName}" } }' and set 'referenceColumn': '$<thatAttribute>' (this is exactly how the OOTB Opportunities_FormPage wires its account/contact cards). The master lookup '${c.masterColumnName}' holds the profiled record's Id and the component loads the record itself — no extra data source.${pkgNote} It renders ${native.shows}.${colsNote}${flagsNote} Any classic value the component does not render must be added BESIDE the card as read-only fields over a lookup-path data-source attribute: merge into the PDS attributes a '{ path: "${c.masterColumnName}.<column>", type: "ForwardReference" }' entry per value and bind a read-only field to it.${backRef}${baseNote}`,
    };
  }
  const entityNote = entity ? `profiled entity '${entity}'` : "profiled entity NOT resolved";
  // A POLYMORPHIC client profile (the profile schema declares no entitySchemaName — it profiles an Account OR a
  // Contact depending on the record, e.g. `ClientProfileSchema` on OpportunityPageV2) has no single Freedom
  // counterpart: the OOTB Opportunities_FormPage carries BOTH compact profiles, each shown by its own condition.
  // Say so, because "no native component" would otherwise read as "rebuild it by hand" for a case Freedom covers.
  const polyNote = entity ? "" : ` If the classic profile schema declares NO entitySchemaName it is POLYMORPHIC (it profiles an Account OR a Contact per record — as '${c.schemaName || "the client profile"}' does): then the Freedom answer is BOTH native cards (crt.AccountCompactProfile + crt.ContactCompactProfile), each over its own lookup and shown conditionally — the OOTB Opportunities_FormPage does exactly that. Resolve which it is on-stand before falling back to hand-built fields.`;
  return {
    freedom: null, package: null, fields: cols,
    reason: `embedded profile card '${c.key}' (classic '${c.schemaName || "?"}', ${entityNote}) has NO native Freedom compact-profile component — rebuild it as its OWN 'crt.GridContainer' island in 'SideAreaProfileContainer' (single-column, styled like the island the template already provides) holding READ-ONLY fields of the linked record: per shown column merge a lookup-path attribute into the PDS attributes — '{ path: "${c.masterColumnName}.<column>", type: "ForwardReference" }' — and bind a read-only field to it, plus the record link (the classic header was a hyperlink opening the profiled record).${polyNote}${colsNote}${flagsNote}${backRef}${baseNote} Do NOT drop the card and do NOT collapse it into the master's own fields.`,
  };
}

// embedded profile cards (linked-record blocks) → the Freedom side profile. Runs as its OWN phase
// (not through the name-keyed widget catalog) and, critically, marks each module key as accounted for: the host
// diff item shares that name, so this is what stops mapUnmappedDrop reporting the card as an "unknown embedded
// module" — the exact failure this rule exists to fix. Returns profileCards[] + needsDecision[]/accountedFor[].
function mapProfileCards(ctx) {
  const { eff, colMeta, profileSchemas, index, profileAnchors } = ctx;
  const profileCards = [], needsDecision = [], accountedFor = new Set();
  for (const c of (eff.components || [])) {
    if (!isProfileCardModule(c)) continue;
    accountedFor.add(c.key);                       // the module AND its host diff item (usually the same name)
    // the profile schema may be supplied under its own name OR — when the classic config names no schemaName —
    // under the module key, which is then the only key the agent can key it by (see the structure gate).
    // The `!= null` guard matches `has` in profileSchemaIssues: a null schemaName would otherwise index the
    // literal key "null", which happens to miss today but only by accident.
    const decl = (c.schemaName != null ? profileSchemas[c.schemaName] : undefined) ?? profileSchemas[c.key];
    // `verifiedNone` (manifest `false`) = the agent verified there is no separate schema to read → no info to use,
    // but a RESOLVED state, so the plan says that instead of "not supplied".
    const verifiedNone = decl === false || !!decl?.verifiedNone;
    const info = (!verifiedNone && decl && typeof decl === "object") ? decl : null;
    // profiled entity, most authoritative first: the profile schema's own entitySchemaName → the master
    // lookup column's referenced schema (entity metadata) → the schema-name family. Never a blind guess.
    const entity = info?.entity || colMeta(c.masterColumnName).ref || guessProfiledEntity(c.schemaName);
    const t = profileCardTarget(c, entity, info);
    // where the classic card sat: its host diff item climbs to the profile/left area on every real page, but
    // resolve it rather than assume — a card inside a tab must be reported in that tab.
    const host = index.get(c.key);
    // account for the host diff item under ITS OWN name too: the Creatio convention aligns the diff-item name
    // with the `modules` key (every OOTB example does), but nothing enforces it — and when they differ,
    // mapUnmappedDrop would flag the host item as an unknown dropped component.
    if (host?.name) accountedFor.add(host.name);
    const own = host?.parent ? resolveOwner(host.parent, index, profileAnchors) : { kind: "profile" };
    profileCards.push({
      classic: c.key, schemaName: c.schemaName || null, entity: entity || null,
      masterColumn: c.masterColumnName, profileColumn: c.profileColumnName || null,
      freedom: t.freedom, package: t.package, fields: t.fields,
      region: own.kind === "tab" ? own.tab : "SideAreaProfileContainer",
      displayFlags: c.displayFlags || {}, schemaSupplied: !!info, schemaVerifiedNone: verifiedNone, base: !!c.fromTemplate,
    });
    needsDecision.push({ kind: "profile-card", item: c.key, reason: t.reason });
  }
  return { profileCards, needsDecision, accountedFor };
}

// What a widget's decision tells the builder to do. `base` says the CLASSIC source was base chrome. It says nothing
// about the FREEDOM template, and the mapping row does: a widget whose row declares `templateProvided: false` must
// never be described as inherited.
function widgetDecisionTail(w, base) {
  if (w.note) return ` — ${w.note}`;
  if (!base) return "; confirm the Freedom component";
  if (w.templateProvided !== false) return " — usually provided by the Freedom template; confirm or re-apply any customization";
  const why = w.shownWhen ? `this page's own code edits its tab (${w.shownWhen})` : "the Classic base page shows it";
  return ` — ⚠ BUILD IT: ${why}; read the chosen Freedom template on the stand, then merge onto the component it ships or insert one`;
}

// Whether the page's code takes the tab away for every record: the method the base page asks about it answers with
// nothing or false, or `initTabs` removes its key. A top `initTabs` that calls `this.callParent` runs the one below too,
// a base-template layer included: what it removes is not on the screen either, so `bodiesRun` stops too early here.
function tabTakenAway(methods, tab) {
  const methodOf = (name) => methods.find((m) => m.name === name);
  const visibleBy = tab.visibleBy ? methodOf(tab.visibleBy)?.facts : null;
  if (visibleBy && (visibleBy.returnsFalse || visibleBy.isEmpty || /(?:^|\.)emptyFn$/.test(visibleBy.externalRef || ""))) return true;
  for (const { facts } of methodOf("initTabs")?.layers || []) {
    if (facts?.removesKeys?.includes(tab.name)) return true;
    if (!facts?.calls.some((c) => CALL_PARENT_RX.test(c))) return false;
  }
  return false;
}

// Moment 4: header/analytical widgets → Freedom analogs (base-provided are NOTED, not dropped).
// This moment ALSO recognises record-scoped CARD WIDGETS (SysWidgetDashboard indicators): a card-widget branch
// runs BEFORE the base-chrome catalog and bypasses its `seenWidget` dedup / evidence gating entirely (a card
// widget is genuine page content keyed by coordinates, not inherited chrome). `opts.index` (the layout tree) +
// `opts.profileAnchors` let it resolve each widget's region the same way mapProfileCards does.
// Returns its own needsDecision[] / accountedFor[] / cardWidgets[]; the orchestrator merges them.
function mapWidgets(eff, opts = {}) {
  const widgets = [], chromeWidgets = [], needsDecision = [], accountedFor = [], cardWidgets = [], baseTabsNotMigrated = [];
  const seenWidget = new Set();
  const index = opts.index instanceof Map ? opts.index : new Map();
  const profileAnchors = opts.profileAnchors;
  // A widget catalog entry maps a base-template CONTAINER/MODULE (e.g. ESNFeedContainer, DcmActionsDashboard…)
  // to a Freedom analog. But the base Freedom template DEFINES all of these universally, so their mere presence
  // in the merged page is NOT evidence the classic page actually had the widget — emitting on presence leaked
  // base chrome (Timeline / Duplicates / Recommendations / DCM) onto every record page AND every
  // detail/child fold. Three real evidence sources decide emission instead:
  //   (1) CLASSIC EVIDENCE — the container, or an ancestor of it, was `schemaTouched` (a non-seed page layer
  //       contributed it). Timeline/Duplicates/Recommendations sit in a pure base-seed subtree (nothing
  //       schemaTouched) ⇒ inherited chrome ⇒ dropped. A classic page that DID place a Timeline tab carries a
  //       schemaTouched TimelineTab and emits it.
  //   (2) ON-STAND SIGNAL — DCM (`signal:"dcm"`) is never in the page body (it comes from the DCM case schema),
  //       so it emits only when `manifest.signals.dcm` is resolved+present, regardless of container presence.
  //   (3) SHOWN BY THE BASE PAGE — a row marked `shownByDefault` (the Feed) is on screen of every record page that
  //       does not hide it, so inheriting it is having it. One marked `shownWhen` (Timeline) depends on a record on
  //       the stand: inherited, it goes to `baseTabsNotMigrated`, so the plan and the report name it.
  // DCM is an ENTITY-level fact (a case schema belongs to ONE entity). A CHILD edit page migrates a DIFFERENT entity,
  // so the PARENT's inherited `dcm` describes the wrong entity — inheriting it placed the parent's case progress bar
  // + Next steps onto a plain detail page (e.g. Contract's case leaking onto the SpecInContract detail). Scope it to
  // the child's OWN bundle: only the child's own recorded `signals.dcm` (or classic evidence in the child body via
  // `classicEvident` below) may place these on a child page. Same reasoning as `mapDedupOnSave`'s `ownSignals` gate.
  // Typed / mini folds are the SAME entity as the root, so they keep inheriting (isChildPage is false for them).
  const dcmSig = opts.isChildPage ? opts.ownSignals?.dcm : opts.signals?.dcm;
  const dcmPresent = dcmSig?.resolved === true && !!dcmSig.present;
  const byName = new Map((eff.items || []).map((i) => [i.name, i]));
  // "a classic (non-seed) page layer contributed this element" — either it INSERTED it fresh (`!templateOwned`,
  // the defining insert was a client layer) or it MERGED/MOVED onto a base-seed element (`schemaTouched`). The
  // classic page places the ESN feed by reconfiguring the base `ESNTab`, so ESNTab is classic-contributed while
  // its structural ancestors (Tabs/CardContentContainer) stay pure seed — the walk stops at the real evidence.
  const classicContributed = (it) => !!it && (!it.templateOwned || it.schemaTouched);
  const selfOrAncestor = (name, holds, isLast = () => false) => {
    let cur = byName.get(name), guard = 0;
    while (cur && guard++ < 32) {
      if (holds(cur)) return true;
      if (isLast(cur)) return false;
      cur = cur.parent ? byName.get(cur.parent) : null;
    }
    return false;
  };
  const classicEvidence = (name) => selfOrAncestor(name, classicContributed);
  // The same evidence for a module whose tab depends on the stand (`shownWhen`), looked for no higher than its own
  // tab: an edit of the container all tabs share says nothing about one of them.
  const editedInOwnTab = (name) => selfOrAncestor(name, classicContributed, (i) => i.isTab);
  // The element that draws the widget: the row's `content` where the page has it, else the matched element itself.
  const contentOf = (w, classic) => (byName.has(w.content) ? w.content : classic);
  // Whether the page switched the widget off: its content is removed, the content or an ancestor carries
  // `visible: false`, or the page's code takes away the tab the content is on.
  const hiddenInClassic = (w, classic) => {
    const content = contentOf(w, classic);
    return (eff.removed || []).some((r) => r.name === w.content) || selfOrAncestor(content, (i) => i.visible === false)
      || (!!w.tab && selfOrAncestor(content, (i) => i.name === w.tab.name) && tabTakenAway(eff.methods || [], w.tab));
  };
  // The tab, the side profile or the top area an element sits on.
  const regionOfHost = (host) => {
    const own = host?.parent ? resolveOwner(host.parent, index, profileAnchors) : null;
    if (own?.kind === "tab") return own.tab;
    return own?.kind === "profile" ? "SideAreaProfileContainer" : HEADER_TOP_REGION;
  };
  // Where the widget's content sits on the Classic page, for a row that names its tab; `regionCaption` is the caption
  // of that tab, which the base page declares and the page's own layout therefore does not carry.
  const widgetRegion = (w, classic) => {
    if (!w.tab) return {};
    const region = regionOfHost(byName.get(contentOf(w, classic)));
    return { region, ...(region === w.tab.name ? { regionCaption: w.tab.caption } : {}) };
  };
  // Whether to emit a widget outside the DCM signal; an inherited one that depends on the stand is named instead.
  const emitsOnPage = (w, classic, classicEvident) => {
    if ((w.shownByDefault || w.shownWhen) && hiddenInClassic(w, classic)) return false;
    if (classicEvident || w.shownByDefault) return true;
    if (w.shownWhen && byName.has(classic)) baseTabsNotMigrated.push({ widget: w.widget, shownWhen: w.shownWhen });
    return false;
  };
  // `base` = the widget's source is base-template chrome (templateOwned / fromTemplate); `evident` = a classic
  // layer contributed it (self/ancestor). A base widget with no classic evidence is inherited chrome → skip,
  // unless its row says the base page shows it.
  // Emit ONE widget def (gate on evidence, dedup, split chrome vs real, build the decision). Own fn for Sonar CC 15.
  const emitOneWidget = (w, classic, base, classicEvident) => {
    if (seenWidget.has(w.widget)) return;
    // GATE: a base-chrome widget emits with real evidence it belongs to THIS page, or when its row says the base page
    // shows it by default. DCM never lives in the page body on a case-driven page, so it accepts the on-stand signal.
    if (w.signal === "dcm") { if (!dcmPresent && !classicEvident) return; }
    else if (!emitsOnPage(w, classic, classicEvident)) return;
    seenWidget.add(w.widget);
    // `chrome` widgets (e.g. the always-present-but-empty Recommendations container) are inherited scaffolding — hide.
    if (w.chrome) { chromeWidgets.push({ widget: w.widget, classic, note: w.note || null }); return; }
    widgets.push({ widget: w.widget, freedom: w.freedom, classic, base: !!base, note: w.note || null,
      placement: w.placement || null, templateProvided: w.templateProvided ?? null, signal: w.signal || null, ...widgetRegion(w, classic) });
    needsDecision.push({ kind: "widget", item: w.widget, reason: `${w.widget} → ${w.freedom}${widgetDecisionTail(w, base)}` });
  };
  const addWidget = (defs, classic, base, evident) => {
    if (!defs) return;
    accountedFor.push(classic);
    const classicEvident = !base || evident; // a non-seed page layer contributed this container (self/ancestor)
    for (const w of (Array.isArray(defs) ? defs : [defs])) emitOneWidget(w, classic, base, classicEvident);
  };
  // a card widget is CONTENT keyed by coordinates, so it skips the widget catalog, the seenWidget dedup
  // and the base-chrome evidence gate. It must NOT leak an inherited one, though: a module carried in from a base /
  // seed layer (`fromTemplate`) is base-template chrome, and the dispatch loop below gates on `!c.fromTemplate` so
  // it never emits a per-page card-widget decision — that gate replaces the base-chrome evidence gate this branch
  // otherwise bypasses, which is why the payload records no template origin. Resolve its region by climbing the host
  // diff item's parent chain (mirrors mapProfileCards); an unresolved chain (or no host diff item, e.g. a module-only
  // declaration) falls back to the top area, where analytical indicators sit. Account for BOTH the module key AND the
  // host diff-item name so mapUnmappedDrop does not later re-report the widget as an unknown dropped component.
  const emitCardWidget = (c) => {
    const host = index.get(c.key);
    const region = regionOfHost(host);
    accountedFor.push(c.key);
    if (host?.name) accountedFor.push(host.name);
    cardWidgets.push({ key: c.key, widgetKey: c.widgetKey, recordId: c.recordId, region });
    // The decision names the CONCRETE conversion action (convert via ConvertCardWidgetsProcess and place the
    // returned Freedom element) — NOT the old "propose the closest component". The migrator's result-envelope
    // contract has ONE canonical home (the "Card widgets" recipe in references/classic-to-freedom-mapping.md);
    // this reason points there instead of restating it.
    needsDecision.push({
      kind: "card-widget", item: c.key, widgetKey: c.widgetKey, recordId: c.recordId, region,
      reason: `card widget '${c.widgetKey}' (record-scoped SysWidgetDashboard indicator, record '${c.recordId}') → convert via ConvertCardWidgetsProcess (group by recordId, one call per record) and place the returned Freedom element in ${region}; do NOT hand-build — a Failed/Skipped conversion stays TODO/BLOCKED. Full recipe: references/classic-to-freedom-mapping.md → "Card widgets".`,
    });
  };
  for (const c of (eff.components || [])) {
    // A card-widget-shaped module is handled here and NEVER falls to the generic widget path; an inherited
    // (`fromTemplate`) one is base-template chrome and is recognised but not emitted (no per-page leak).
    if (isCardWidgetModule(c)) {
      if (!c.fromTemplate) emitCardWidget(c);
      continue;
    }
    const defs = WIDGET_BY_MODULE[c.key] || WIDGET_BY_MODULE[c.moduleName];
    const editedTab = !!defs?.some((w) => w.shownWhen) && editedInOwnTab(c.key);
    addWidget(defs, c.key, c.fromTemplate, !c.fromTemplate || editedTab);
  }
  for (const i of (eff.items || [])) addWidget(WIDGET_BY_CONTAINER[i.name], i.name, i.templateOwned, !i.templateOwned || classicEvidence(i.name));
  // `dcmActive` = DCM is present FOR THIS PAGE'S entity (scoped above). Published so the coverage builder demands the
  // case progress bar / Next steps on the same scoped basis the widgets emit on — never on the parent's inherited
  // signal (which would ask a plain child detail to grow a case bar it has no case for).
  return { widgets, chromeWidgets, needsDecision, accountedFor, dcmActive: dcmPresent, cardWidgets, baseTabsNotMigrated };
}

// `manifest.siblingOf` — this page matches one an EARLIER migration already built: the user said so, or that
// migration rebuilt a page with the same custom Classic parent. Nothing in the page body shows it, so it is a fact
// the orchestrator records at discovery (references/manifest-conditional-inputs.md). Without the question the
// second page was built as a copy of the first one's handlers, twice. The plan never picks: it asks.
// Wording rule as for mapDedupOnSave: the reason is plain prose with no backticks (renderConfirmWorklist escapes it).
function mapSiblingPage(siblingOf) {
  if (siblingOf == null) return [];
  if (typeof siblingOf !== "object" || Array.isArray(siblingOf)) {
    return [{ kind: "sibling-page", item: "siblingOf",
      reason: "manifest.siblingOf must be an object with page, folder and reason (for example page set to the earlier Freedom page), not a bare value: rewrite it in that shape, or remove siblingOf." }];
  }
  const text = (v) => (typeof v === "string" ? v.trim() : "");
  const page = text(siblingOf.page), folder = text(siblingOf.folder), why = text(siblingOf.reason);
  if (!page) {
    return [{ kind: "sibling-page", item: "siblingOf",
      reason: "manifest.siblingOf is recorded with no page: name the earlier migrated page this one matches (and its migration folder), or remove siblingOf." }];
  }
  const from = folder ? ` (built by the migration in ${folder})` : "";
  const because = why ? ` Recorded because: ${why}.` : "";
  return [{ kind: "sibling-page", item: page,
    reason: `This page matches ${page}${from}.${because} Ask the user which one applies: REUSE — open ${page} from this page's process steps and build nothing here, listing the rebinding and what differs (for example the buttons) for the user, never editing ${page} or the process without them; SHARED MODULE — move the shared logic into one client module that ${page} and this page both import, which edits ${page} to import it, an edit the user confirms with this answer; SEPARATE PAGE — build this page on its own. Whichever is chosen, never copy ${page}'s handlers into this page.` }];
}

// Moment 4b: the ON-SAVE DUPLICATE CHECK — a second on-stand signal, for the same reason `dcm` is one.
// Nothing in the classic page body reveals this behaviour. The hook is an `asyncValidate` override on
// `CrtDeduplication.BaseEntityPage`, which reaches every entity page through the base SEED chain: it is therefore
// `fromTemplate`, the payload filter drops it before `mapRemainingLogic` ever sees it, and the member ledger
// classifies it as `context`. There is no member to map and no element to gate on — so a plan can only know about
// it from a resolved on-stand fact. The RULES themselves live on the ENTITY (`DuplicatesRule`, columns `IsActive` /
// `UseAtSave`), not on the page, so they survive a page migration untouched; what does not survive is the check.
// MEASURED 2026-08-21 on a stand newer than 8.3.4 (core 10.1.496): Classic posts
// `DeduplicationService/FindDuplicatesOnSave` and shows its duplicates screen, while the Freedom form page issues
// only `InsertQuery` and saves the duplicate silently. The platform DOES ship a Freedom implementation —
// `crt.ValidateDuplicatesOnSaveHandler` registered on `crt.SaveDataRequest`, scoped to `BasePageTemplate` /
// `BaseMiniPageTemplate` (entity-generic), plus the `DuplicateNotificationPage` dialog — but it fired nothing,
// and that stand had `DeduplicationWebApiUrl` empty with `ESDeduplication`/`BulkESDeduplication` off. Classic needs
// no service because its `asyncValidate` falls back to the rule's SQL procedure.
// Hence the wording rule this row must keep: it is a CHECK, never the claim "Freedom cannot do this". On a stand
// where the deduplication service IS configured the Freedom flow is expected to work, and this row must not turn
// into a lie the day it does.
function mapDedupOnSave(opts = {}) {
  // `opts.signals` is the RUN-level answer set, in which a bundle's OWN `manifest.signals` key already won the
  // merge (see runMigration/checklistOpts). `opts.ownSignals` is that bundle's own keys alone — the only way to
  // tell "this page's operator answered for THIS entity" from "inherited from the parent".
  const s = opts.signals?.deduplication;
  if (s?.resolved !== true) return [];
  // A CHILD edit page migrates a DIFFERENT entity, so the PARENT's answer states a fact about the wrong entity —
  // but silence is the very failure this row exists to prevent (the child's own on-save check would disappear
  // just as quietly). So without an answer of its own the child carries a child-scoped INSTRUCTION instead of a
  // verdict, exactly like processActionNote / printActionNote do for the section-level Process / Print menus. It
  // is gated on `resolved` only, never on the parent's `present`: "the parent entity has no rule" says nothing at
  // all about this child's entity. Record `signals.deduplication` on the CHILD bundle and the instruction is
  // replaced by the real verdict below — an operator who runs the query must have a way to close this row.
  if (opts.isChildPage && opts.ownSignals?.deduplication?.resolved !== true) {
    return [{ kind: "dedup-on-save", item: "on-save duplicate check (child entity)",
      reason: "Child edit page — the answer recorded for the parent describes the PARENT's entity. Run the DuplicatesRule query (IsActive AND UseAtSave, filtered to THIS child's entity) for this page's own entity and record it as signals.deduplication on this child's own bundle; if a rule exists, the on-save check follows the same service rule as the parent's, so state whether it survives the migration." }];
  }
  if (!s.present) return [];
  const named = (x) => (typeof x === "string" ? x : (x?.name || x?.caption) || "");
  // `names` is the CANONICAL key for this signal (SKILL.md + references/classic-to-freedom-mapping.md pin it); `items` is
  // accepted only because the sibling signals use it. `Array.isArray` because a hand-authored single rule is
  // plausibly written as a bare string, and `.map` on a string would abort the whole --plan run.
  const rawRules = s.names || s.items;
  const rules = (Array.isArray(rawRules) ? rawRules : []).map(named).filter(Boolean);
  const ruleList = rules.length ? ` (rule(s): ${rules.join(", ")})` : "";
  // WORDING RULE for these tails: plain prose, NO backticks. `renderConfirmWorklist` escapes the whole `reason`
  // with `esc` (deliberately — it interpolates stand-derived rule names via ${ruleList}), and `esc` maps every
  // backtick to U+02CB, so a backticked identifier here renders as ˋlike thisˋ in the plan. Code identifiers
  // belong in `item`, per the convention comment at designspec.mjs:615-640.
  let tail;
  if (s.serviceConfigured === true) {
    tail = "The stand's deduplication service IS configured, so the platform's Freedom handler is expected to run — VERIFY it on the built page: save a known duplicate and confirm the Potential duplicates found dialog appears (Merge / Save anyway / Edit record).";
  } else if (s.serviceConfigured === false) {
    tail = "The stand's deduplication service is NOT configured (DeduplicationWebApiUrl empty and/or ESDeduplication / BulkESDeduplication off) and the Freedom flow runs only through it, so after this migration the check STOPS HAPPENING — silently, with duplicates saved as if clean. Classic keeps working because its asyncValidate falls back to the rule's SQL procedure. Decide one: configure the deduplication service on the target stand; keep the Classic page for this entity; install the Deduplication Freedom UI enhancements marketplace app; or accept the loss and say so.";
  } else {
    tail = "Record whether the target stand's deduplication service is configured — DeduplicationWebApiUrl populated AND ESDeduplication / BulkESDeduplication enabled — as signals.deduplication.serviceConfigured. The Freedom flow runs only through that service, so without it this check silently stops happening after the migration.";
  }
  return [{ kind: "dedup-on-save", item: "on-save duplicate check", reason: `Classic runs an on-save duplicate check for this entity${ruleList}. ${tail}` }];
}

// kind → category, ORDERED: the first match wins, so the more specific behaviour sits ahead of the more general
// one (a method that opens a query AND builds filters is a query).
// `save` sits BELOW publish / refresh / lookup on purpose, and the rule is stated here because no measurement can
// establish it: saving is what a classic method does *around* its real work (`…; this.save();` closes a handler
// that published a message or reloaded a detail), so the Freedom target follows from that work, not from the save.
// A method whose ONLY kind is `save` still categorises as `save`. Pinned by the `category precedence:` goldens in
// run-mapper.mjs, so reordering this table fails a test instead of passing silently.
const KIND_CATEGORY = [
  ["validator", "validator"], ["esq", "query/filter"], ["filter-build", "filter-build"], ["service", "service-call"],
  ["sys-setting", "sys-setting"], ["refresh", "refresh"],
  ["process-launch", "process-launch"], ["publish", "message-publish"], ["subscribe", "message-subscribe"],
  ["dialog", "dialog"], ["lookup", "lookup"], ["save", "save"], ["feature-toggle", "feature-gate"],
  ["mixin-call", "mixin-call"],
];
// A method's category, from EVIDENCE ONLY: the calls its body makes, then the attributes it writes. Never from the
// method's name — a name-derived category picks a Freedom target nothing in the body supports, and reads exactly
// like a derived one. A body neither test can classify is `unclassified`, whose target is the generic wording.
function categorize(facts) {
  const kinds = new Set(facts?.kinds || []);
  // A pure passthrough declares no behaviour of its own, so it gets no behaviour category.
  if (facts && (facts.callParentOnly || facts.isEmpty)) return "passthrough";
  for (const [kind, cat] of KIND_CATEGORY) if (kinds.has(kind)) return cat;
  // writes attributes but makes no notable call → it sets view-model state, CONFIRMED by the writes
  if (facts?.writesAttrs.length) return "set-values";
  return "unclassified";
}

// ===== LIST PAGE — the second ChangeSet ======================================================================
// The list page is a build artifact on the same footing as the form page: its contents must be POSITIONED ops, not
// prose, because the engine ChangeSet IS the mapping and a concern absent from a ChangeSet is not built.
//
// This builds from the analyzed `section` signals, NEVER through `mapToFreedom`: the section chain is deliberately
// excluded from the effective page merge so a non-parsing section body cannot block the form-page plan.
//
// The op shapes are fixed by what a Freedom list page actually carries: columns are ONE `merge` on `DataTable`
// holding `values.columns[]` (never one insert per column), each quick filter is its own `insert` under
// `LeftFilterContainerInner`, and every column needs a matching `PDS_*` view-model attribute path.
// EXPORTED because the gate must read the built page's columns from the SAME node this ChangeSet writes them to. A
// list page carries more than one node with a `columns` array (a stock page ships `DataTable_Summaries` beside the
// grid), so a page-wide search would accept another node's columns as this deliverable's.
export const LIST_GRID = "DataTable";                // the starter list page's grid — holds `values.columns[]`
const LIST_FILTER_PARENT = "LeftFilterContainerInner"; // where a quick filter is inserted (registry filter bar)
// EXPORTED for the same reason as `LIST_GRID`: the gate must require the control this ChangeSet asks for.
export const LIST_FILTER_TYPE = "crt.QuickFilter";
const LIST_ITEMS_ATTR = "Items";                     // the grid's view-model collection attribute
// `dataValueType` is a platform enum a Freedom column REQUIRES. Map ONLY values confirmed against a built page —
// Text→1, Float→5, DateTime→7, Lookup→10. Any other classic type resolves to null and raises a decision item rather
// than a guessed number: a wrong enum renders the column with the wrong editor, and a plausible guess is the kind of
// defect review cannot catch. Extend this map from evidence, never by inferring the enum's order.
const LIST_DATA_VALUE_TYPE = {
  Text: 1, ShortText: 1, MediumText: 1, LongText: 1, MaxSizeText: 1, RichText: 1, SecureText: 1,
  Float: 5, Float1: 5, Float2: 5, Float3: 5, Float4: 5, Float8: 5,
  DateTime: 7,
  Lookup: 10,
};
// A classic list column may be a display PATH (`Stage.Name`) — Freedom binds the LOOKUP column itself and renders
// its display value, so the path collapses to its root. Reported, never silently rewritten.
function listColumnParts(raw) {
  const name = String(raw || "").trim();
  const root = name.split(".")[0];
  return { name, root, isPath: name !== root && root !== "" };
}
const pdsCode = (root) => `PDS_${root}`;
// ONE grid column spec. `dataValueType` null ⇒ unresolved (see LIST_DATA_VALUE_TYPE) and the caller raises the
// decision item. `id` is deliberately NOT minted here: the platform wants a GUID per column and the engine has no
// stable source for one, so the builder assigns it — stated in the spec rather than filled with a fake.
function listColumnSpec(raw, entityColumns) {
  const { name, root, isPath } = listColumnParts(raw);
  const classicType = entityColumns?.[root]?.type || null;
  const dvt = classicType ? (LIST_DATA_VALUE_TYPE[classicType] ?? null) : null;
  return {
    name, root, isPath, code: pdsCode(root), caption: `#ResourceString(${pdsCode(root)})#`,
    classicType, dataValueType: dvt, ref: entityColumns?.[root]?.ref || null,
  };
}
// Freedom name for a classic quick filter. Deterministic (the same section always yields the same name) and read as
// a filter on its column, matching the built page's `QuickFilterByDate` / `QuickFilterByOwner`.
const FILTER_TYPE_MAP = { DATE: "date", DATETIME: "date", LOOKUP: "lookup", ENUM: "lookup" };
// A Freedom element name must be UNIQUE on the page: two classic filters on ONE column (a period filter and a
// due-week filter on the same date, say) would otherwise both derive `QuickFilterBy<Column>` — two page elements with
// one name, which is an unbuildable diff, a doubled `filterAttributes` entry, and two checklist rows that one built
// element closes. `taken` carries the names already issued, so a collision falls back to the CLASSIC filter name and,
// only if that also collides, to the position.
function listFilterSpec(qf, index, entityColumns, taken = new Set()) {
  const column = qf?.column ? listColumnParts(qf.column).root : null;
  const classicType = (qf?.type || (column ? entityColumns?.[column]?.type : null) || "").toUpperCase();
  const clean = (v) => String(v || "").replace(/[^A-Za-z0-9]/g, "");
  const positional = `Filter${index + 1}`;
  const classic = clean(qf?.name);
  const candidates = [
    `QuickFilterBy${column || classic || positional}`,
    `QuickFilterBy${classic || positional}`,
    `QuickFilterBy${column || classic}${index + 1}`,
  ];
  const name = candidates.find((c) => !taken.has(c)) || `QuickFilterByFilter${index + 1}`;
  taken.add(name);
  return {
    classicName: qf?.name || null,
    name,
    column, classicType: qf?.type || entityColumns?.[column]?.type || null,
    quickFilterType: FILTER_TYPE_MAP[classicType] || null,
    parentName: LIST_FILTER_PARENT, index: index + 1,
  };
}
// The positioned ops. Columns first (one merge), then one insert per filter — the order a builder applies them.
function listViewOps(columns, filters) {
  const ops = [];
  if (columns.length) {
    ops.push({
      operation: "merge", name: LIST_GRID,
      values: { columns: columns.map((c) => ({ code: c.code, caption: c.caption, dataValueType: c.dataValueType })) },
    });
  }
  // A filter op carries the facts the ENGINE can resolve — the element name, where it goes, which column it filters
  // and which control renders it. It is NOT the component's complete config: a real `crt.QuickFilter` also carries
  // nested filter config and a `from` binding, and the component is `compositeOnly` with no published composite
  // recipe, so the builder completes it from `crt.QuickFilter`'s own documentation. That limit is published as
  // `quickFilterConfigCompletedByBuilder` and stated in the spec's build notes — never as a key on the op itself,
  // which a builder may apply verbatim and which a real Freedom diff op would not carry.
  for (const f of filters) {
    ops.push({
      operation: "insert", name: f.name, parentName: f.parentName, propertyName: "items", index: f.index,
      values: { type: LIST_FILTER_TYPE, quickFilterType: f.quickFilterType, filterColumn: f.column, targetAttribute: LIST_ITEMS_ATTR },
    });
  }
  return ops;
}
// The view-model half. Without the `PDS_*` attribute paths the grid columns bind to nothing, so it is not optional
// decoration. `filterAttributes` is a MERGE, and a merge REPLACES the whole array — the entries a starter list page
// already registers (folder tree, predefined filter, tag lookup, search, filter builder) are not knowable here, so
// publish only this ChangeSet's own contribution plus the instruction to re-list the rest. Without that instruction
// search and the folder tree break on the built page, with no error.
function listViewModelOps(columns, filters) {
  const ops = [];
  if (columns.length) {
    const attrs = {};
    for (const c of columns) attrs[c.code] = { modelConfig: { path: `PDS.${c.root}` } };
    ops.push({ operation: "merge", path: ["attributes", LIST_ITEMS_ATTR, "viewModelConfig", "attributes"], values: attrs });
  }
  if (filters.length) {
    // NO engine-only metadata on the op itself — a builder may apply these ops verbatim, and a real Freedom diff op
    // carries no such key. That a merge replaces the array is published as `filterAttributes.mustRelistExisting`
    // (and stated in the spec's build notes), where it is guidance rather than something that ships into a page body.
    ops.push({
      operation: "merge", path: ["attributes", LIST_ITEMS_ATTR, "modelConfig"],
      values: { filterAttributes: filters.map((f) => ({ name: `${f.name}_${LIST_ITEMS_ATTR}`, loadOnChange: true })) },
    });
  }
  return ops;
}
// A ROW ACTION is the fourth list-page surface: a per-row command, usually carrying a visibility/enablement condition
// that must become Freedom state rather than an always-enabled button.
//
// INPUT CONTRACT — `section.rowActions`, one entry per `DataGridActiveRow…` item the section declares:
//   { name, caption?, condition?, package? }
// FED BY THE FOLD: `mapSectionView` reads the `activeRowActions` items off the folded section view
// and `mergeRowActions` unions them with anything the manifest supplied, the fold winning. The manifest arm is kept
// — it is how a row action read by hand off a stand still reaches the plan when no section bundle was collected.
//
// NO OP IS EMITTED. Every other op in this ChangeSet reproduces a shape measured on a built Freedom page; no such
// measurement exists for a row action, and a guessed `values`/`propertyName` would be indistinguishable from a
// resolved one while being unbuildable. So the destination carries the FACTS (name, condition, the grid it belongs to)
// and states that the control and its placement are resolved on-stand. Fill this in from a built page, never by
// inference.
function listRowActionSpec(ra) {
  return {
    name: ra?.name || null,
    caption: ra?.caption || null,
    condition: ra?.condition || null,
    // THE PROPERTY TRAVELS WITH THE METHOD. `sectionDiffRowAction` reads both off the folded item, and this
    // projection is the only thing between it and the design-spec table — dropping them here made every row
    // action render "on `visible`", so an `enabled`-bound action ported as a visibility rule and hid the control
    // instead of greying it. `conditions` rides alongside for the same reason the command bar carries it: the
    // singular pair is the first condition, not the only one.
    conditionProperty: ra?.conditionProperty || null,
    conditions: ra?.conditions || [],
    sourcePackage: ra?.package || null,
    grid: LIST_GRID,
    freedomControl: null,     // unresolved by design — see above
  };
}
// THE CLOSED SET of questions a list page can raise. Exported as the ONE source of these strings because each is
// three things at once: the plan's `[kind]` label, half the `<pageKey>#confirm:<kind>:<item>` evidence id an
// executor reproduces verbatim, and a documented item in `references/page-design-spec.md`, whose "the set is
// closed" claim a reader ACTS on — an undocumented ninth kind reads to them as spurious rather than as a question
// they must answer. A test pins the doc against this object AND rejects a push site that inlines the string instead
// of reading it from here, so the set cannot grow in one place only.
export const LIST_DECISION_KIND = {
  columns: "list-columns",
  columnType: "list-column-type",
  columnPath: "list-column-path",
  filterType: "list-filter-type",
  filterAttributes: "list-filter-attributes",
  commandBar: "list-command-bar",
  rowAction: "list-row-action",
  process: "list-process",
  // the two questions a folded section `diff` raises that no other surface absorbs.
  // `gridConfig`: the element declares configuration keys this engine models on no field. The founding case is the
  // section's `merge DataGrid` carrying `controlColumnName` / `applyControlConfig` / `controlCellClass`, which has
  // no obvious Freedom analog — so it is ASKED, never guessed at and never dropped.
  // `sectionElement`: the section declares an element the list vocabulary has no reading for, or one that resolved
  // to no list region. This is the arm that makes "nothing is silently dropped" true rather than aspirational.
  gridConfig: "list-grid-config",
  sectionElement: "list-section-element",
  // `inheritedAction`: an action a replacing layer of a section base schema adds to every Classic list (a menu item,
  // a button, a changed menu or visibility member). It is not the section's own, so whether the Freedom list carries
  // it is the user's call.
  inheritedAction: "list-inherited-action",
};
export const LIST_DECISION_KINDS = Object.values(LIST_DECISION_KIND);
// THE COLUMN-SET question, own fn so `listNeedsDecision` stays under Sonar CC 15. `null` when the set needs no
// answer. TWO shapes ask it, and the second is where a chain breaks: an EMPTY set was gated, while a FALLBACK
// set — the section declared no columns, so the resolver returned the entity's single display column — was rendered
// as ⚠ prose in the design spec and raised no decision at all. So the question reached the operator while their
// ANSWER had no published id to be recorded against, on exactly the shape this channel exists for.
// A `schema-default` set deliberately asks NOTHING: the Classic section declared those columns, so they already are
// the answer, and gating every parsed list would put an unanswerable row on every migration's queue. A REJECTED
// on-stand read over a chain parse resolves to `schema-default` too, and that was CONSIDERED here rather than
// missed: the parse is real evidence, the rejection is already named as a structure issue with its own remedy, and
// a question whose answer the run already holds is a row an operator cannot usefully answer. It stays silent.
function listColumnsDecision(section, columns) {
  if (!columns.length) {
    return { kind: LIST_DECISION_KIND.columns, item: "no list columns resolved",
      reason: "the Freedom grid would ship empty — confirm the column set the list should show" };
  }
  // The ITEM is a fixed literal, NOT the fallback column's name: it is half the key an operator's recorded answer
  // matches on, and a key that moved with the entity's display column would send a real answer to
  // `resolutionsUnmatched` — an answer reported as belonging to no question is an answer that reaches no builder.
  if (section?.listColumnSource === "entity-default") {
    return { kind: LIST_DECISION_KIND.columns, item: "fallback list column set",
      reason: "the Classic section declares no list columns, so the grid would ship with a single fallback column — confirm the column set the list should show" };
  }
  // A PROFILE-SOURCED SET IS THE ONE THE LIST RENDERS, AND STILL WORTH ONE QUESTION. Classic keeps a
  // section's visible columns as saved grid-profile data, so `source: "profile"` is the most accurate answer the
  // resolver can give and the engine accepts it (rejecting it as malformed would force a re-read with
  // `ignore-profile=true` — the statically declared set, deliberately fewer columns than the list shows). But a
  // profile can be SCOPED, so adopting one silently would migrate whatever scope happened to be read as the
  // section's default for everyone. So: use it, and ask once. Fixed literal `item`, same reason as the fallback
  // branch — it is half the key an operator's recorded answer matches on, so it must not move with the columns.
  if (section?.listColumnSource === "profile") {
    return { kind: LIST_DECISION_KIND.columns, item: "profile-sourced list column set",
      reason: "these columns come from the saved grid PROFILE the Classic list actually renders, not from the section's static declaration — a profile can be scoped, so confirm this is the set every user should get in Freedom" };
  }
  return null;
}
function listColumnTypeDecisions(columns) {
  return columns.filter((x) => x.dataValueType == null).map((c) => ({ kind: LIST_DECISION_KIND.columnType, item: c.name,
    reason: `classic type ${c.classicType || "UNKNOWN"} has no confirmed Freedom \`dataValueType\` — resolve it on-stand, because a guessed enum renders the column with the wrong editor` }));
}
function listColumnPathDecisions(columns) {
  return columns.filter((x) => x.isPath).map((c) => ({ kind: LIST_DECISION_KIND.columnPath, item: c.name,
    reason: `a display path, bound as the lookup column \`${c.root}\` — confirm the list should show that lookup's display value` }));
}
function listFilterTypeDecisions(filters) {
  return filters.filter((x) => x.quickFilterType == null).map((f) => ({ kind: LIST_DECISION_KIND.filterType, item: f.classicName || f.name,
    reason: `classic filter type ${f.classicType || "UNKNOWN"} maps to no known \`quickFilterType\` — resolve which Freedom control renders it` }));
}
// The `filterAttributes` merge REPLACES the whole array, so every entry the starter list page already registers has
// to be re-listed alongside this ChangeSet's contribution. That is an on-stand query with a recordable answer (read
// the starter page's `Items` model config), which is what makes it a ⚠ Confirm item rather than a note: an entry
// omitted here disables search, the folder tree or the filter builder with no error anywhere.
function listFilterAttributesDecision(filters) {
  if (!filters.length) return null;
  // The ITEM is the thing, kept SHORT and stable: it is half the evidence id an executor must reproduce
  // verbatim to file its answer, so a sentence full of backticks and separators there is a hostile key.
  return { kind: LIST_DECISION_KIND.filterAttributes, item: `${LIST_ITEMS_ATTR}.filterAttributes`,
    reason: `re-list every entry the starter list page already registers alongside this ChangeSet's contribution (${filters.map((f) => "`" + f.name + "_" + LIST_ITEMS_ATTR + "`").join(" · ")}) — a \`merge\` REPLACES the array, so read the starter page's \`${LIST_ITEMS_ATTR}\` model config and record every entry it already registers (a stock page carries the folder-tree, predefined-filter, tag-lookup, search and filter-builder attributes); any entry missing from the merged array is silently disabled on the built page` };
}
// Two further ways the command bar can be short, each stated as what it is. `unresolved` = the method is defined
// nowhere in the chain. `notFollowed` = it was seen and deliberately not read (one hop, depth cap), so
// claiming nobody defines it would be false.
const tickName = (n) => (/^\w+$/.test(n) ? "`" + n + "`" : n);
function commandBarGapClause(names, why) {
  if (!names.length) return "";
  const behind = names.length > 1 ? "them" : "it";
  return `; and ${names.map(tickName).join(" · ")} ${why}, so the items behind ${behind} are NOT in the list above`;
}
// ONE item, whatever the action count: the gap is in the SOURCE, not in any single action. A section whose buttons
// are declared only in its view `diff` yields no actions at all, and that is the case that must not pass silently.
// The folded MENU ITEMS that carry a condition of their OWN, named with the button they hang under. A menu item's
// `visible`/`enabled` binding is a behaviour rule exactly like a button's, and the worklist listed only the
// buttons — so an item Classic enables on a selection reached the operator as an unconditional entry.
function menuItemConditionClause(actions) {
  const named = [];
  for (const a of actions) {
    for (const m of a.menuItems || []) {
      if (!(m.conditions || []).length) continue;
      named.push(`\`${m.caption || m.name}\` (under \`${a.name}\`): `
        + m.conditions.map((c) => `\`${c.method}\` on \`${c.property}\``).join(" · "));
    }
  }
  if (!named.length) return "";
  return `; menu item(s) carrying their own condition — ${named.join(" ; ")} — must become Freedom state too, not an always-enabled entry`;
}
function listCommandBarDecision(section, actions) {
  if (!section) return null;
  const found = actions.length ? actions.map((a) => a.name).join(", ") : "none declared through `getSectionActions()`";
  const helperGap = commandBarGapClause(section.sectionActionUnresolved || [], "which no layer in this chain defines")
    + commandBarGapClause(section.sectionActionNotFollowed || [], "which this parse saw but did not read");
  return { kind: LIST_DECISION_KIND.commandBar, item: `command-bar buttons: ${found}`,
    reason: `read from BOTH classic surfaces — the \`getSectionActions()\` menu and the buttons the section inserts through its own view \`diff\` (each row's Source cell says which)${helperGap}${menuItemConditionClause(actions)} — confirm the set against the Classic section on-stand, and where each button belongs on the Freedom command bar` };
}
function listRowActionDecisions(rowActions) {
  return rowActions.map((ra) => {
    // Every resolved condition is named, not only the first: an item binding one method to `visible` and another
    // to `enabled` would otherwise reach the worklist as a visibility question alone, and the dropped `enabled`
    // rule is exactly the behaviour change this reason exists to prevent. The singular pair is the fallback.
    let pairs = null;
    if (ra.conditions?.length) {
      pairs = ra.conditions.map((c) => `\`${c.method}\` on \`${c.property || "visible"}\``).join(" · ");
    } else if (ra.condition) {
      pairs = `\`${ra.condition}\` on \`${ra.conditionProperty || "visible"}\``;
    }
    const cond = pairs ? `its condition(s) (${pairs}) must become Freedom state, not an always-enabled action` : "confirm whether it is conditionally enabled in Classic — an always-enabled port is a behaviour change";
    return { kind: LIST_DECISION_KIND.rowAction, item: `row action: ${ra.name || "unnamed"}`,
      reason: `${cond}; the Freedom row-action control and its placement on \`${ra.grid}\` are NOT resolved here — read them off a built page before building` };
  });
}
// one row per ELEMENT, listing its keys, not one row per key. Measured reason: the real
// `OpportunitySectionV2` grid declares twenty such keys, and twenty rows would bury the two that carry a real
// question (`controlColumnName`, `applyControlConfig`) under eighteen restatements of base grid wiring. The
// element name is the stable half of the evidence id, so it is the `item`; the keys live in the reason.
function listGridConfigDecisions(section) {
  return (section?.sectionView?.gridConfig || []).map((g) => ({ kind: LIST_DECISION_KIND.gridConfig, item: `element config: ${g.name}`,
    // The grid clause is appended only for the GRID, because it is about the grid: appending it to a button's
    // `menu` key produced a reason that explained cell rendering to a reader looking at a dropdown.
    reason: `\`${g.name}\`${g.package ? " (from `" + g.package + "`)" : ""} declares ${g.props.length} configuration key(s) this engine models on no field: ${g.props.map((k) => "`" + k + "`").join(" · ")}. They were read off the section's own \`diff\` and are carried here rather than dropped — decide per key whether the Freedom list page already provides the behaviour itself, or whether it needs an explicit equivalent.${g.region === LIST_REGION.GRID ? " On the grid, `controlColumnName` and its `applyControlConfig`/`controlCellClass` companions render a control INSIDE a cell, which has no obvious Freedom analog — resolve that one on-stand." : ""}` }));
}
// A section-declared element the list vocabulary cannot read. Named with its KIND, because the remedy differs:
// an unmapped kind is a gap in this engine's table, an unresolved region usually means the section seed is
// missing so the element's ancestry runs off the folded tree.
function listSectionElementDecisions(section) {
  return (section?.sectionView?.openItems || []).map((e) => {
    const where = e.region === LIST_REGION.UNRESOLVED
      ? "its ancestry reaches no recognised list container, which usually means the section's own template seed (`section.seed`) was not supplied"
      : `it sits on the ${e.region} surface`;
    const captioned = e.caption ? ` Its caption is \`${e.caption}\`, which has to reach the Freedom list surface somehow — carry it, or record that it is dropped on purpose.` : "";
    const cond = e.conditions?.length
      ? ` It carries ${e.conditions.map((c) => "`" + c.method + "` on `" + c.property + "`").join(" and ")} — that condition must survive the port.`
      : "";
    return { kind: LIST_DECISION_KIND.sectionElement, item: `section element: ${e.name}`,
      reason: `the section declares this element in its own \`diff\` (kind: ${e.kind}${e.package ? ", from `" + e.package + "`" : ""}) and the list vocabulary has no reading for it — ${where}. Decide its Freedom equivalent on-stand; it is published here so it is not silently dropped, which is what happens to a section-declared element nobody publishes.${captioned}${cond}` };
  });
}
function listProcessDecision(section) {
  if (!section?.processLaunch) return null;
  return { kind: LIST_DECISION_KIND.process, item: `section process: ${(section.processNames || []).join(", ") || "unnamed"}`,
    reason: "the Classic section launches it — wire it as a list-page run-process action" };
}
// The ⚠ items a list page raises on its own — each one a question the operator answers, not a gap to paper over.
// Each entry is `{ kind, item, reason }` — the shape the shared ⚠ Confirm renderer takes, so a list-page decision is
// presented and gated exactly like a form-page one. `item` names the thing; `reason` says what to resolve and why.
// One question per replacing layer that changes what the user sees: one package, one decision, whatever the number
// of its actions. `item` names the package and the schema it replaces.
export const inheritedActionItem = (layer) => `${layer.package || "?"} · ${layer.schema}`;
export const INHERITED_ACTION_KIND = Object.freeze({ menuItem: "menu item", button: "button", changed: "changed element", member: "menu or visibility member" });
const INHERITED_ACTION_VERB = {
  [INHERITED_ACTION_KIND.menuItem]: "adds the menu item",
  [INHERITED_ACTION_KIND.button]: "inserts the button",
  [INHERITED_ACTION_KIND.changed]: "changes the element",
  [INHERITED_ACTION_KIND.member]: "overrides",
};
const inheritedActionText = (a) => `${INHERITED_ACTION_VERB[a.kind] || "changes"} \`${a.caption || a.name}\``
  + (a.condition ? ` (enabled by \`${a.condition}\`)` : "");
const INHERITED_ACTION_DECIDE = " Decide: build the same on the Freedom list, rely on the Freedom list's standard behaviour, or Won't do";
function inheritedActionReason(layer) {
  if (layer.unread) {
    return `the package ${layer.package || "?"} replaces ${layer.schema} for every Classic list, this one included, and its layer could not be read (${layer.unread}), so what it adds or changes is unknown.`
      + " Read that layer on the stand and say what it does on the list." + INHERITED_ACTION_DECIDE;
  }
  return `the package ${layer.package || "?"} replaces ${layer.schema} for every Classic list, this one included: it ${layer.actions.map(inheritedActionText).join("; ")}.`
    + INHERITED_ACTION_DECIDE;
}
function listInheritedActionDecisions(section) {
  return (section?.inheritedActions || []).filter((layer) => layer.actions.length || layer.unread).map((layer) => ({
    kind: LIST_DECISION_KIND.inheritedAction, item: inheritedActionItem(layer), reason: inheritedActionReason(layer) }));
}
function listNeedsDecision(section, columns, filters, actions, rowActions = []) {
  const columnSet = listColumnsDecision(section, columns);
  const filterAttrs = listFilterAttributesDecision(filters);
  const commandBar = listCommandBarDecision(section, actions);
  const process = listProcessDecision(section);
  return [
    ...(columnSet ? [columnSet] : []),
    ...listColumnTypeDecisions(columns),
    ...listColumnPathDecisions(columns),
    ...listFilterTypeDecisions(filters),
    ...(filterAttrs ? [filterAttrs] : []),
    ...(commandBar ? [commandBar] : []),
    ...listRowActionDecisions(rowActions),
    ...listGridConfigDecisions(section),
    ...listSectionElementDecisions(section),
    ...(process ? [process] : []),
    ...listInheritedActionDecisions(section),
  ];
}
// The section methods the list analyzer READS — their effect is already in the positioned list ops, so a row for
// one records work that is done, never a second build. Keep in step with what `mapSectionView` and the section
// analyzer actually consume: a method that stops being read here must stop being marked.
export const SECTION_VIEW_METHODS = new Set(["getGridDataColumns", "initFixedFiltersConfig", "getSectionActions",
  "getAddRecordMiniPage"]);
// ---- THE SECTION VIEW -------------------------------------------------------------------------
//
// Everything a section declares in its OWN `diff`, read off the folded section view and handed to
// `buildListChangeSet`. Before this, the section `diff` was an unread field: every fact the plan carried about a
// Classic list came from method bodies (`getGridDataColumns`, `initFixedFiltersConfig`, `getSectionActions`,
// `getAddRecordMiniPage`), so an element the section INSERTED — a command-bar button, a `DataGridActiveRow…` row
// action — reached nothing at all. Measured on two real bundles read from a stand: `OpportunitySectionV2` alone
// declares eight such elements, all of which would otherwise be dropped without a trace.
//
// NOT `mapToFreedom`. That function maps a RECORD page, and the difference is not cosmetic: fed this same bundle
// it emits one op and puts it in `SideAreaProfileContainer`, a record-page region. `buildListChangeSet` stays the
// single producer of the list deliverable and this function feeds it facts — the isolation the list path has
// always had (a section body that will not parse must never block the form-page plan) is preserved because
// nothing here can throw into the form path.

// Presentation-only `values` keys. They reach `unmodelledProps` like any other unmodelled key, and they are the
// one family deliberately NOT raised as a question: they are CSS hooks with no behaviour and no Freedom analog,
// and a Freedom page styles itself. Measured need — on the real Opportunity bundle these four accounted for most
// of the unmodelled keys on the command-bar buttons, and a worklist that asks about `style` next to
// `controlColumnName` teaches the reader to skim past both.
const LIST_PRESENTATION_PROPS = new Set(["className", "classes", "style", "tag"]);

// The condition a classic element carries, WITH the property it binds. AC: an `enabled` condition ported as a
// visibility rule (or dropped) is a behaviour change, so the property travels with the method name and is never
// flattened into one "condition" field. Both may be present — `SagRequestCombinedSectionButton` on the real
// Opportunity section binds `getSARequestButtonVisible` to `visible` AND `IsSARequestButtonEnabled` to `enabled`.
// `visible` is listed first so a single-condition reader sees the more common one; both are always published.
function listConditionsOf(item) {
  const out = [];
  for (const property of ["visible", "enabled"]) {
    const method = item?.handlers?.[property];
    if (typeof method === "string" && method.trim()) out.push({ property, method: method.trim() });
  }
  return out;
}

// The keys this element declares that the engine models nowhere and that are worth a question — see
// `LIST_PRESENTATION_PROPS` for the family that is not. `activeRowActions` is excluded too: it is the slot the
// grid's row actions are inserted under, and this surface reads those row actions as `rowActions`, so the plan
// already answers it and it is not a question. Sorted by the projection already.
const listOpenProps = (item) => (item.unmodelledProps || [])
  .filter((k) => !LIST_PRESENTATION_PROPS.has(k) && k !== LIST_ROW_ACTIONS_PROPERTY);

// Which list surface an element sits on. The item's OWN identity is checked BEFORE its ancestry, because the two
// elements that matter most answer for themselves: the grid IS an anchor (climbing from it would reach
// `DataGridContainer` and resolve nothing), and a row action is identified by the `propertyName` it was inserted
// under (`activeRowActions`), not by where its parent lives. Only then does the walk climb, and it stops at the
// first recognised container — the same shape `resolveOwner` uses for a form page, with list anchors instead of
// profile ones. `hops` is bounded exactly as `resolveOwner` bounds it: a malformed chain must not spin.
function listRegionOf(item, index) {
  if (item.propertyName === LIST_ROW_ACTIONS_PROPERTY) return LIST_REGION.ROW_ACTIONS;
  // The own-name heuristic matches on `includes("Filter")` / `includes("ActionButtons")`, which is a CONTAINER
  // naming convention — applying it to a leaf made `ApplyFilterButton`, a plain button under a command-bar
  // container, resolve its own region to `filter-bar`, miss the command-bar arm and land in `openItems`. A leaf
  // answers for itself only when its ancestry cannot: nothing to climb.
  const answersForItself = item.itemType === VIEW_ITEM_TYPE.CONTAINER
    || item.itemType === VIEW_ITEM_TYPE.GRID
    || !item.parent;
  const own = answersForItself ? listRegionForContainer(item.name) : null;
  if (own) return own;
  let parentName = item.parent, hops = 0;
  while (parentName && hops++ < 32) {
    const region = listRegionForContainer(parentName);
    if (region) return region;
    const parent = index.get(parentName);
    if (!parent) return LIST_REGION.UNRESOLVED;   // ancestry runs off the tree — a missing section seed
    if (parent.propertyName === LIST_ROW_ACTIONS_PROPERTY) return LIST_REGION.ROW_ACTIONS;
    parentName = parent.parent;
  }
  return LIST_REGION.UNRESOLVED;
}

// SECTION-DECLARED, or inherited chrome? The evidence rule `mapWidgets` already applies on the form page:
// `templateOwned` says the DEFINING insert came from the seed, `schemaTouched` says a client layer reconfigured
// it. An element is this section's business when it defined it OR changed it; an untouched base element is the
// list chrome every Classic section has, which the Freedom list page provides itself.
const isSectionDeclared = (i) => !i.templateOwned || i.schemaTouched;

// One command-bar button, as the facts a builder needs and nothing it does not. No `crt.*` type: where a
// list-page button belongs on the Freedom command bar has not been measured, and the command-bar table says so
// per row. `source` names the classic surface it came from, so a diff-declared button and a `getSectionActions`
// item stay tellable apart in the plan.
function sectionDiffAction(item, menuItems = []) {
  return {
    name: item.name,
    // `resourceKey` for the same reason the `getSectionActions` surface applies it: it strips the
    // `Resources.Strings.` prefix a classic binding carries. Without it the plan showed `NewOrderCaption` for a
    // menu-derived action and `Resources.Strings.NewOrderCaption` for a diff-derived one — two spellings of the
    // same fact in one table, and two different strings for a reader (or a gate) to match on. A caption bound to a
    // METHOD rather than a resource (`getButtonCaption`, which the real Opportunity buttons use) passes through
    // unchanged, which is correct: it is a dynamic caption, and naming the method is the honest answer.
    caption: item.caption ? resourceKey(item.caption) : null,
    conditions: listConditionsOf(item),
    parent: item.parent || null,
    order: item.order ?? null,
    package: declaringPackageOf(item),
    openProps: listOpenProps(item),
    // A STATIC literal, not a bound condition. `handlerBindings` only sees methods and `unmodelledValueKeys`
    // excludes these two, so a `visible: false` button reached the ChangeSet indistinguishable from an
    // always-visible one — and the built Freedom list then showed a control Classic hides by default.
    staticVisible: item.visible === false ? false : null,
    staticEnabled: item.enabled === false ? false : null,
    // The button's own MENU / MENU_ITEM descendants, folded exactly as the form path folds them. Empty for a
    // button with no menu; the LIST_ROWS notes promise this fold, so it has to exist on this path too.
    menuItems,
    source: "sectionDiff",
  };
}

// MENU / MENU_ITEM descendants of one command-bar button, folded into a single array. Recursive, because classic
// nests the items under an intermediate MENU as often as directly under the button. Every name it walks is
// recorded in `claimed`, so the caller can tell a folded menu from one that belongs to no button — the latter is
// still a named open item rather than a silent drop.
function listMenuEntriesOf(owner, childrenByParent, claimed) {
  const out = [];
  for (const child of (childrenByParent.get(owner.name) || [])) {
    if (child.itemType === VIEW_ITEM_TYPE.MENU) {
      claimed.add(child.name);
      out.push(...listMenuEntriesOf(child, childrenByParent, claimed));
      continue;
    }
    if (child.itemType === VIEW_ITEM_TYPE.MENU_SEPARATOR) { claimed.add(child.name); continue; }
    if (child.itemType !== VIEW_ITEM_TYPE.MENU_ITEM) continue;
    claimed.add(child.name);
    out.push({
      name: child.name,
      caption: child.caption ? resourceKey(child.caption) : null,
      // The classic click stays IMPERATIVE and is named, not ported: dropping it was how `onBulkAssign` and
      // `onBulkExport` vanished with the menu that carried them.
      classicHandler: child.handlers?.click || null,
      conditions: listConditionsOf(child),
      order: child.order ?? null,
      package: declaringPackageOf(child),
    });
  }
  return out;
}

// One row action. Same shape the manifest-supplied `section.rowActions` entries carry (`mergeRowActions` unions
// the two), plus the condition PROPERTY and the package. `itemType` is deliberately not consulted: a real
// `DataGridActiveRow…` op carries no `itemType` at all — all four on the real Opportunity section do not — so
// keying this surface on the kind would find none of them. The `propertyName` is what identifies it.
function sectionDiffRowAction(item) {
  const conditions = listConditionsOf(item);
  return {
    name: item.name,
    caption: item.caption ? resourceKey(item.caption) : null, // same normalization as the command bar above
    // `condition` (singular) is the field `listRowActionSpec` and the design-spec table already render; the full
    // set rides alongside it so the property a condition binds is never lost on the way through.
    condition: conditions[0]?.method || null,
    conditionProperty: conditions[0]?.property || null,
    conditions,
    package: declaringPackageOf(item),
    source: "sectionDiff",
  };
}

// THE SECTION VIEW MAP. Returns `null` when there is no folded section, so every consumer has ONE thing to test.
//   commandBarActions — buttons the section declares above the list
//   rowActions        — `activeRowActions` items on the grid
//   gridConfig        — per element, the declared keys the engine models nowhere (the `controlColumnName` family)
//   openItems         — section-declared elements the list vocabulary has no reading for, named rather than dropped
//   counts            — how much of the folded tree was section-declared vs inherited chrome
// Groups the folded items under their declaring parent, in declared order. Own fn so `mapSectionView` stays under
// Sonar CC 15; the ordering matters because a menu's items must reach its button in the order Classic declared them.
function indexChildrenByParent(items) {
  const childrenByParent = new Map();
  for (const i of [...items].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
    if (!i.parent) continue;
    if (!childrenByParent.has(i.parent)) childrenByParent.set(i.parent, []);
    childrenByParent.get(i.parent).push(i);
  }
  return childrenByParent;
}
// The package that DECLARES a section element: the first client layer that defined or touched it (the fold's
// `declaringPackage`), not a later layer that only hides or restyles it — so it is not the tail of `provenance`.
// Example: Opportunity's `CreateOrderFromOpportunityButton` is declared by `OrderInSales`, which inserts it and
// owns its click handler, not by `WorkSalesBase`, which only hides it. The full chain stays on the item's
// `provenance` for a reader who needs every layer.
function declaringPackageOf(item) {
  return item.declaringPackage || null;
}
// A standalone LABEL is author-written copy; the LIST_ROWS row says it is carried WITH its caption, so it is
// carried, not disclosed as "the list vocabulary has no reading for it" — which was false while the row existed.
function sectionViewLabel(item, region) {
  return { name: item.name, region,
    caption: item.caption ? resourceKey(item.caption) : null,
    conditions: listConditionsOf(item),
    package: declaringPackageOf(item) };
}
// The grid itself and the containers are already owned by the list surface or are layout, so they are accounted for
// and silent. `OWNER.FOLDED` is deliberately NOT in this list: including it is what drops a
// section-declared MENU / MENU_ITEM to no surface at all: the fold it named did not exist on the list path. The fold
// exists now, and what it claimed is skipped by the caller — so reaching here means nothing folded this element.
function isAccountedForOnListSurface(region, row) {
  return region === LIST_REGION.GRID || row?.ownedBy === OWNER.CONTAINER || row?.ownedBy === OWNER.CHROME;
}
// An element the list vocabulary has NO row for, named rather than dropped — the arm that makes "nothing is
// silently dropped" true.
function sectionViewOpenItem(item, region, caption = null) {
  return { name: item.name, region,
    kind: itemKindName(item) || (item.itemType == null ? "no itemType declared" : `itemType ${item.itemType}`),
    caption,
    conditions: listConditionsOf(item),
    package: declaringPackageOf(item) };
}
export function mapSectionView(sectionEff) {
  if (!sectionEff) return null;
  const items = sectionEff.items || [];
  const index = new Map(items.map((i) => [i.name, i]));
  const childrenByParent = indexChildrenByParent(items);
  // Names a command-bar button folded into its own `menuItems`. Anything MENU-shaped that is NOT in here belongs
  // to no button on this surface and becomes a named open item — that is what makes "nothing is silently dropped"
  // true for the menu family, which a blanket `OWNER.FOLDED` skip swallows.
  const foldedIntoMenus = new Set();
  const out = { commandBarActions: [], rowActions: [], gridConfig: [], openItems: [],
    counts: { items: items.length, sectionDeclared: 0, chrome: 0 } };
  for (const item of items) {
    if (!isSectionDeclared(item)) { out.counts.chrome++; continue; }
    out.counts.sectionDeclared++;
    foldSectionItem(item, { out, index, childrenByParent, foldedIntoMenus });
  }
  // The fold is claimed in a pass of its OWN, after the loop, not by a `continue` inside it.
  // `foldedIntoMenus` is filled as the loop runs, so a MENU / MENU_ITEM declared BEFORE its owning button reached
  // the in-loop guard with the set still empty: it landed in `openItems` and was folded into the button's
  // `menuItems` a few iterations later, so the same section body produced two different worklists depending on the
  // order its `diff` array happens to be written in — and `items` order is replay order, not `index` order.
  // Filtering afterwards is order-independent by construction.
  out.openItems = out.openItems.filter((e) => !foldedIntoMenus.has(e.name));
  return out;
}
// Unmodelled configuration is reported per ELEMENT, not per key: the real Opportunity grid declares eighteen such
// keys and one row naming all of them is answerable, while eighteen rows are a wall. It is reported for any list
// element that carries some, not only the grid — `controlColumnName` is the case the ticket names, not the only
// case there is. Called from each routing arm rather than before them, so an arm can drop a key it just MODELLED.
function pushGridConfig(out, item, region, props) {
  if (!props.length) return;
  out.gridConfig.push({ name: item.name, region, props, package: declaringPackageOf(item) });
}
// One section-declared element, routed to the surface that can read it. Extracted from `mapSectionView`'s loop so
// each arm stands on its own: the loop was over the cognitive-complexity bound with the label arm added, and the
// routing rules are the part a reader actually needs to follow.
function foldSectionItem(item, { out, index, childrenByParent, foldedIntoMenus }) {
  const region = listRegionOf(item, index);
  const openProps = listOpenProps(item);
  if (region === LIST_REGION.ROW_ACTIONS) { pushGridConfig(out, item, region, openProps); out.rowActions.push(sectionDiffRowAction(item)); return; }
  if (region === LIST_REGION.COMMAND_BAR && item.itemType === VIEW_ITEM_TYPE.BUTTON) {
    const menuItems = listMenuEntriesOf(item, childrenByParent, foldedIntoMenus);
    // `menu` is raised as an open item only when the fold read NOTHING out of it. A classic command-bar button
    // declares its dropdown as `"menu":{"items":[…]}`, and `menu` is in none of the REMOVABLE_ITEM_PROPS families,
    // so every menu-bearing button was reported as declaring a configuration key "this engine models on no field"
    // — while the very same run folded that menu into `menuItems` and printed it in the Menu position cell. One
    // element both mapped and re-disclosed as an unmapped-config question about the same key is the ⚠ noise the
    // per-element grouping exists to avoid.
    pushGridConfig(out, item, region, menuItems.length ? openProps.filter((k) => k !== "menu") : openProps);
    out.commandBarActions.push(sectionDiffAction(item, menuItems));
    return;
  }
  pushGridConfig(out, item, region, openProps);
  if (item.itemType === VIEW_ITEM_TYPE.LABEL) {
    out.labels ??= [];
    out.labels.push(sectionViewLabel(item, region));
    // AND an open item, with its caption. `labels` is a structured field with no reader in
    // `designspec.mjs`, `migrate.mjs` or any decision list, so a section-declared LABEL was computed and then
    // discarded — the same "silently dropped" failure the MENU fold was raised for, arriving on another element
    // kind. The field stays for a structured consumer; the open item is what puts the label on the ⚠ worklist.
    out.openItems.push(sectionViewOpenItem(item, region, item.caption ? resourceKey(item.caption) : null));
    return;
  }
  if (isAccountedForOnListSurface(region, listRowForItemType(item.itemType))) return;
  out.openItems.push(sectionViewOpenItem(item, region));
}
// THE LIST-PAGE CHANGESET. `null` when the run has no section at all (a mini/child page migration): a list page
// that does not exist must not appear as a build deliverable.
// `sectionCode` is the SECTION schema mapped like a page body. Folded in here so the list page has ONE ChangeSet,
// the way the form page does: reading `handlerStubs` must not depend on which page kind is in hand.
export function buildListChangeSet({ entity, section, entityColumns, sectionCode } = {}) {
  if (!section) return null;
  // `"?"` is the schema parser's stub for "the merged chain named no entity" — a name, not an entity. It must not
  // reach an op: `entitySchemaName: "?"` reads as configured and binds the grid's data source to a schema that does
  // not exist, which is worse than emitting no op at all. So a stub is absent, exactly as `undefined` is.
  const boundEntity = entity && entity !== "?" ? entity : null;
  const columns = (section.listColumns || []).map((c) => listColumnSpec(c, entityColumns));
  const takenFilterNames = new Set();
  const filters = (section.quickFilters || []).map((qf, i) => listFilterSpec(qf, i, entityColumns, takenFilterNames));
  // Actions arrive from the chain fold carrying their metadata; `source` names the classic surface they came from.
  // No string tolerance here on purpose: `mergeSectionActions` drops a nameless entry, so a bare string cannot
  // reach this function through the only caller that builds `section` — a fallback for it would be unreachable
  // code that no test could exercise through the pipeline.
  // `source` names the classic surface each action came from. It is READ off the entry when it carries one — a
  // diff-declared button arrives tagged `sectionDiff` — and defaults to `getSectionActions` for the method-body
  // surface, which is the only source that existed when this line was written. Overwriting it unconditionally
  // would have relabelled every folded button as an imperative menu item in the plan.
  const actions = (section.sectionActions || []).map((a) => ({ ...a, source: a.source || "getSectionActions" }));
  const rowActions = (section.rowActions || []).map(listRowActionSpec);
  return {
    entity: boundEntity,
    columns, quickFilters: filters, commandBarActions: actions, rowActions,
    inheritedActions: section.inheritedActions || [],
    listViewConfigDiff: listViewOps(columns, filters),
    listViewModelConfigDiff: listViewModelOps(columns, filters),
    listModelConfigDiff: boundEntity ? [{ operation: "merge", path: ["dataSources", "PDS", "config"], values: { entitySchemaName: boundEntity } }] : [],
    // The five entries a starter list page already registers are NOT knowable here — see `listViewModelOps`.
    filterAttributes: {
      contributed: filters.map((f) => `${f.name}_${LIST_ITEMS_ATTR}`),
      mustRelistExisting: filters.length > 0,
    },
    columnIdsAssignedByBuilder: columns.length > 0,
    // The two places this ChangeSet is deliberately PARTIAL, published so a build agent cannot mistake it for a
    // finished page body: a grid column still needs its GUID `id` (above), and a quick-filter op carries placement
    // facts only — the component's own nested config comes from `crt.QuickFilter`'s documentation.
    quickFilterConfigCompletedByBuilder: filters.length > 0,
    // The section's own methods and member rows, folded beside the list page's own decisions. The caller hands
    // these already marked and filtered — see `sectionCodeForList`.
    handlerStubs: sectionCode?.handlerStubs || [],
    needsDecision: [
      ...listNeedsDecision(section, columns, filters, actions, rowActions),
      ...(sectionCode?.needsDecision || []),
    ],
  };
}
