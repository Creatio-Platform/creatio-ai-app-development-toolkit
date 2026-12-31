// THE SHARED MAPPING TABLE — one home for "this classic element becomes that Freedom target".
//
// Before this module the same knowledge lived in five places: `ITEM_ROLE` (the itemType dispatch),
// `FEATURE_CATALOG`, `WIDGET_BY_MODULE` / `WIDGET_BY_CONTAINER`, `PROFILE_CARD_BY_ENTITY` and
// `KNOWN_ACTION_ITEMS` in mapper.mjs, plus `FEATURE_TYPE` in designspec.mjs (which the `--verify` gate reads)
// and the prose classification rows of `references/classic-to-freedom-mapping.md`. Two homes for one mapping
// is how `crt.CommunicationOptions` came to be asserted in one file and gated in another.
//
// ROW SHAPE
//   {
//     match:   { by, ...key }        — WHAT this row recognises (see MATCH below)
//     role:    ROLE.*               — engine-coverage disposition, the `ITEM_ROLE` semantics unchanged
//     tier:    TIER.*               — what happens to a recognised kind (the one test, see TIER)
//     ownedBy: OWNER.*              — which builder emits it (or that nobody does)
//     target:  { componentType, propMap, slot, events? } | null
//     verify:  { componentType } | null  — what a BUILT page must carry for this row to read ✅ in `--verify`
//     uiShape: "component" | "list" | null — how it RENDERS, for the design-spec Layout table
//     notes:   string | null
//     meta:    row-kind-specific extras (a standard feature's own name, the package a profile card needs, …)
//   }
//
// `target.events` names the component OUTPUTS the emission wires (a button's `clicked`), kept apart from
// `propMap` because an output is validated against the registry's `outputs`, not its `inputs` — putting
// `clicked` in `propMap` would make the CI check look for an input that does not exist on any version.
//
// `target` is null on every row whose Freedom element is not a fixed component type: a FIELD's control follows
// its entity column's data type, a CONTAINER's target follows its structural role, and a TIER.DECISION row
// names no target ON PURPOSE — asserting one there would pre-empt the decision the row exists to raise.
import { VIEW_ITEM_TYPE } from "./engine.mjs";

// WHAT a row keys on. The ticket's row shape keyed on `itemType` alone; the catalogs this table absorbs key on
// four other things, and dropping any of them loses a live path — `matchFeature`'s suffix match is what turns
// `ApplicantEmailDetailV2` into the Emails feature, and the two entity fallbacks are what recognise a `*File`
// detail and `ContactCommunication`.
export const MATCH = {
  ITEM_TYPE: "itemType",            // the kind the schema stated (ViewGeneratorV2's own switch)
  SCHEMA_EXACT: "schemaNameExact",  // a detail/profile schema by its exact name
  SCHEMA_SUFFIX: "schemaNameSuffix",// ...or by an entity-prefixed variant of it (ApplicantEmailDetailV2)
  ENTITY: "entity",                 // the entity behind the element (a *File detail, ContactCommunication)
  MODULE_KEY: "moduleKey",          // a classic module by key / moduleName / schemaName
  CONTAINER_NAME: "containerName",  // a classic container by name
  PROFILE_ENTITY: "profileEntity",  // the PROFILED entity of an embedded profile card (distinct from ENTITY)
  ELEMENT_NAME: "elementName",      // a classic element by its own name (the standard card actions)
};

// THE ONE TEST, exactly as the proposal states it: is the Freedom target's required config fully derivable
// from the classic config?
//   A — fully automatic: the element emits, nothing is left for a human.
//   B — view automatic, behavior stubbed: the element emits; its imperative wiring (already captured in
//       `item.handlers`) becomes a handler stub on the existing imperative-logic worklist.
//   C — typed decision: no derivable target. The row carries evidence and candidates, never a fabricated type.
// Decoration is tier A: there is nothing to emit AND nothing to decide (the ledger records it as `chrome`).
export const TIER = { AUTO: "A", VIEW_ONLY: "B", DECISION: "C" };

// WHO emits the Freedom artifact. A row is not self-executing: most kinds are already built by a dedicated
// builder, and the table records which one rather than duplicating its logic.
export const OWNER = {
  FIELD: "field-builder",
  FOLDED: "folded-into-owner", // nothing of its own is emitted; it contributes props to the element that owns it
  CONTAINER: "container-builder",
  DETAIL: "detail-builder",
  WIDGET: "widget-builder",
  TABLE: "table",       // emitted straight from this row's `target` (the first-wave kinds)
  CHROME: "chrome",     // deliberately nothing — pure decoration, recorded in the member ledger
  DECISION: "decision", // nothing is emitted; the element surfaces as a typed ⚠
};

// Engine-coverage disposition. Carried over from `ITEM_ROLE` with the same five values and the same meanings,
// because the drop sweep (`mapUnmappedDrop`) and the member ledger both branch on it:
//  • `field`      — a data-bound control; the field builder owns it (Classic's own default).
//  • `structural` — layout the container builder rebuilds (grids, tab panels, groups, details).
//  • `container`  — a layout box that is structural ONLY when its subtree produced Freedom elements. A container
//                   whose whole subtree mapped to nothing is real UI and must still surface.
//  • `decoration` — UI furniture that carries no migration answer. Recorded in the member ledger as `chrome`.
//  • `unmapped`   — no Freedom element is emitted for the kind; the element gets a TYPED ⚠ naming its kind.
//  • `mapped`     — the shared table emits a Freedom element (or a slot of one) for the kind itself. This is the
//                   role `unmapped` becomes the moment a kind gains a target: leaving it `unmapped` would keep
//                   claiming "no Freedom element for this kind" about an element the engine now builds.
export const ROLE = { FIELD: "field", STRUCT: "structural", CONTAINER: "container", DECOR: "decoration", UNMAPPED: "unmapped", MAPPED: "mapped" };

// WHERE a target prop's value comes from. A `propMap` entry is `{ from: SOURCE.* }` (plus `value` for a literal),
// never a function: the entries have to be READ by the CI check that asserts every propMap KEY exists among the
// component's registry `inputs`, and by the reference-doc generator. A closure would make both impossible.
// A `required` source is one an element can genuinely LACK, which makes the instance fall short of its row's tier
// (a radio group with no options). `CAPTION` is never required: the caption resolver always yields a localizable
// binding — a synthesized key plus a decision to author the string — so the element still emits with its text
// pending instead of vanishing into a ⚠.
export const SOURCE = {
  CAPTION: "caption",                 // the item's caption resource key -> a `$Resources.Strings.<key>` binding
  VALUE_ATTR: "valueAttr",            // the NESTED `value.bindTo` -> a `$<Attr>` FormControl reference
  OPTION_CHILDREN: "optionChildren",  // child items carrying a literal `value` -> the option array
  MENU_CHILDREN: "menuChildren",      // MENU / MENU_ITEM descendants -> the owning button's menuItems
  LITERAL: "literal",                 // a constant stated on the row itself (`value`)
  // The OPTION-ELEMENT sources of an `upgrade` target whose options are child elements of their own (see `upgrade`
  // on the RADIO_GROUP row). `OPTION_ELEMENTS` is the group's side: the group carries `items: []` and each option
  // becomes a named child insert, so the source is required (no options = no group, exactly as `OPTION_CHILDREN`).
  // The other three are read off ONE option child each: its literal value, its caption and its static enablement.
  OPTION_ELEMENTS: "optionElements",
  OPTION_VALUE: "optionValue",
  OPTION_CAPTION: "optionCaption",
  OPTION_DISABLED: "optionDisabled",
};

// GATE KIND — the STRUCTURED {kind,id} intent a row carries about WHY its Freedom target might not resolve on a
// given stand. Before this, the only signal was the free-text `notes` / `freedom:` prose ("it requires
// the CrtCustomer360App package AND the CommonCommunicationsBehavior feature") — a human could read it, but the
// registry gate could not branch on it, so a real component gated behind an absent package produced the same
// "settle the target" guidance as a fabricated type that no re-plan-free action can fix. The taxonomy is aligned
// with the registry's own `compositeOnly` flag so there is ONE source of truth for what a target IS:
//   • component     — a plain, self-contained component; resolvable wherever its platform version carries it. No
//                     gate is recorded for these (a missing one is a plan/target problem, not an install).
//   • composite     — a component the platform assembles as part of a COMPOSITE, gated behind a package (`id`)
//                     and sometimes a feature (`feature`). Absent on the stand ⇒ install/enable the gate and
//                     re-run the BUILD; the plan itself is correct, so this is NOT a re-plan.
//   • compositeOnly — a component with no Designer TOOLBAR entry but valid to insert into a page schema directly
//                     (the registry `compositeOnly` flag). Not package-gated on its own.
// A row's `gate` is `{ kind, id?, feature? }` or null. `id` is the gating PACKAGE, `feature` the gating FEATURE —
// the two names the guidance tells an operator to install/enable, resolved BY KIND instead of parsed out of prose.
export const GATE_KIND = { COMPONENT: "component", COMPOSITE: "composite", COMPOSITE_ONLY: "compositeOnly" };

// ---- THE TWO GUIDED FEATURE NAMES, declared ONCE ---------------------------------
// `meta.feature` is a JOIN KEY, not a caption: the rows below declare it, `GUIDED_FEATURES` decides from it which
// components are routed to the guidance item, and `companionRows` in designspec.mjs decides from it which page
// owes the `AttachmentListDS` evidence row. That was three independent spellings of one string, and the failure
// mode is SILENT in the worst direction — rename the row and not the gate and the page simply stops being told it
// owes a data source, which reads exactly like a page that never needed one. Nothing goes red; the gate quietly
// gets weaker. So the name is declared here and imported by every consumer, and `run-mapper.mjs` scans engine
// source to prove no fourth spelling reappears: the constant alone does not stop one being typed next to it.
//
// Declared ABOVE `MAPPING_ROWS` because a module-level `const` is in the temporal dead zone until its own line
// runs, and the rows are BUILT at module-evaluation time — a declaration below them would throw on import.
export const FEATURE_ATTACHMENTS = "Attachments";
export const FEATURE_FEED = "Feed";

// A row builder, so every row is complete and the optional fields cannot be silently forgotten (a row missing
// `tier` would otherwise read as tier `undefined` and pass every truthiness test).
// `upgrade` is a SECOND, version-gated target: `{ componentType, slot, propMap, gateInputs?, children? }`, emitted
// INSTEAD of `target` only when the run's registry positively carries it (and its `children.componentType`) on the
// version the run targets, together with every input a target lists in `gateInputs` — `resolveRowTarget` in
// mapping-registry.mjs decides, and the mapper builds it only for an upgrade type it has an emitter for. `target`
// stays the fallback every indexed version renders: a row with an upgrade still validates clean against the oldest
// index, and a run whose registry cannot show the newer component builds `target`.
function row({ match, role, tier, ownedBy, target = null, upgrade = null, verify = null, uiShape = null, notes = null, meta = null, gate = null }) {
  return Object.freeze({ match: Object.freeze(match), role, tier, ownedBy, target: target && Object.freeze(target),
    upgrade: upgrade && Object.freeze({ ...upgrade, children: upgrade.children && Object.freeze(upgrade.children) }),
    verify: verify && Object.freeze(verify), uiShape, notes, meta: meta && Object.freeze(meta), gate: gate && Object.freeze(gate) });
}
const byItemType = (itemType, rest) => row({ match: { by: MATCH.ITEM_TYPE, itemType }, ...rest });

// ---- the itemType rows: all 29 ViewItemType members ---------------------------------------------------------
// Precedence mirrors `ViewGeneratorV2.generateItem`: a row with `qualifiers` wins over the plain itemType row,
// and no itemType at all is the FIELD path (`generateStandardItem` → default → `generateModelItem`) — which is
// why there is no row for "no itemType": absence is not a kind, and `resolveItemTypeRow` returns null for it.
const ITEM_TYPE_ROWS = [
  byItemType(VIEW_ITEM_TYPE.GRID_LAYOUT, { role: ROLE.STRUCT, tier: TIER.AUTO, ownedBy: OWNER.CONTAINER }),
  // NOT decoration: `generateGridLayoutEdit` (ViewGeneratorV2 L741-749) builds a LIVE `Terrasoft.GridLayoutEdit`
  // and hands it `items: config.items || []` RAW, without recursing through `generateItem`. Calling it design-time
  // discarded its whole child subtree, and because the children never go through the generator they exist only in
  // the raw view config this engine itself walks — so this engine was the only thing that could have reported them.
  byItemType(VIEW_ITEM_TYPE.GRID_LAYOUT_EDIT, { role: ROLE.CONTAINER, tier: TIER.AUTO, ownedBy: OWNER.CONTAINER }),
  byItemType(VIEW_ITEM_TYPE.TAB_PANEL, { role: ROLE.STRUCT, tier: TIER.AUTO, ownedBy: OWNER.CONTAINER }),
  byItemType(VIEW_ITEM_TYPE.IMAGE_TAB_PANEL, { role: ROLE.STRUCT, tier: TIER.AUTO, ownedBy: OWNER.CONTAINER }),
  byItemType(VIEW_ITEM_TYPE.DETAIL, { role: ROLE.STRUCT, tier: TIER.AUTO, ownedBy: OWNER.DETAIL }),
  byItemType(VIEW_ITEM_TYPE.CONTROL_GROUP, { role: ROLE.STRUCT, tier: TIER.AUTO, ownedBy: OWNER.CONTAINER }),
  byItemType(VIEW_ITEM_TYPE.MODEL_ITEM, { role: ROLE.FIELD, tier: TIER.AUTO, ownedBy: OWNER.FIELD }),
  byItemType(VIEW_ITEM_TYPE.CONTAINER, { role: ROLE.CONTAINER, tier: TIER.AUTO, ownedBy: OWNER.CONTAINER }),
  // The ONE genuinely information-free kind: `generateSeparatorMenuItem` (L1289-1296) emits
  // `{className: "Terrasoft.MenuSeparator"}` and pass-through props — no caption, no children, nothing to port.
  byItemType(VIEW_ITEM_TYPE.MENU_SEPARATOR, { role: ROLE.DECOR, tier: TIER.AUTO, ownedBy: OWNER.CHROME }),
  // NOT decoration: `generateTip` (L1369-1391) merges the author's own tip config and generates BOTH `config.tools`
  // (L1349-1360) and `config.items` (L1382-1389) RECURSIVELY through `generateItem`. A TIP can therefore contain
  // buttons and arbitrary child items; treating it as a tooltip dropped that subtree unseen.
  byItemType(VIEW_ITEM_TYPE.TIP, { role: ROLE.CONTAINER, tier: TIER.AUTO, ownedBy: OWNER.CONTAINER }),
  // NOT decoration: `TIP_LABEL` routes to `generateControlLabel` (L569 -> L1738-1760), whose caption comes from
  // `getLabelCaption` (L1675-1689) — `config.caption`, then `labelConfig.caption`, then the column's. Classic logs
  // an ERROR when that caption is empty (L986-992), which is the platform itself asserting the text is meant to be
  // there. "Freedom fields label themselves" holds only while the label IS a field's own; a standalone TIP_LABEL
  // whose caption differs from its control is author-written copy, and `chrome` deleted it with no ⚠ and no trace.
  byItemType(VIEW_ITEM_TYPE.TIP_LABEL, { role: ROLE.UNMAPPED, tier: TIER.DECISION, ownedBy: OWNER.DECISION }),
  byItemType(VIEW_ITEM_TYPE.MODULE, { role: ROLE.UNMAPPED, tier: TIER.DECISION, ownedBy: OWNER.DECISION }), // widget / profile-card builders claim the ones they know first
  // ---- FIRST-WAVE TARGETS. Every componentType and every propMap key below was read off the component registry
  // and checked in 8.3.0 / 8.3.3 / latest, not asserted from memory: a target that exists only in `latest` would
  // green-light a page that cannot render on an 8.3 stand (the registry carries 152 components at 8.3.0 against
  // 200 at latest).
  //
  // A BUTTON's caption is derivable; what it DOES is not — the click is an imperative method. So it emits with its
  // caption and its click becomes a stub on the imperative worklist: tier B, the definition of it.
  byItemType(VIEW_ITEM_TYPE.BUTTON, {
    role: ROLE.MAPPED, tier: TIER.VIEW_ONLY, ownedBy: OWNER.TABLE, uiShape: "component",
    target: { componentType: "crt.Button", slot: "items",
      events: { clicked: true },
      propMap: { caption: { from: SOURCE.CAPTION }, menuItems: { from: SOURCE.MENU_CHILDREN } } },
    verify: { componentType: "crt.Button" },
    notes: "The classic click handler is NOT ported by the emission — it becomes a `clicked` request + a handler stub on the imperative-logic worklist. `menuItems` folds the button's own MENU / MENU_ITEM descendants; a button with no menu emits none.",
  }),
  // A standalone LABEL carries author-written copy and nothing else, so its whole config is derivable: tier A.
  // `crt.Label` is NOT compositeOnly and exists in every checked version.
  byItemType(VIEW_ITEM_TYPE.LABEL, {
    role: ROLE.MAPPED, tier: TIER.AUTO, ownedBy: OWNER.TABLE, uiShape: "component",
    target: { componentType: "crt.Label", slot: "items", propMap: { caption: { from: SOURCE.CAPTION } } },
    verify: { componentType: "crt.Label" },
    notes: "A label that is a FIELD's own label is not this row's business — the Freedom field labels itself. This row is for a standalone LABEL element.",
  }),
  // A MENU is a pure wrapper: it contributes its items to the owning button and emits nothing of its own.
  byItemType(VIEW_ITEM_TYPE.MENU, {
    role: ROLE.MAPPED, tier: TIER.AUTO, ownedBy: OWNER.FOLDED,
    target: { foldInto: "menuItems", propMap: { caption: { from: SOURCE.CAPTION } } },
    notes: "Freedom has no separate menu element on a form: a button's dropdown IS its `menuItems` array (`crt.Menu` exists but is compositeOnly and is the overlay primitive, not the form-button idiom).",
  }),
  // A MENU_ITEM folds into the same array, and like a button its click is imperative — tier B.
  byItemType(VIEW_ITEM_TYPE.MENU_ITEM, {
    role: ROLE.MAPPED, tier: TIER.VIEW_ONLY, ownedBy: OWNER.FOLDED,
    target: { foldInto: "menuItems", events: { clicked: true }, propMap: { caption: { from: SOURCE.CAPTION } } },
    notes: "Each folded entry keeps its own `clicked` wiring (the `clicked` OUTPUT is on `crt.MenuItem` in every checked version; the `handleItemClick` INPUT is not — it exists at 8.3.0 and is gone by 8.3.3, so it must not be emitted).",
  }),
  // RADIO_GROUP -> crt.IconRadioButton. `control` / `items` / `label` are all present in 8.3.0 onwards, so the
  // whole required config is derivable from the classic config: tier A. `compositeOnly: true` means the component
  // has no Designer-TOOLBAR entry — it does NOT mean the type is unusable: inserting it directly into the page
  // schema is valid, which is exactly what this engine emits.
  byItemType(VIEW_ITEM_TYPE.RADIO_GROUP, {
    role: ROLE.MAPPED, tier: TIER.AUTO, ownedBy: OWNER.TABLE, uiShape: "component",
    target: { componentType: "crt.IconRadioButton", slot: "items",
      propMap: { control: { from: SOURCE.VALUE_ATTR, required: true }, label: { from: SOURCE.CAPTION },
        // Required for a reason: a radio group emitted WITHOUT its options renders as an empty control, which is
        // the silent drop this row exists to prevent. No options ⇒ the instance degrades to a typed decision.
        items: { from: SOURCE.OPTION_CHILDREN, required: true } } },
    // crt.RadioGroup stores options the way Classic does: each option is a NAMED child element
    // (`crt.RadioGroupItem`, caption resource `<option name>_caption`), so business rules and packages can address one
    // option. It is not in every platform version, so it is the version-gated upgrade and crt.IconRadioButton stays
    // the fallback. `valuesSource: "custom"` because the options are value/caption pairs; the lookup values source is
    // out of scope (a lookup-bound classic group is reported, not migrated).
    // The gate also needs the option's `caption` input (`gateInputs`): a build that carries crt.RadioGroupItem
    // without it shows each option's raw value (true / 0 / "a") as its caption, so such a registry keeps the fallback.
    upgrade: { componentType: "crt.RadioGroup", slot: "items",
      propMap: { control: { from: SOURCE.VALUE_ATTR, required: true }, label: { from: SOURCE.CAPTION },
        valuesSource: { from: SOURCE.LITERAL, value: "custom" },
        items: { from: SOURCE.OPTION_ELEMENTS, required: true } },
      children: { componentType: "crt.RadioGroupItem", slot: "items", gateInputs: ["caption"],
        propMap: { value: { from: SOURCE.OPTION_VALUE }, caption: { from: SOURCE.OPTION_CAPTION },
          disabled: { from: SOURCE.OPTION_DISABLED } },
        // How a split group's hidden copy of another group's option is hidden: the element-level `visible` every
        // Freedom view element accepts (what a page business rule toggles), not a component input.
        hidden: { prop: "visible", value: false } } },
    verify: { componentType: "crt.IconRadioButton" },
    notes: "The selection binds through the classic NESTED `value.bindTo`, not the top-level `bindTo` a field uses; the option sub-items (`value: true` / `value: false` children) become the options and their captions the option captions. Emitting the binding WITHOUT the options would build a plain input and drop the captions with no warning. "
      + "Where the run's registry carries crt.RadioGroup and a crt.RadioGroupItem with the `caption` input (a stand export, or a pinned platform version that has both), the group is built as crt.RadioGroup with `valuesSource: custom`, `items: []` and one named crt.RadioGroupItem child per built classic option, followed in a split group by a hidden (`visible: false`) copy of each other group's option it lacks (caption `#ResourceString(<option name>_caption)#`, the classic `enabled: false` as `disabled: true`); elsewhere — including an unpinned run over the vendored union index — it stays crt.IconRadioButton. "
      + "Option values keep their classic TYPE (true/false, numbers, text), because the group writes the option value back unchanged. "
      + "The Page Designer cannot edit a group with custom values: its options are changed in the page schema. "
      + "Required: no required validator is added for a Boolean/Integer group — a new record already holds false / 0, which preselects an option exactly as in Classic and which the required validator treats as filled anyway.",
  }),
  // HYPERLINK -> crt.Link. The caption is derivable; the destination is not — a classic hyperlink navigates from
  // its click METHOD, so `href` cannot be read off the schema. `mode: "preventDefault"` is the registry's own
  // contract for exactly that case ("`href` is ignored and `clicked` fires instead"), so the emitted element is
  // honest about where the behaviour still has to come from: tier B.
  byItemType(VIEW_ITEM_TYPE.HYPERLINK, {
    role: ROLE.MAPPED, tier: TIER.VIEW_ONLY, ownedBy: OWNER.TABLE, uiShape: "component",
    target: { componentType: "crt.Link", slot: "items", events: { clicked: true },
      propMap: { caption: { from: SOURCE.CAPTION }, mode: { from: SOURCE.LITERAL, value: "preventDefault" } } },
    verify: { componentType: "crt.Link" },
    notes: "`crt.Label` has NO href/link input in any checked version, so a \"link-styled label\" is not a hyperlink target — `crt.Link` is (compositeOnly, present from 8.3.0). The classic click method becomes the `clicked` handler stub.",
  }),
  byItemType(VIEW_ITEM_TYPE.INFORMATION_BUTTON, { role: ROLE.UNMAPPED, tier: TIER.DECISION, ownedBy: OWNER.DECISION }),
  byItemType(VIEW_ITEM_TYPE.COLOR_BUTTON, { role: ROLE.UNMAPPED, tier: TIER.DECISION, ownedBy: OWNER.DECISION }),
  byItemType(VIEW_ITEM_TYPE.COMPONENT, { role: ROLE.UNMAPPED, tier: TIER.DECISION, ownedBy: OWNER.DECISION }),
  byItemType(VIEW_ITEM_TYPE.GRID, { role: ROLE.UNMAPPED, tier: TIER.DECISION, ownedBy: OWNER.DECISION }),
  byItemType(VIEW_ITEM_TYPE.SCHEDULE_EDIT, { role: ROLE.UNMAPPED, tier: TIER.DECISION, ownedBy: OWNER.DECISION }),
  byItemType(VIEW_ITEM_TYPE.SECTION_VIEWS, { role: ROLE.UNMAPPED, tier: TIER.DECISION, ownedBy: OWNER.DECISION }),
  byItemType(VIEW_ITEM_TYPE.SECTION_VIEW, { role: ROLE.UNMAPPED, tier: TIER.DECISION, ownedBy: OWNER.DECISION }),
  byItemType(VIEW_ITEM_TYPE.DESIGN_VIEW, { role: ROLE.UNMAPPED, tier: TIER.DECISION, ownedBy: OWNER.DECISION }),
  // The one member `generateStandardItem` has NO case for, so Classic renders it by its COLUMN's type. Mirroring
  // that would emit a silent `crt.Input`; the ⚠ instead states what Classic actually does (engine-internals.md).
  byItemType(VIEW_ITEM_TYPE.PROGRESS_BAR, { role: ROLE.UNMAPPED, tier: TIER.DECISION, ownedBy: OWNER.DECISION }),
  byItemType(VIEW_ITEM_TYPE.IFRAMECONTROL, { role: ROLE.UNMAPPED, tier: TIER.DECISION, ownedBy: OWNER.DECISION }),
  byItemType(VIEW_ITEM_TYPE.EXTERNAL_WIDGET, { role: ROLE.UNMAPPED, tier: TIER.DECISION, ownedBy: OWNER.DECISION }),
];


// ---- STANDARD-FEATURE rows (absorbed from `FEATURE_CATALOG` in mapper.mjs, and from `FEATURE_TYPE` in
// designspec.mjs, which was a SECOND home for the same feature -> `crt.*` mapping: the mapper asserted the
// component in prose while the `--verify` gate keyed on its own copy of the type) ----------------------------
//
// STANDARD Creatio features are REPLACED by their Freedom analog (A3), not rebuilt as a generic detail. Each row
// is keyed by SCHEMA_SUFFIX, which covers the exact name AND the entity-prefixed variants a real site uses
// (`ApplicantEmailDetailV2` -> Emails); prefixed variants must not be missed and fall through as generic
// details, then dropped.
//
// `verify.componentType` is the type the BUILT page is gated on, so it must be a type the stand really resolves —
// it is now checked against the component registry like every other row (`mapping-registry.mjs`), which is what
// replaced the hand confirmation "read get-component-info for its contract".
//
// `meta.uiShape` distinguishes how the feature RENDERS: `list` = it looks like a regular related list
// (Activities/Emails — the same UI as any child list); `component` = a distinct native Freedom component with its
// own UI (Approvals, Attachments). This drives whether the spec marks it "Related list" or the component name —
// the two are NOT visually interchangeable. `meta.templateProvided` = the default Freedom FORM template
// ships the component, so account for it / merge onto the existing one instead of creating a second.

// Row builders for the moved catalogs, so every row is complete and the shapes stay uniform.
const widgetRow = (by, key, widgets, verify = null) => row({
  match: { by, [by]: key }, role: ROLE.STRUCT, tier: TIER.AUTO, ownedBy: OWNER.WIDGET,
  verify, meta: { widgets },
});
// A profile card's component is a COMPOSITE gated behind its `pkg` (a page-package dependency) when one is named —
// so the typed gate is derived from the same `pkg` the row already carries, not a second hand-kept fact.
const profileCardRow = (entity, componentType, pkg, shows) => row({
  match: { by: MATCH.PROFILE_ENTITY, profileEntity: entity }, role: ROLE.STRUCT, tier: TIER.AUTO, ownedBy: OWNER.WIDGET,
  verify: { componentType }, gate: pkg ? { kind: GATE_KIND.COMPOSITE, id: pkg } : null,
  meta: { profileCard: { type: componentType, pkg, shows } },
});
// `requiresRegistry` marks a component that only newer platform versions carry: the mapper builds it only when the
// run's own registry (a stand export, or a pinned version) positively carries it. The table check judges the row
// against the union of indexed versions, so its absence from an older version is not an error, and its absence
// from the vendored index altogether is an advisory. `titled` gives a
// component-shaped feature the Classic detail's title, for a component that replaces the whole detail and has a
// caption of its own.
const feature = (suffix, { feature: name, freedom, componentType = null, uiShape, templateProvided = false, notes = null, qualifiers = null, satisfies = null, gate = null, requiresRegistry = false, titled = false }) =>
  row({
    match: { by: MATCH.SCHEMA_SUFFIX, schemaNameSuffix: suffix, ...(qualifiers ? { qualifiers } : {}) },
    role: ROLE.STRUCT, tier: TIER.AUTO, ownedBy: OWNER.DETAIL, uiShape,
    verify: componentType ? { componentType, ...(satisfies ? { satisfies } : {}) } : null,
    notes, gate,
    meta: { feature: name, freedom, templateProvided, uiShape, ...(requiresRegistry ? { requiresRegistry } : {}), ...(titled ? { titled } : {}) },
  });
// The Communication-options note is shared by the SCHEMA row and the ENTITY fallback row: the entity fallback is
// how a real site's detail is usually recognised (its schema is an auto-named `SchemaNDetail`), so pointing the
// reader at a shorter note there would drop the package/feature prerequisites exactly where they are most needed.
// The typed gate for the Communication-options composite — the SAME package + feature the prose note names, now in
// the structured form the registry gate can branch on: absent on the stand ⇒ install `CrtCustomer360App` / enable
// `CommonCommunicationsBehavior` and re-run the BUILD (the plan is correct), NOT a re-plan.
const COMMS_GATE = { kind: GATE_KIND.COMPOSITE, id: "CrtCustomer360App", feature: "CommonCommunicationsBehavior" };
// the human plan carries the SHORT note; the full build recipe (crt.CommunicationOptions is compositeOnly,
// read get-component-info, do NOT downgrade to a plain grid over ContactCommunication, etc.) lives once in
// `references/classic-to-freedom-mapping.md`, which the build agent is handed. The human-relevant part is the on-stand
// PREREQUISITE / decision, which the short note keeps.
const COMMS_NOTE = "Native Communication-options component — requires the CrtCustomer360App package + CommonCommunicationsBehavior feature on-stand; confirm, or raise adding it.";
export const FEATURE_CONNECTIONS = "Connections";
const CONNECTIONS_NOTE = "One crt.Connections element in the Classic detail's place; the platform builds a field per connection of the object at run time, so the page stores no child element per connection. It renders only with the UseConnectionsComponent feature ON (OFF by default) — enable it on the stand, or the page shows no connections.";
const FEATURE_ROWS = [
  // A Creatio "Visa" IS an approval/sign-off. Its records live in a `*Visa` entity (e.g. ApplicantVisa,
  // inheriting BaseVisa) with an FK to the master record — that data shape IS how Approvals is stored, so
  // "it's just a related list over ApplicantVisa filtered by the master" is NOT evidence against Approvals.
  // Do not downgrade VisaDetailV2 to a generic Expanded-list on that reasoning (a real agent did, wrongly).
  feature("VisaDetailV2", { feature: "Approvals", freedom: "Freedom Approvals = TWO components (approval module + approval list)",
    componentType: "crt.ApprovalList", uiShape: "component" }),
  // The Attachments composite is FOUR parts and a build that lands three of them still answers "the component is
  // on the page". Measured: a run shipped the ExpansionPanel, the toolbar and the file list's data source, left the
  // file list itself with neither `columns` nor an `items` binding, passed `--verify`, and threw
  // `TypeError: ... is not iterable` out of the platform's column preprocessor the first time the page opened —
  // it reads the element's `columns` before anything else runs. Naming the parts is the difference.
  feature("FileDetailV2", { feature: FEATURE_ATTACHMENTS, freedom: "Freedom Attachments & notes", componentType: "crt.FileList",
    uiShape: "component", templateProvided: true,
    notes: "Attachments is a COMPOSITE, not one element: crt.ExpansionPanel -> crt.GridContainer -> crt.FileList in the body, plus a toolbar (upload / refresh / search) in `tools`. The file list itself needs FOUR things and three of them are not the element: (1) `columns` — an array, each column an `id` GUID, a `code`, a `caption` and a `dataValueType`; the platform iterates this before rendering and THROWS when it is absent, so a file list without it breaks the whole page, not just itself; (2) `items` bound to a collection attribute (`items: '$<name>'`); (3) that attribute declared with `isCollection: true` and one nested attribute per column; (4) the element's own entity data source over the attachment entity, scope `viewElement`, keyed `<name>DS`. `masterRecordColumnValue` / `recordColumnName` alone wire nothing." }),
  // Activities and Emails are FILTERED RELATED LISTS (uiShape "list") — a DataGrid of the child records
  // filtered to the master record, the SAME UI as any other child list. They are NOT the Freedom Timeline
  // (an aggregate chronological feed; a separate classic component mapped by the MODULE_KEY row for Timeline) and
  // Emails is NOT the email-client component. A real agent rebuilt these as a Timeline — do not conflate the
  // list feature with the Timeline widget (#6). A list-shaped feature is gated as a related list, so it carries
  // NO `verify.componentType` of its own.
  feature("ActivityDetailV2", { feature: "Activities", freedom: "Freedom related list of Activity (Task) records, filtered to the master", uiShape: "list" }),
  feature("EmailDetailV2", { feature: "Emails", freedom: "Freedom related list of Email activities, filtered to the master", uiShape: "list" }),
  // Means-of-communication ("Средства связи контакта" / ContactCommunication) is the NATIVE Communication-options
  // component, NOT a generic list. A real agent downgraded it to a plain Expanded-list because the composite
  // needed the CrtCustomer360App package — that fallback is wrong (loses the add-by-type UI, type icons, dedup).
  feature("ContactCommunicationDetail", { feature: "Communication options",
    freedom: "Freedom Communication-options component (crt.CommunicationOptions)", componentType: "crt.CommunicationOptions", uiShape: "component",
    // `satisfies` — the LEGACY expected type this row's real component answers for. This pair lives here rather than in its
    // own interim table in designspec.mjs and said it would be repointed here; this is that repoint. A plan
    // produced by an older engine EXPECTED `crt.ContactCommunication` (the entity name with a `crt.` prefix, which
    // resolves to nothing on a stand), and a correctly built page carrying `crt.CommunicationOptions` must read ✅
    // rather than ❌ MISSING. A `satisfies` entry is therefore a name the registry must NOT carry — if it does, it
    // is a real component being aliased away, and the registry check says so. The real component is
    // `crt.CommunicationOptions`, NOT `crt.ContactCommunication` (the ENTITY name with a `crt.` prefix — it resolves
    // to nothing on a stand; this counter-example is what the code lint exempts the `satisfies` alias by).
    satisfies: ["crt.ContactCommunication"],
    gate: COMMS_GATE,
    notes: COMMS_NOTE }),
  // "Connected to" (`EntityConnectionsDetailV2`, and `EmailEntityConnectionsDetailV2` by suffix) is NOT a related
  // list over `EntityConnection`: that entity stores which lookup columns of the OBJECT are connections, and each
  // connection is an ordinary lookup column of the record. Its Freedom analog takes the same set from the object,
  // so one `crt.Connections` element replaces the whole detail — no field per connection and no stored children.
  feature("EntityConnectionsDetailV2", { feature: FEATURE_CONNECTIONS,
    freedom: "Freedom Connections component (crt.Connections)", componentType: "crt.Connections", uiShape: "component",
    requiresRegistry: true, titled: true,
    notes: CONNECTIONS_NOTE }),
  // Feed. Its classic origin is the ESN feed CONTAINER, not a detail schema, so it is keyed by container name —
  // but it is the same kind of row and it carries the gate type that `FEATURE_TYPE`'s fourth entry holds.
  // Without it the Feed row silently left the `--verify` gate when that map was absorbed.
  row({ match: { by: MATCH.CONTAINER_NAME, containerName: "ESNFeedContainer" },
    role: ROLE.STRUCT, tier: TIER.AUTO, ownedBy: OWNER.WIDGET, uiShape: "component",
    verify: { componentType: "crt.Feed" },
    // ONE row, two consumers: `meta.feature` is what the standard-feature gate reads, `meta.widgets` is what the
    // widget builder reads. Feed was in BOTH catalogs before (a FEATURE_TYPE entry and a WIDGET_BY_CONTAINER entry)
    // — the clearest case of the duplication this table exists to end.
    meta: { feature: FEATURE_FEED, freedom: "Freedom Feed", templateProvided: false, uiShape: "component",
      // The Classic base page shows this tab on every record page that does not hide it, so a page that only inherits
      // it has a Feed: `shownByDefault` emits it without the page's own code naming it. `content` is the element that
      // draws the feed, and `tab` the Classic tab it sits on, with the page method that can switch that tab off: a feed
      // moved to another tab does not depend on it.
      widgets: [{ widget: "Feed (ESN)", freedom: "Freedom Feed", shownByDefault: true, content: "ESNFeed",
        tab: { name: "ESNTab", caption: FEATURE_FEED, visibleBy: "getEsnTabVisible" } }] } }),
];

// The ENTITY fallbacks (`mapper.mjs` L1185-1186 before this): a detail whose SCHEMA name matches nothing but whose
// bound ENTITY says what it is. They are rows, not `if`s, so they resolve through the same table and are visible
// to the same registry check. `*File` is a PREDICATE, not an equality test — hardcoding it as one is how an
// `ApplicantFile` detail stopped being Attachments.
// Columns only a `BaseVisa` descendant carries: who approves, what for, and whether the approval was withdrawn.
const VISA_COLUMNS = new Set(["VisaOwner", "Objective", "IsCanceled"]);
const hasVisaShape = (columns) => !Array.isArray(columns) || columns.length === 0 || columns.some((c) => VISA_COLUMNS.has(typeof c === "string" ? c : c?.name));
const FEATURE_ENTITY_ROWS = [
  row({ match: { by: MATCH.ENTITY, entity: "*", qualifiers: { entity: (v) => typeof v === "string" && v.endsWith("File") } },
    role: ROLE.STRUCT, tier: TIER.AUTO, ownedBy: OWNER.DETAIL, uiShape: "component",
    verify: { componentType: "crt.FileList" },
    meta: { feature: FEATURE_ATTACHMENTS, freedom: "Freedom Attachments & notes", templateProvided: true, uiShape: "component", byEntity: true } }),
  // A custom-named approvals detail (`UsrSchema7Detail` over `UsrContractVisa`) misses the `VisaDetailV2` suffix row.
  // Without this fallback it is counted as a related list the gate expects as a `crt.DataGrid`, while the builder
  // correctly ships a `crt.ApprovalList` — so the row can never close on a correct page. The entity must be exactly
  // `<detailColumn>Visa` (`UsrContractVisa` keyed by `UsrContract`): a `Visa` suffix alone also names business lists
  // such as an employee's travel visas, which must stay related lists rather than gate two approval components.
  // Standard FK naming gives a travel-visa list the same shape (`UsrEmployeeVisa` keyed by `UsrEmployee`), so when
  // the detail's own schema was read (`columns` non-empty) it must also show an approval column; a detail whose
  // columns are all business columns stays a related list. Without columns the match stays an inference, and the
  // plan asks the user to confirm it.
  row({ match: { by: MATCH.ENTITY, entity: "*", qualifiers: { entity: (v, c) => typeof v === "string"
      && typeof c?.detailColumn === "string" && c.detailColumn !== "" && v === `${c.detailColumn}Visa`
      && hasVisaShape(c.columns) } },
    role: ROLE.STRUCT, tier: TIER.AUTO, ownedBy: OWNER.DETAIL, uiShape: "component",
    verify: { componentType: "crt.ApprovalList" },
    meta: { feature: "Approvals", freedom: "Freedom Approvals = TWO components (approval module + approval list)", templateProvided: false, uiShape: "component", byEntity: true } }),
  row({ match: { by: MATCH.ENTITY, entity: "ContactCommunication" },
    role: ROLE.STRUCT, tier: TIER.AUTO, ownedBy: OWNER.DETAIL, uiShape: "component",
    verify: { componentType: "crt.CommunicationOptions" },
    gate: COMMS_GATE,
    notes: COMMS_NOTE,
    meta: { feature: "Communication options", freedom: "Freedom Communication-options component (crt.CommunicationOptions)", templateProvided: false, uiShape: "component", byEntity: true } }),
];

// header/analytical widgets — recognised by MODULE key and by CONTAINER name. Catalog values are ARRAYS of
// Freedom component-defs, because one classic module can map to MORE THAN ONE Freedom component.
// Action Dashboard in Freedom is TWO components — a case-stage PROGRESS BAR and a NEXT STEPS panel — and the
// default form template ships NEITHER: both must be ADDED when the object has a configured DCM case. The
// progress bar goes on the page top; Next steps goes in a NEW tab in the tab container, next to Feed. Both
// auto-populate from the object's case (do not hand-author stages/steps). No case on the object ⇒ nothing to add.
// SHORT human notes; the full build recipe (template choice / MainContainer fallback / #ResourceString /
// flag-icon / tools slot, and the SysSchema `DcmSchemaManager` on-stand check) lives once in
// `references/classic-to-freedom-mapping.md`, which the build agent is handed.
const DCM_PROGRESS_NOTE = "Case-stage progress bar — auto-populates from the object's DCM case (nothing to hand-author).";
const DCM_NEXTSTEPS_NOTE = "Next steps — a new tab beside Feed/Attachments; auto-populates from the object's DCM case.";
// `signal: "dcm"` — DCM is NOT evidenced by the classic page BODY (the DcmActionsDashboard containers are
// Freedom base-template chrome, never touched by the page's own layers); its presence is an ON-STAND fact
// (a configured DCM case, `manifest.signals.dcm`). So these two widgets emit ONLY when the resolved dcm
// signal is present — NOT from the inherited base container (which would leak DCM onto every record/detail
// page). The signals-completeness gate blocks the plan until `signals.dcm` is resolved, so a non-blocked
// plan always has a definite answer here.
const DCM_PROGRESS = { widget: "Case progress bar", freedom: "Freedom case-stage progress bar (page top)", note: DCM_PROGRESS_NOTE, placement: "page-top", signal: "dcm" };
const DCM_NEXTSTEPS = { widget: "Next steps", freedom: "Freedom Next steps panel (new tab next to Feed)", note: DCM_NEXTSTEPS_NOTE, placement: "tab-next-to-feed", signal: "dcm" };
// the two catalogs are ROWS now (MODULE_KEY / CONTAINER_NAME). The widget DEFS keep their exact shape:
// `mapWidgets` consumes them directly, and rewriting that builder was not part of giving the data one home.
// `verify.componentType` is stated wherever the Freedom component type is KNOWN and registry-resolvable — the DCM
// pair and the Feed. It was prose-only before, so a fabricated type there could never have been caught.
const WIDGET_ROWS = [
  widgetRow(MATCH.MODULE_KEY, "DcmActionsDashboardModule", [DCM_PROGRESS, DCM_NEXTSTEPS], { componentType: "crt.EntityStageProgressBar" }),
  widgetRow(MATCH.MODULE_KEY, "ActionsDashboardModule", [DCM_NEXTSTEPS], { componentType: "crt.NextSteps" }),
  widgetRow(MATCH.MODULE_KEY, "Timeline", [{ widget: "Timeline", freedom: "Freedom Timeline", templateProvided: false,
    tab: { name: "TimelineTab", caption: "Timeline" },
    // The Classic base page inserts the tab everywhere and removes it when the page has no timeline configuration, a
    // record on the stand no page body shows.
    shownWhen: "Classic shows it only on a page a timeline is set up for" }], { componentType: "crt.Timeline" }),
  widgetRow(MATCH.CONTAINER_NAME, "DcmActionsDashboardContainer", [DCM_PROGRESS, DCM_NEXTSTEPS], { componentType: "crt.EntityStageProgressBar" }),
  widgetRow(MATCH.CONTAINER_NAME, "ActionDashboardContainer", [DCM_NEXTSTEPS], { componentType: "crt.NextSteps" }),
  // No `verify.componentType`: the registry carries no recommendations component under any name, so naming one
  // would be the fabricated-type defect. The row says what to CHECK on-stand instead.
  widgetRow(MATCH.CONTAINER_NAME, "RecommendationModuleContainer", [{ widget: "Recommendations", chrome: true, freedom: "Freedom product-selection / NBO recommendations component",
    note: "Inherited base-template container (from BasePageV2) — inserted EMPTY (items:[], no `visible` binding) and filled at RUNTIME by the RecommendationModuleUtilities mixin. It shows the Next-Best-Offer (NBO) / product recommendations (RecommendedProduct) only if recommendation rules are configured for the entity; the page schema can't say whether it's used. Check on-stand: does the LIVE Classic page actually render recommendations (are NBO/recommendation rules configured for this entity)? If yes → wire the Freedom product-selection / recommendations component; if it renders empty → inherited chrome, drop it." }]),
  // Duplicates likewise has no component in the registry under a duplicates-shaped name — prose, deliberately.
  widgetRow(MATCH.CONTAINER_NAME, "DuplicatesWidgetContainer", [{ widget: "Duplicates", freedom: "Freedom duplicates widget" }]),
];
// EMBEDDED PROFILE CARDS — a classic page can embed a compact card of a LINKED record (a "requester" block
// on a request page, the account card on ContactPageV2). It is a page-within-a-page: the `modules` config
// names a small declarative profile schema plus the master/profile wiring — nothing bespoke. Freedom's home
// for the pattern is a native compact-profile component in the SIDE PROFILE, keyed by the PROFILED entity.
// PROVENANCE (be precise — E1 lesson): the component types and their `referenceColumn`/`readonly` contract are
// READ FROM the Freedom component catalog (`get-component-info`), not invented here — but that catalog answered
// from the `latest` superset (`requiresVersionConfirmation`), so presence on a TARGET stand is NOT established
// by this table. That is why the emitted decision always carries the `list-packages` package check.
// `pkg` = the package the component needs as a page-package dependency.
// PROFILE_ENTITY is its OWN match kind, not `ENTITY`: the entity rows are the standard-feature fallbacks, and a
// profile-card row keyed the same way would be returned by `resolveFeatureRow` as if a Contact-bound detail were a
// standard feature. The match kind is the discriminator.
//
// `meta.pkg` stays HAND-CURATED. The registry has no package field at all — `appliesToCustomEntities` exists on 11
// of 220 components and says nothing about packages — so the ticket's "package metadata replaces the hardcoded
// package knowledge" is not available. What the registry DOES give is the check that the component type is real,
// which is now applied to all four rows.
const PROFILE_CARD_ROWS = [
  profileCardRow("Contact", "crt.ContactCompactProfile", "CrtCustomer360App", "photo, name parts, birth date, country, city, time zone"),
  profileCardRow("Account", "crt.AccountCompactProfile", "CrtCustomer360App", "photo, name, alternative name, country, city, time zone"),
  profileCardRow("SysAdminUnit", "crt.UserCompactProfile", null, "photo and first/middle/last name"),
  profileCardRow("VwSysAdminUnit", "crt.UserCompactProfile", null, "photo and first/middle/last name"),
];

// The standard card actions (the classic ACTIONS menu / toolbar items) -> Freedom card actions (B7). Element NAMES,
// so they get their own match kind; they are recognised by name because that is what the classic body carries.
// `signal` names the on-stand signal that proves whether anything stands behind the action (a printable, a process
// connected to the section); an action without one is template chrome.
const CARD_ACTION_ROWS = [["PrintButton", "printables"], ["ProcessButton", "processes"], ["ViewOptionsButton"], ["TagButton"], ["ReloadDataButton"]]
  .map(([name, signal]) => row({ match: { by: MATCH.ELEMENT_NAME, elementName: name }, role: ROLE.MAPPED, tier: TIER.VIEW_ONLY,
    ownedBy: OWNER.WIDGET, verify: { componentType: "crt.Button" }, meta: { cardAction: name, ...(signal ? { signal } : {}) } }));
export const MAPPING_ROWS = Object.freeze([...ITEM_TYPE_ROWS, ...FEATURE_ROWS, ...FEATURE_ENTITY_ROWS,
  ...WIDGET_ROWS, ...PROFILE_CARD_ROWS, ...CARD_ACTION_ROWS]);

// ---- resolution ---------------------------------------------------------------------------------------------
// `qualifiers` is a plain object of predicates over the CANDIDATE (`{ entity: "ApplicantVisa" }`, or a function).
// A qualifier row wins over an unqualified row for the same key, which is the precedence
// `ViewGeneratorV2.generateItem` itself applies (a `generator` override beats the itemType switch) and the one
// `FEATURE_CATALOG` needs: `VisaDetailV2` is still Approvals, not just a DETAIL.
function qualifiersMatch(qualifiers, candidate) {
  if (!qualifiers) return true;
  for (const [k, expected] of Object.entries(qualifiers)) {
    const actual = candidate?.[k];
    const ok = typeof expected === "function" ? !!expected(actual, candidate) : actual === expected;
    if (!ok) return false;
  }
  return true;
}

// The generic resolver every match kind goes through. `rows` is a parameter (not the module table) so the
// precedence rule is testable against a fixture table instead of only against whatever rows happen to exist.
// Returns the QUALIFIED match when there is one, else the unqualified row, else null.
export function resolveRow(rows, { by, key, candidate = null }) {
  let fallback = null;
  for (const r of rows || []) {
    if (r.match.by !== by) continue;
    const rowKey = r.match[by];
    if (by === MATCH.SCHEMA_SUFFIX) {
      if (typeof key !== "string" || !key.endsWith(rowKey)) continue;
    } else if (rowKey !== key) continue;
    if (!qualifiersMatch(r.match.qualifiers, candidate ?? { key })) continue;
    if (r.match.qualifiers) return r;   // a qualified row wins outright
    fallback ??= r;                     // ...otherwise remember the generic row and keep looking for one
  }
  return fallback;
}

// The row for a normalized diff item's stated kind, or null when the schema stated none (Classic reads a missing
// itemType as a field — absence is not a kind, and the caller's own null branch handles it).
export function rowForItem(item) {
  if (item?.itemType == null) return null;
  return resolveRow(MAPPING_ROWS, { by: MATCH.ITEM_TYPE, key: item.itemType, candidate: item });
}

// A standard feature by classic DETAIL SCHEMA name, then by the detail's ENTITY. This is `matchFeature` plus the
// two entity fallbacks, in ONE resolution with an explicit order:
//   1. an EXACT schema-name match wins over any suffix match — otherwise a short suffix row could shadow a row
//      written for the full name, and which one won would depend on declaration order;
//   2. among suffix matches the LONGEST key wins, for the same reason;
//   3. only then the ENTITY rows, because a schema name is direct evidence and an entity is an inference (the
//      resolved row says so via `meta.byEntity`, which is what makes the plan's "inferred — confirm" wording true).
// `rows` is a parameter for the same reason it is on `resolveRow`: the longest-suffix rule can only be pinned
// against a table that HAS two overlapping suffixes, and today's rows do not overlap — so a check written against
// the live table would pass whichever way the sort ran.
// `detailColumn` is the detail's FK to the master; the `*Visa` entity row needs it to tell an approvals detail from a
// business list whose entity name merely ends in `Visa`, and `columns` (the detail schema's bound columns, when it was
// read) to tell it from a list whose entity name also matches that shape.
export function resolveFeatureRow(schemaName, entity = null, { rows = MAPPING_ROWS, detailColumn = null, columns = null } = {}) {
  const suffixRows = rows.filter((r) => r.match.by === MATCH.SCHEMA_SUFFIX);
  if (schemaName) {
    const exact = suffixRows.find((r) => r.match.schemaNameSuffix === schemaName);
    if (exact) return exact;
    const hits = suffixRows.filter((r) => schemaName.endsWith(r.match.schemaNameSuffix))
      .sort((a, b) => b.match.schemaNameSuffix.length - a.match.schemaNameSuffix.length);
    if (hits.length) return hits[0];
  }
  if (entity) {
    const byEntity = rows.filter((r) => r.match.by === MATCH.ENTITY);
    const exact = byEntity.find((r) => r.match.entity === entity && !r.match.qualifiers);
    if (exact) return exact;
    const pred = byEntity.find((r) => r.match.qualifiers && qualifiersMatch(r.match.qualifiers, { entity, detailColumn, columns }));
    if (pred) return pred;
  }
  return null;
}

// The Freedom component a standard FEATURE is gated on, by feature name — the single source both the mapper's
// prose and the `--verify` gate read. `null` for a list-shaped feature: it is gated as a related list.
export function featureVerifyType(featureName) {
  const r = MAPPING_ROWS.find((x) => x.meta?.feature === featureName && x.verify?.componentType);
  return r?.verify.componentType || null;
}

// a standard feature that renders as MORE THAN ONE required Freedom component. Approvals is the
// approval MODULE/widget placed ABOVE the profile island (`crt.Approval`) PLUS the approval LIST
// (`crt.ApprovalList`, already gated by `featureVerifyType` above) — the FEATURE_ROWS note for Approvals has said
// so in prose, and the build recipe repeats it, but
// `featureVerifyType` only ever answered ONE componentType, so the module half had NO row to gate `--verify` on.
// Two real builds (the base measurement run and its recurrence) added only `crt.ApprovalList` and had
// the missing module recorded as a "proposal" instead of a hard MISSING — a rule read twice and applied to one of
// two halves is exactly the defect this table exists to close by machine. One entry per feature whose second half
// has a KNOWN static componentType (confirmed via `get-component-info search="approval"`: `crt.Approval` is a
// real, non-`compositeOnly` standalone type — not part of the "Approval list" composite recipe, so it needs its
// own row rather than a composite-recipe check). A feature not listed here has no second half to gate.
const FEATURE_SECOND_HALF = { Approvals: ["crt.Approval"] };
export function featureVerifyExtraTypes(featureName) {
  return FEATURE_SECOND_HALF[featureName] || [];
}

/* ---- WHERE THE CANONICAL COMPONENT SETTINGS LIVE ----------------------------------------------------
   The rows above answer WHICH Freedom component a classic Feed / Attachments becomes and WHETHER a template tends
   to ship it (`meta.templateProvided`). Neither they nor anything else in this repository answers HOW the component
   is CONFIGURED — and that is the reported defect: a page migrated onto a non-basic template gets the components
   and none of the property values the section/app CREATION flow produces, so the Feed queries nothing and the
   attachments list shows nothing.

   THE SETTINGS ARE PUBLISHED ONCE, AS KNOWLEDGE, NOT HERE. The value set was measured read-only from a page the
   creation flow built, and lives in clio-knowledge as the guidance item named below, which a builder reads at build
   time through `get-guidance`; `get-component-info` stays authoritative for the property VOCABULARY. So the plan
   ROUTES a builder to that item by its stable id and asserts nothing about the values themselves.

   WHY A POINTER AND NOT A COPY (approved requirement R7). A table of values here would be a SECOND source of truth
   for the same knowledge, free to drift from the one the builder actually reads — the duplication this ticket
   exists to end. And the engine could not maintain it honestly even if that were wanted: `migrate.mjs` renders the
   plan OFFLINE, under plain `node`, with no clio and no stand, so it can never check a value it printed. Naming the
   item costs one string and keeps the run's only claim a true one: here is the component you owe, and here is where
   its settings are defined. Two engine tests hold the line — one over the rendered plan, one over every engine
   source file — so the decision cannot decay back into a paste without going red.

   THE ROUTE IS OWED ON BOTH PATHS, which is why nothing here branches on the template. The guidance item covers the
   MERGE case (the template ships the container and the component is merged onto it) and the INSERT case (the
   template ships neither and the component is built outright) alike, so the builder needs it either way — whether
   the plan tells it the template provides the component or tells it to add one.

   AND IT IS OWED ON THE BASIC TEMPLATE TOO, against the wording of the ticket's fourth acceptance criterion
   ("when a basic template is used, existing migration behavior is not affected"). A basic-template plan DOES
   change: it gains the route. Measured, not reasoned - the end-to-end run of 2026-09-17 migrated
   `UsrToMigrate2App_FormPage` on `PageWithTabsFreedomTemplate`, the basic template, and the route is what sent the
   builder to fetch the guidance article before it produced a working Feed, working Attachments and a correctly
   bound tag control. On that template the components are MERGED onto containers the template already ships, and a
   merge still owes the property set: the template supplies the container, never the configuration. Gating the
   route on template family would have broken that run. Two checks in `run-mapper.mjs` pin it - the route IS
   present on the basic template, and the basic-template plan is byte-identical to the top-area one once the
   template NAME is substituted, so nothing else varies by family either. The rationale and the AC reconciliation
   are written down in `docs/guidance-item-contract-decision.md` rather than left in a review thread.

   THE ROUTE IS UNCONDITIONAL; THE MERGE-vs-INSERT VERDICT IS NOT PRINTED AT ALL. `meta.templateProvided` is a flat
   per-row flag carrying no per-template verdict, so for a GUIDED component it is not printed as one: the Layout
   cell names `planMeta.formTemplate` (threaded into `rowsForFeatures` / `rowsForWidgets` from `renderDesignSpec`'s
   `opts`) and instructs the builder to read that template's merged bundle on-stand before writing — the one check
   that can be performed where clio and the stand exist. The flag still drives every NON-guided row, which is what
   it is honest for. Deciding the verdict here would need a measured per-template capability table, and an
   unmeasured template would be a guess either way; the instruction is correct for every template, measured or not.

   The id is a CROSS-REPO CONTRACT — an entry in `requirements.itemIds[]` in clio-knowledge's `bundle-source.json`.
   Renaming it there without renaming it here produces a plan that points at nothing, which is why the engine tests
   spell the literal out rather than importing this constant. Only RUNTIME consumption needs the clio release that
   carries the item; the plan needs the id alone.                                                                  */
export const STANDARD_COMPONENTS_GUIDANCE_ID = "page-modification-standard-components";
// The companion artifact an attachments component is inert without: it is what the component reads its records
// from, so a page carrying the component and not this lists nothing — and a gate that counted only the component
// would call that page done. The measured creation-flow page declares it in its OWN model configuration even though
// it MERGED onto a template-shipped container, so it is the page's deliverable whichever path the component took.
// This is a deliverable NAME, not one of the property values: the plan has to be able to say WHICH artifact is owed
// and `--verify` has to be able to gate it. Its SHAPE — the entity it binds, its scope, its attribute — stays in
// the guidance item, with everything else the builder configures.
export const ATTACHMENTS_DATA_SOURCE = "AttachmentListDS";
// The features that item covers, by the same `meta.feature` name the rows above carry. A feature absent from this
// set gets no route: Approvals and Communication options have their own recipes elsewhere, and pointing them at an
// item that says nothing about them would be a false instruction.
const GUIDED_FEATURES = new Set([FEATURE_ATTACHMENTS, FEATURE_FEED]);
export function featureGuidanceId(featureName) {
  return GUIDED_FEATURES.has(featureName) ? STANDARD_COMPONENTS_GUIDANCE_ID : null;
}
// Feed reaches the plan as a WIDGET (keyed by its classic container) while Attachments reaches it as a standard
// FEATURE — one row, two consumers, as the ESNFeedContainer row's own comment says. So the widget's rendered label
// is resolved back to the feature name THROUGH THAT ROW rather than by a hand-kept second list: a row that carries
// both `meta.feature` and `meta.widgets` is exactly the pair, and a rename on either side moves both at once.
const WIDGET_FEATURE = Object.freeze(Object.fromEntries(MAPPING_ROWS
  .filter((r) => r.meta?.feature && Array.isArray(r.meta.widgets))
  .flatMap((r) => r.meta.widgets.map((w) => [w.widget, r.meta.feature]))));
// The standard feature a widget label stands for, or null for a widget that is no standard feature.
export const widgetFeature = (widgetLabel) => WIDGET_FEATURE[widgetLabel] || null;
export function widgetGuidanceId(widgetLabel) {
  return featureGuidanceId(widgetFeature(widgetLabel));
}

// The row for a bare itemType VALUE, with NO fallback of any kind — `undefined` means the table has no entry for
// that member. This is what lets a golden witness the 29-member coverage instead of leaving it to a reader's
// tally: every convenience accessor above returns something truthy for a member nobody listed.
export function rowForItemType(itemType) {
  return MAPPING_ROWS.find(r => r.match.by === MATCH.ITEM_TYPE && r.match.itemType === itemType);
}

// ---- DERIVED VIEWS of the moved catalogs -------------------------------------------------------------------
// The mapper's widget / profile-card / card-action builders consume these shapes. They are BUILT FROM the rows, so
// the data has one home and the builders did not have to be rewritten around a new shape.
// Each widget def carries its ROW's `templateProvided` down with it, so the design spec does not infer template
// provision from the CLASSIC side — "this came from the Classic base template" — and print "provided by the
// Freedom template" for Feed, whose row says `templateProvided: false`. A live run believed the spec, shipped a
// form page with no Feed, and the gap surfaced at verify: a 21-minute user question and a second sub-agent.
export function widgetsByMatch(by) {
  return Object.fromEntries(MAPPING_ROWS.filter((r) => r.match.by === by && r.meta?.widgets)
    .map((r) => [r.match[by], r.meta.widgets.map((w) => ({ templateProvided: r.meta.templateProvided ?? null, ...w }))]));
}
export function profileCardsByEntity() {
  return Object.fromEntries(MAPPING_ROWS.filter((r) => r.match.by === MATCH.PROFILE_ENTITY)
    .map((r) => [r.match.profileEntity, r.meta.profileCard]));
}
export function knownCardActions() {
  return new Set(MAPPING_ROWS.filter((r) => r.meta?.cardAction).map((r) => r.meta.cardAction));
}
// Card action name → the on-stand signal key that decides whether it is built (`PrintButton` → `printables`,
// `ProcessButton` → `processes`).
export function cardActionSignals() {
  return new Map(MAPPING_ROWS.filter((r) => r.meta?.cardAction && r.meta.signal).map((r) => [r.meta.cardAction, r.meta.signal]));
}

// The Freedom types accepted for a PLANNED component type: the type itself, plus any row whose real component
// `satisfies` that (legacy) name. This is the one home for the analog knowledge, like the rest of the
// table, rather than an interim copy of its own.
export function analogsOf(plannedType) {
  return MAPPING_ROWS.filter((r) => (r.verify?.satisfies || []).includes(plannedType))
    .map((r) => r.verify.componentType);
}
// Every legacy name any row claims to satisfy — so a check can assert they are names the registry does NOT carry.
export function satisfiedLegacyTypes() {
  return [...new Set(MAPPING_ROWS.flatMap((r) => r.verify?.satisfies || []))];
}

// The `crt.*` component type a row NAMES as its Freedom target — the thing it emits (`target.componentType`) with the
// thing the built page is gated on (`verify.componentType`) as the fallback. Exported as the ONE resolver so the gate
// lookup below, `gateConflicts`/`gateShapeIssues`, the registry-side check, and any future reader agree on where a
// row's real type lives AND on the emit-over-verify precedence (RC-7) — a second private copy that reordered
// these would silently attach a gate to a different type than `--verify` gates on.
export const rowComponentType = (r) => r?.target?.componentType || r?.verify?.componentType || null;

// The structured gate intent for a component type, resolved BY KIND from the shared rows. This is the
// typed replacement for reading a package/feature prerequisite out of a row's prose: given a `crt.*` type, return
// the `{ kind, id?, feature? }` a row records for it, or null. A null answer is meaningful — it says "no row gates
// this type", which the registry guidance reads as "not a package-install away" (a real component simply absent on
// the target, or a fabricated name), as opposed to a gated composite an install/enable can recover.
export function gateForComponentType(type) {
  if (typeof type !== "string" || !type) return null;
  for (const r of MAPPING_ROWS) {
    if (r.gate && rowComponentType(r) === type) return r.gate;
  }
  return null;
}

// The ONE-GATE-PER-TYPE invariant. `gateForComponentType` returns the FIRST matching row's gate, so two
// rows carrying DIFFERENT gates for the same component type would let array order silently decide the winner.
// Repeating a type with the SAME gate is legal and expected — the Communication-options schema row and the entity
// fallback row both carry `COMMS_GATE` — so the invariant is one-gate-VALUE-per-type, not one-row-per-type; only a
// DIVERGENT gate for a single type is a defect. `validateTable` folds these into its errors so the CI table check
// fails on a conflict rather than a build resolving a stale gate. Returns one finding per conflicting type.
// Key-order-independent identity of a gate value (RC-8): key on the fields themselves, not `JSON.stringify`,
// which is key-INSERTION-order sensitive — an inline-constructed `{ id, kind }` (which `gateShapeIssues` accepts,
// since it keys on a Set) would hash differently from the constructor's `{ kind, id }` and read as a spurious
// conflict. Safe direction only today, but this removes the foot-gun for any future inline gate.
const gateKey = (g) => `${g?.kind ?? ""}|${g?.id ?? ""}|${g?.feature ?? ""}`;
export function gateConflicts(rows = MAPPING_ROWS) {
  const byType = new Map();                       // componentType -> Map(gateKey -> gate)
  for (const r of rows) {
    if (!r.gate) continue;
    const t = rowComponentType(r);
    if (!t) continue;
    let seen = byType.get(t);
    if (!seen) { seen = new Map(); byType.set(t, seen); }
    seen.set(gateKey(r.gate), r.gate);
  }
  const out = [];
  for (const [componentType, gates] of byType) {
    if (gates.size > 1) out.push({ kind: "gate-conflict", componentType, gates: [...gates.values()] });
  }
  return out;
}

// The GATE SHAPE contract. `gateConflicts` catches ONE silent-wrong-gate mode — two divergent
// gates for a type — and left its sibling unchecked: a MALFORMED gate. Both are silent-wrong in the same way. A gate
// whose `id` key is mistyped (`{ kind: "composite", package: "X" }`) reaches `registrySettleGuidance` as an id-less
// gate and gets the "fix the mapping or the plan, re-plan" dead end — the exact message the by-kind branch exists to
// REMOVE for a gated component. So the shape is a table-level HARD error too, folded into `validateTable().errors`
// next to `gate-conflict`. It runs on EVERY row carrying a gate (not only emitters), because a malformed gate is a
// defect wherever it sits.
//
// The check permits exactly what the guidance READS, not everything `GATE_KIND` names: `COMPOSITE` is the only kind
// any row produces and the only one `registrySettleGuidance` branches on, so a row carrying `COMPONENT` /
// `COMPOSITE_ONLY` would validate while silently falling through to the generic guidance — a new two-truths in place
// of the one this closes. Those two values are RESERVED: give them a guidance branch first, then widen this check.
// Keys are closed for the same reason a mistyped `package` must not pass — an unknown key is a typo, not an
// extension point.
const GATE_KEYS = new Set(["kind", "id", "feature"]);
const nonEmptyString = (v) => typeof v === "string" && v.length > 0;
const backticked = (k) => `\`${k}\``;              // named so the message below is not a nested template (Sonar S4624)
export function gateShapeIssues(rows = MAPPING_ROWS) {
  const out = [];
  for (const r of rows) {
    const g = r?.gate;
    if (g == null) continue;                        // no gate is the normal case, not a defect
    const componentType = rowComponentType(r);
    const bad = (why) => out.push({ kind: "gate-shape", componentType, gate: g, why });
    if (typeof g !== "object" || Array.isArray(g)) { bad("a gate must be an object"); continue; }
    const stray = Object.keys(g).filter((k) => !GATE_KEYS.has(k));
    const strayList = stray.map(backticked).join(", ");
    if (stray.length) bad(`unknown gate key(s) ${strayList} — a mistyped key is read as an ABSENT one`);
    if (g.kind !== GATE_KIND.COMPOSITE)
      bad(`gate kind \`${String(g.kind)}\` is not read by the guidance — \`${GATE_KIND.COMPOSITE}\` is the only kind a row may carry today`);
    else if (!nonEmptyString(g.id)) bad(`a \`${GATE_KIND.COMPOSITE}\` gate needs a non-empty string \`id\` (the package to install)`);
    if ("feature" in g && !nonEmptyString(g.feature)) bad("a gate's `feature`, when present, must be a non-empty string");
  }
  return out;
}


// ---- LIST-PAGE VOCABULARY ---------------------------------------------------------------------
//
// A SECOND, SMALLER TABLE, read ONLY by the section-view mapper. The rows above answer "what does this classic
// element become on a Freedom FORM page"; these answer the same question for a LIST page, and for the same
// `itemType` the two answers genuinely differ. A GRID on a record page is an editable-grid detail with no
// confirmed Freedom target (`TIER.DECISION` above, deliberately); a GRID on a section IS the list, and
// `buildListChangeSet` already builds it as `DataTable`. One row cannot hold both readings.
//
// WHY NOT MUTATE THE SHARED ROWS: flipping `byItemType(VIEW_ITEM_TYPE.GRID)` to `ROLE.MAPPED` would change
// `mapUnmappedDrop` and the member ledger for record-page grids too — a behaviour change nobody asked for, on a
// surface this ticket does not touch. Keeping the list reading in its own table is what lets the section gain a
// mapping without the form losing one.
//
// NO FABRICATED COMPONENT TYPES. Not one row here names a `crt.*`. The list surfaces already have their builder
// (`buildListChangeSet` owns the grid, its columns and the quick filters), and for a command-bar button or a row
// action no built Freedom page has been measured — so the element's FACTS are published and the control is
// resolved on-stand. A type picked out of the component registry because it happens to exist there would read
// exactly like a measured one; the registry gate validates the types we DO name, it cannot catch an invented one.

// Which list surface an element belongs to. `UNRESOLVED` is a real answer, not a failure: it means the element is
// section-declared but sits under no recognised list anchor, and the mapper raises it as a named open item
// instead of guessing a home for it.
export const LIST_REGION = {
  GRID: "grid",                 // the list itself — `buildListChangeSet` builds it as `DataTable`
  ROW_ACTIONS: "row-actions",   // per-row commands (`activeRowActions` on the grid)
  COMMAND_BAR: "command-bar",   // the button strip above the list
  FILTER_BAR: "filter-bar",     // the quick-filter area
  UNRESOLVED: "unresolved",
};

// The grid's own element name in every classic section body measured so far, and the `propertyName` its per-row
// commands are inserted under. Named here rather than inline in the mapper so the section mapper and every later
// reader agree on one spelling.
export const LIST_GRID_ELEMENT = "DataGrid";
export const LIST_ROW_ACTIONS_PROPERTY = "activeRowActions";

// A container's list region, from its NAME. This is a SHAPE rule, and it is stated as one because there is no
// enumerable list of classic container names to match exactly: `BaseDataView` [`CrtUIPlatform7x`] defines the
// base set, a product package may add its own, and the engine has to classify a name it has never seen.
//   * `...ActionButtons...` — measured: `CombinedModeActionButtonsCardLeftContainer` (both the Leads and the
//     Opportunities command-bar button land there) and the `SeparateModeActionButtons*` family beside it.
//   * `...Filter...` — the quick-filter area.
// A name matching NEITHER returns null, which the caller turns into a named open item. The asymmetry is
// deliberate: a wrong region silently rebuilds the element in the wrong place, an unresolved one asks.
export function listRegionForContainer(name) {
  const n = String(name || "");
  if (!n) return null;
  if (n === LIST_GRID_ELEMENT) return LIST_REGION.GRID;
  if (n.includes("ActionButtons")) return LIST_REGION.COMMAND_BAR;
  if (n.includes("Filter")) return LIST_REGION.FILTER_BAR;
  return null;
}

// What the list mapper does with an element OF THIS KIND once its region is known. `ownedBy` names the producer,
// exactly as it does above; `LIST_OWNER` is the new one — "`buildListChangeSet` emits it, from the facts this row
// hands over". `target` is null on every row, for the reason stated at the top of this block.
export const LIST_OWNER = "list-changeset";
const listRow = (itemType, rest) => row({ match: { by: MATCH.ITEM_TYPE, itemType }, target: null, ...rest });
const LIST_ROWS = [
  // The grid IS the list page. Absorbed by the surface `buildListChangeSet` already owns (`LIST_GRID` =
  // `DataTable`, its `values.columns[]` merge and the `PDS_*` view-model attributes), so the element emits nothing
  // of its own and needs no component type — but it is not UNMAPPED, because the engine really does build a
  // Freedom equivalent for it.
  listRow(VIEW_ITEM_TYPE.GRID, { role: ROLE.MAPPED, tier: TIER.AUTO, ownedBy: LIST_OWNER, uiShape: "list",
    notes: "On a SECTION this is the list itself, not an editable-grid detail: `buildListChangeSet` already emits it as `DataTable` with the section's columns and quick filters. Configuration it carries that the engine models on no field (`controlColumnName`, `applyControlConfig`, `controlCellClass`) is raised as a `list-grid-config` open item rather than folded into that merge." }),
  // A command-bar button. Tier B for the same reason the form-page BUTTON row is: the view is derivable, the click
  // handler is imperative and becomes a stub. No `crt.Button` here though — WHERE a list-page button goes on the
  // Freedom command bar has not been measured, and the command-bar table already says so on every row.
  listRow(VIEW_ITEM_TYPE.BUTTON, { role: ROLE.MAPPED, tier: TIER.VIEW_ONLY, ownedBy: LIST_OWNER, uiShape: "component",
    notes: "Reaches `listChangeSet.commandBarActions` carrying its caption, its source package and its condition WITH the property that condition binds (`visible` vs `enabled`) — porting an `enabled` condition as a visibility rule, or dropping it, is a behaviour change. The Freedom control and its place on the command bar are resolved on-stand." }),
  // Menus fold into the owning button, exactly as on the form page — one reading of the classic menu idiom, not two.
  listRow(VIEW_ITEM_TYPE.MENU, { role: ROLE.MAPPED, tier: TIER.AUTO, ownedBy: OWNER.FOLDED,
    notes: "A wrapper: it contributes its items to the owning command-bar button and emits nothing of its own." }),
  listRow(VIEW_ITEM_TYPE.MENU_ITEM, { role: ROLE.MAPPED, tier: TIER.VIEW_ONLY, ownedBy: OWNER.FOLDED,
    notes: "Folds into the owning button's menu; its click stays imperative, like every other classic handler." }),
  listRow(VIEW_ITEM_TYPE.MENU_SEPARATOR, { role: ROLE.DECOR, tier: TIER.AUTO, ownedBy: OWNER.CHROME,
    notes: "A group boundary inside a menu — it carries no migration answer of its own." }),
  // A container is layout. Structural only when its subtree produced something; an empty one still surfaces, which
  // is the same rule the form path applies (`ROLE.CONTAINER`).
  listRow(VIEW_ITEM_TYPE.CONTAINER, { role: ROLE.CONTAINER, tier: TIER.AUTO, ownedBy: OWNER.CONTAINER,
    notes: "The classic list containers (command bar, filter area) have fixed Freedom counterparts the list page already provides — the container is not rebuilt, its CHILDREN are placed." }),
  listRow(VIEW_ITEM_TYPE.LABEL, { role: ROLE.MAPPED, tier: TIER.AUTO, ownedBy: LIST_OWNER, uiShape: "component",
    notes: "Author-written copy on the list chrome; carried with its caption so it is not lost, its placement resolved on-stand like the buttons beside it." }),
];
const LIST_ROW_BY_ITEM_TYPE = new Map(LIST_ROWS.map((r) => [r.match.itemType, r]));

// The list reading of `itemType`, or `null` when this table has none — which is NOT the same as the `TIER.DECISION`
// rows above. Null means "this element kind has no list reading at all", and the caller raises it as a named open
// item naming the kind; a silent fallback to the FORM row would place a record-page element on a list.
export function listRowForItemType(itemType) {
  if (itemType == null) return null;
  return LIST_ROW_BY_ITEM_TYPE.get(itemType) || null;
}
