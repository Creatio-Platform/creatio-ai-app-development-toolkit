// PREVIEW PAGE. A Classic mini page serves its view mode — the card shown on hover over a record link — from the
// same schema as its add form. The run reads that view mode from the mini page's bundle, raises a question when the
// schema shows a card, and, on the user's `build`, plans a Freedom UI `PreviewPage` schema on
// `BasePreviewPageTemplate` bound to the object through the RelatedPage addon key `PreviewPageSchemaUId`.
// The card's header, actions, local time and empty-field hiding have no Freedom UI target in the preview contract:
// they are listed as open rows, never mapped onto a made-up component.
// The real captured `ContactMiniPage` (fixtures/contactminipage) is the view-mode source: name in the header, avatar,
// job/account fields bound to `isViewMode`, Call/Email/LinkedEntities menus, the local time and an owner shown by
// page code.
// Imported and run by `run-mapper.mjs`, which hands it its `check` and the shared fixtures so the tally stays one number.
import fs from "node:fs";
import path from "node:path";
import { buttonDecor, HEADER_BUTTON_ICONS, declaredModes, extendedMenus, readViewMode, resolvePreviewPage, previewPagePlanLines, previewPageRows, previewMappingRows,
  previewSchemaName, PREVIEW_TEMPLATE, PREVIEW_PAGE_PREFIX, PREVIEW_OPEN, PREVIEW_PROVISIONAL, PREVIEW_PAGE_CODE, FIELD_VIEW }
  from "../../skills/classic-to-freedom-migration/engine/preview-page.mjs";
import { PLAN_QUESTION_KINDS } from "../../skills/classic-to-freedom-migration/engine/plan-questions.mjs";
import { parseDecisionRecords } from "../../skills/classic-to-freedom-migration/engine/directives.mjs";
import { checklistGroups, renderVerify, esc as planEsc } from "../../skills/classic-to-freedom-migration/engine/designspec.mjs";
import { buildTaskSet } from "../../skills/classic-to-freedom-migration/engine/tasks.mjs";

const SCHEMA = "ContactMiniPage";
const QID = `${PREVIEW_PAGE_PREFIX}${SCHEMA}`;

export function runPreviewPageChecks({ check, runMigration, checklistOpts, CLEAN_SEED, FIX }) {
  const contact = JSON.parse(fs.readFileSync(path.join(FIX, "contactminipage", "manifest.json"), "utf8"));
  const bundle = { entity: "Contact", seed: contact.seed, schemas: contact.schemas, entityColumns: contact.entityColumns };
  const ROOT = [{ pkg: "P", body: 'define("ContactPageV2",[],function(){return{entitySchemaName:"Contact",diff:[{operation:"insert",name:"Name",parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"Name"}}]};});' }];
  const SECTION = [{ pkg: "P", body: 'define("ContactSectionV2",[],function(){return{entitySchemaName:"Contact",methods:{},diff:[]};});' }];
  const manifest = (extra = {}) => ({ entity: "Contact", seed: CLEAN_SEED, schemas: ROOT, section: SECTION,
    addRecordMiniPage: { schema: SCHEMA }, miniPageSchemas: { [SCHEMA]: bundle }, ...extra });
  const bodies = contact.schemas.map((s) => s.body);

  // Reading the view mode from the raw layers.
  check("preview page: `MiniPageModes` is read from the top layer that declares it, and an undeclared one is null",
    () => declaredModes(bodies).join() === "view,add" && declaredModes(["define('X',[],function(){return{};});"]) === null
      && declaredModes(['attributes:{"MiniPageModes":{"value":[Terrasoft.ConfigurationEnums.CardOperation.VIEW]}}', 'attributes:{"MiniPageModes":{"value":[Terrasoft.ConfigurationEnums.CardOperation.ADD]}}']).join() === "add",
    () => declaredModes(bodies));
  check("preview page: the Call, Email and LinkedEntities menus are read with the columns whose contacts they offer",
    () => { const m = Object.fromEntries(extendedMenus(bodies).map((x) => [x.kind, x.columns.join()]));
      return m.Call === "CurrentContact,Owner" && m.Email === "CurrentContact,Owner" && m.LinkedEntities === "CurrentContact"; },
    () => extendedMenus(bodies));

  // The run: the add mini page also shows the card, so the question is raised without a declaration.
  const open = runMigration(manifest());
  const pp = open.previewPage;
  const kinds = (pp?.items || []).map((i) => `${i.name}:${i.kind}`);
  check("preview page: the folded add mini page that shows a card is read as the view-mode source, from the schema's own modes",
    () => pp?.shows === true && pp.declared === false && pp.schema === SCHEMA && pp.modesSource === "schema" && pp.modes.join() === "view,add"
      && pp.target === previewSchemaName("Contact") && pp.target === "Contact_PreviewPage",
    () => pp);
  check("preview page: the card's items are the view-mode ones — header name, avatar, view fields, local time — and no add/edit input reaches it",
    () => ["NameInHeader:header-name", "MiniPhoto:avatar", "JobInViewMode:field", "AccountInViewMode:field", "Owner:field", "TimezoneMiniContactPage:timezone"].every((k) => kinds.includes(k))
      && !["Name", "Type", "JobTitle", "Email", "MobilePhone", "OwnerEdit", "CloseMiniPageButton", "ContactSource"].some((n) => kinds.some((k) => k.startsWith(`${n}:`))),
    () => kinds);
  check("preview page: a container that only groups parsed items is not a card element; one that declares its controls inline is",
    () => !kinds.some((k) => /^(PhotoContainer|JobInfoContainer):/.test(k)) && kinds.includes("ContactButtonsContainer:inline-controls"),
    () => kinds);
  const q = (open.planQuestions?.questions || []).find((x) => x.id === QID);
  check("preview page: the engine raises the hover-card question, and unanswered it keeps the plan from approval",
    () => q?.kind === "preview-page" && PLAN_QUESTION_KINDS[q.kind] === "Hover preview card"
      && /Build a Freedom UI preview page Contact_PreviewPage on BasePreviewPageTemplate/.test(q.question)
      && open.planQuestions.open.includes(QID),
    () => ({ q, open: open.planQuestions?.open }));
  check("preview page: the plan names the source, the target template, the binding key and the open decision",
    () => /### Preview page \(hover card\)/.test(open.plan)
      && open.plan.includes(`\`Contact_PreviewPage\` on \`${PREVIEW_TEMPLATE.name}\``)
      && open.plan.includes(`\`${PREVIEW_TEMPLATE.bindingKey}\` in the same addon write that carries the object's \`Pages\``)
      && /\*\*Decision:\*\* ⚠ OPEN/.test(open.plan),
    () => open.plan.split("\n").filter((l) => /Preview|Decision|Freedom target/.test(l)).join("\n"));
  const rows = pp?.rows || [];
  const status = (re) => rows.find(([c]) => re.test(c))?.[2];
  const target = (re) => rows.find(([c]) => re.test(c))?.[1] || "";
  check("preview page: fields and empty-field hiding map to field views provisionally, a field shown by page code is marked so, and the header, menus and local time stay open",
    () => status(/^Field `Account`/) === PREVIEW_PROVISIONAL && target(/^Field `Account`/).startsWith(`\`${FIELD_VIEW}\` bound to \`$Account\``)
      && status(/^Empty fields hidden/) === PREVIEW_PROVISIONAL && target(/^Empty fields hidden/).includes(FIELD_VIEW)
      && status(/^Header: record name `Name`/) === PREVIEW_OPEN
      && status(/^Field `Owner` shown when `isOwnerExist`/) === PREVIEW_PAGE_CODE
      && [/^Header: avatar/, /^Local time/, /^Action menu Call/, /^Action menu Email/, /^Action menu Linked records/].every((re) => status(re) === PREVIEW_OPEN),
    () => rows);
  check("preview page: no row names a converter Freedom UI does not have",
    () => !/IsNotEmpty/.test(open.plan) && !rows.some((r) => /IsNotEmpty/.test(r.join(" "))), () => rows);
  check("preview page: an unanswered question plans no preview deliverable",
    () => previewPageRows(pp).length === 0
      && !/"page:preview/.test(JSON.stringify(checklistGroups(open, checklistOpts(manifest())))),
    () => previewPageRows(pp));

  // Answered.
  const decisions = new Map([["D1", "Hover preview card"]]);
  const records = parseDecisionRecords("# Contact — decisions\n\n## D1 — Hover preview card\n- Kind: answer\n- Decided by: user\n- Quote: \"Build it.\"\n");
  const answered = (choice) => runMigration(manifest({ planQuestions: [{ id: QID, answer: "D1", ...(choice ? { choice } : {}) }] }), { decisions, decisionRecords: records });
  const built = answered("build");
  check("preview page: answered `build`, the question is closed and the plan says so",
    () => built.planQuestions.open.length === 0 && built.planQuestions.issues.length === 0 && built.previewPage.choice === "build"
      && /\*\*Decision:\*\* build it/.test(built.plan),
    () => built.planQuestions);
  const rowOf = (name) => built.previewPage.rows.find(([c]) => c.includes("`" + name + "`")) || [];
  check("preview page: a header button is read with its Classic image and the column its extended menu serves",
    () => { const d = buttonDecor(bodies); return d.get("CurrentContactCallButton")?.image === "CallButtonImage" && d.get("CurrentContactCallButton").menu === "Call"
      && d.get("CurrentContactCallButton").menuColumn === "CurrentContact" && d.get("OwnerEmailButton")?.menuColumn === "Owner"
      && d.get("CurrentContactLinkedEntityButton")?.image === "AddButtonImage"; },
    () => [...buttonDecor(bodies)]);
  check("preview page: the record's Call and Email menu buttons map to icon-only `crt.CommunicationMenuButton`s in the header, the icon matched to the Classic image and the caption kept as the tooltip",
    () => { const [, call, cs] = rowOf("CurrentContactCallButton"); const [, mail] = rowOf("CurrentContactEmailButton");
      return cs === PREVIEW_PROVISIONAL && call.includes("icon-only `crt.CommunicationMenuButton` in `ActionButtonsContainer`") && call.includes('`iconPosition: "only-icon"`')
        && call.includes('`icon: "call-button-icon"`') && call.includes("caption kept as the tooltip") && call.includes('`recordId: "$Id"`')
        && mail.includes('`icon: "email-button-icon"`') && mail.includes('`kind: "email"`'); },
    () => built.previewPage.rows);
  check("preview page: the Linked records button is an icon-only menu `crt.Button` with `add-button-icon`, its menu items open",
    () => { const [, t, st] = rowOf("CurrentContactLinkedEntityButton"); return st === PREVIEW_OPEN && t.includes("icon-only `crt.Button` in `ActionButtonsContainer`")
      && t.includes('`icon: "add-button-icon"`') && t.includes('`clickMode: "menu"`') && t.includes("its menu items: target component not defined"); },
    () => rowOf("CurrentContactLinkedEntityButton"));
  check("preview page: a lookup's menu button stays icon-only but is bound to its column and is not placed in the header",
    () => { const [c, t, st] = rowOf("OwnerCallButton"); return st === PREVIEW_OPEN && c.includes("of `Owner`") && t.includes('`recordId: "$Owner"`')
      && t.includes('`icon: "call-button-icon"`') && !t.includes("ActionButtonsContainer"); },
    () => rowOf("OwnerCallButton"));
  check("preview page: the open-record button is the template's own icon-only `OpenRecordButton`, never a second button",
    () => { const [[c, t, st]] = previewMappingRows({ items: [{ name: "OpenCurrentEntityPage", kind: "open-page", image: "OpenCurrentEntityPageImage" }], menus: [] });
      return c.startsWith("Open the full record page") && t.includes("`OpenRecordButton`") && t.includes("open-button-icon") && t.includes("add no button of your own") && st === PREVIEW_PROVISIONAL; },
    () => previewMappingRows({ items: [{ name: "OpenCurrentEntityPage", kind: "open-page" }], menus: [] }));
  const STATUS = 'define("UsrActMiniPage",[],function(){return{entitySchemaName:"Activity",attributes:{"MiniPageModes":{"value":[Terrasoft.ConfigurationEnums.CardOperation.VIEW]}},diff:['
    + '{"operation":"insert","name":"HeaderContainer","parentName":"MiniPage","propertyName":"items","values":{"itemType":Terrasoft.ViewItemType.CONTAINER,"items":[]}},'
    + '{"operation":"insert","name":"CompleteButton","parentName":"HeaderContainer","propertyName":"items","values":{"itemType":Terrasoft.ViewItemType.BUTTON,"imageConfig":{"bindTo":"Resources.Images.CompleteResultButtonImage"},"click":{"bindTo":"onChangeStatusButtonClick"},"tag":"Done","visible":{"bindTo":"isViewMode"}}},'
    + '{"operation":"insert","name":"PlainButton","parentName":"HeaderContainer","propertyName":"items","values":{"itemType":Terrasoft.ViewItemType.BUTTON,"click":{"bindTo":"onPlain"},"visible":{"bindTo":"isViewMode"}}}]};});';
  const act = readViewMode({ bodies: [STATUS], eff: { items: {
    CompleteButton: { name: "CompleteButton", parent: "HeaderContainer", itemType: 5, handlers: { click: "onChangeStatusButtonClick", visible: "isViewMode" }, tag: "Done" },
    PlainButton: { name: "PlainButton", parent: "HeaderContainer", itemType: 5, handlers: { click: "onPlain", visible: "isViewMode" } } } } });
  const actRows = previewMappingRows({ ...act, menus: [] });
  check("preview page: a Classic image with no matched Freedom UI icon asks for an existing one, and a button with no image is still icon-only — no icon is guessed",
    () => { const done = actRows.find(([c]) => c.includes("`CompleteButton`"))?.[1] || ""; const plain = actRows.find(([c]) => c.includes("`PlainButton`"))?.[1] || "";
      return !("CompleteResultButtonImage" in HEADER_BUTTON_ICONS) && done.includes('`iconPosition: "only-icon"`')
        && done.includes("pick the existing Freedom UI icon for Classic image `CompleteResultButtonImage`") && !/icon: "/.test(done)
        && plain.includes('`iconPosition: "only-icon"`') && plain.includes("the Classic button has no image"); },
    () => actRows);
  const ids = previewPageRows(built.previewPage).map((r) => r.deliverableId);
  const machine = previewPageRows(built.previewPage).filter((r) => r.vk);
  check("preview page: `build` plans the template, the page and its binding, each an on-stand check with its own evidence key",
    () => ids.slice(0, 3).join() === "page:preview-template,page:preview,page:preview-binding"
      && machine.map((r) => `${r.vk.type}:${r.vk.evidence}`).join() === "onstand:previewTemplatePresent,onstand:previewPageBuilt,onstand:previewPageWired",
    () => previewPageRows(built.previewPage));
  const openRow = previewPageRows(built.previewPage).find((r) => r.deliverableId === "page:preview-open");
  check("preview page: `build` adds one row with no evidence key that names every element without a target and every page-code field",
    () => !!openRow && !openRow.vk && /9 element\(s\) without a Freedom UI target/.test(openRow.label)
      && /Menu button `OwnerCallButton`/.test(openRow.label) && !/CurrentContactCallButton/.test(openRow.label) && /Header: avatar `MiniPhoto`/.test(openRow.label)
      && /Action menu Call/.test(openRow.label) && /1 field\(s\) shown by page code \(Field `Owner` shown when `isOwnerExist`\)/.test(openRow.label)
      && !/not folded/.test(openRow.label),
    () => openRow);
  const builtIds = JSON.stringify(checklistGroups(built, checklistOpts(manifest({ planQuestions: [{ id: QID, answer: "D1", choice: "build" }] }), { decisions, decisionRecords: records })));
  check("preview page: the `build` rows reach the checklist",
    () => ["page:preview-template", "page:preview", "page:preview-binding"].every((id) => builtIds.includes(`"${id}"`)),
    () => builtIds.slice(0, 400));
  const builtOpts = checklistOpts(manifest({ planQuestions: [{ id: QID, answer: "D1", choice: "build" }] }), { decisions, decisionRecords: records });
  const marks = (reachability) => Object.fromEntries(renderVerify(built, builtOpts, { pages: {}, reachability }).rows
    .filter((r) => /^Preview (template|page|card)/.test(r.deliverable || "")).map((r) => [r.deliverable.split(" ").slice(0, 3).join(" "), r.status]));
  const all = { previewTemplatePresent: true, previewPageBuilt: true, previewPageWired: true };
  check("preview page (verify): confirmed evidence closes the three machine rows, and the open-elements row still asks for a person's check",
    () => { const m = marks(all); return m["Preview template `BasePreviewPageTemplate`"] === "✅ Done" && m["Preview page `Contact_PreviewPage`"] === "✅ Done"
      && m["Preview page bound"] === "✅ Done" && /confirm/.test(m["Preview card elements"] || ""); },
    () => marks(all));
  check("preview page (verify): an unwired page is MISSING, and evidence nobody recorded is not Done",
    () => { const m = marks({ previewPageWired: false }); return m["Preview page bound"] === "❌ MISSING" && m["Preview page `Contact_PreviewPage`"] !== "✅ Done"
      && m["Preview template `BasePreviewPageTemplate`"] !== "✅ Done"; },
    () => marks({ previewPageWired: false }));
  const owners = buildTaskSet(built, builtOpts).tasks.filter((t) => (t.rows || []).some((r) => (r.deliverableId || "").startsWith("page:preview")));
  check("preview page (tasks): every preview row lands in exactly one task",
    () => owners.length === 1 && ["page:preview-template", "page:preview", "page:preview-binding", "page:preview-open"]
      .every((id) => owners[0].rows.filter((r) => r.deliverableId === id).length === 1),
    () => owners.map((t) => [t.id, t.artifact, (t.rows || []).map((r) => r.deliverableId)]));
  const skipped = answered("skip");
  check("preview page: answered `skip`, nothing is planned and the plan records the user's choice",
    () => skipped.planQuestions.open.length === 0 && previewPageRows(skipped.previewPage).length === 0
      && /\*\*Decision:\*\* not built — the user's answer \(`choice: skip`\)/.test(skipped.plan),
    () => skipped.plan.split("\n").filter((l) => /Decision/.test(l)));
  const noChoice = answered(null);
  check("preview page: an answer without its choice is refused — the choice is what the plan builds",
    () => noChoice.planQuestions.issues.some((x) => x.key === QID && /needs the option the user chose: `choice` `build` or `skip`/.test(x.problem)),
    () => noChoice.planQuestions.issues);
  const stray = runMigration(manifest({ planQuestions: [{ id: `${PREVIEW_PAGE_PREFIX}OtherMiniPage`, answer: "D1", choice: "build" }] }), { decisions, decisionRecords: records });
  check("preview page: an answer to a mini page the run did not read is refused — only the engine raises the question",
    () => stray.planQuestions.issues.some((x) => /no Classic mini page whose view mode shows a hover card/.test(x.problem)),
    () => stray.planQuestions.issues);

  // Declarations.
  const ADD_ONLY = 'define("AddOnlyMiniPage",[],function(){return{entitySchemaName:"Contact",attributes:{"MiniPageModes":{"value":[Terrasoft.ConfigurationEnums.CardOperation.ADD]}},diff:[]};});';
  const addOnly = { addRecordMiniPage: { schema: "AddOnlyMiniPage" }, miniPageSchemas: { AddOnlyMiniPage: { entity: "Contact", seed: contact.seed, schemas: [{ pkg: "P", body: ADD_ONLY }] } } };
  const none = runMigration(manifest({ ...addOnly, previewPage: false }));
  check("preview page: `previewPage: false` with an add mini page that shows no card is a clean absence — no question, one plan line",
    () => none.previewPage?.none === true && none.previewPage.contradictedBy === null
      && !(none.planQuestions?.questions || []).some((x) => x.id.startsWith(PREVIEW_PAGE_PREFIX))
      && !none.structure.issues.some((x) => x.includes("preview mini page"))
      && /none — the manifest records that the object has no Classic hover card/.test(none.plan) && !/verified on-stand/.test(none.plan),
    () => none.previewPage);
  const contradicted = runMigration(manifest({ previewPage: false }));
  check("preview page: `previewPage: false` against an assembled add mini page that shows a card makes the structure incomplete",
    () => contradicted.previewPage?.contradictedBy === SCHEMA && contradicted.structure.complete === false
      && contradicted.structure.issues.some((x) => x.includes(`preview mini page '${SCHEMA}': manifest.previewPage is false, but its view mode shows a hover card`))
      && /`manifest.previewPage: false` is contradicted/.test(contradicted.plan) && !/none — the manifest records/.test(contradicted.plan),
    () => ({ pp: contradicted.previewPage, issues: contradicted.structure.issues }));
  const other = runMigration(manifest({ previewPage: { schema: "AddOnlyMiniPage" }, miniPageSchemas: { [SCHEMA]: bundle, AddOnlyMiniPage: addOnly.miniPageSchemas.AddOnlyMiniPage } }));
  check("preview page: a declaration of another schema wins, and the add mini page's own card is named in the plan",
    () => other.previewPage?.schema === "AddOnlyMiniPage" && other.previewPage.otherCard === SCHEMA
      && /The add mini page `ContactMiniPage` shows a hover card too; this plan migrates only the declared `AddOnlyMiniPage`/.test(other.plan),
    () => other.previewPage);
  const unassembled = runMigration(manifest({ previewPage: { schema: "ContactViewMiniPage" } }));
  check("preview page: a declared view-mode mini page whose bundle is missing makes the structure incomplete",
    () => unassembled.structure.complete === false && unassembled.structure.issues.some((s) => /preview mini page 'ContactViewMiniPage': NOT assembled/.test(s)),
    () => unassembled.structure.issues);
  const narrowed = runMigration(manifest({ previewPage: { schema: SCHEMA, modes: ["add"] } }));
  check("preview page: the registration's modes outrank the schema's own — a mini page registered for add only shows no card",
    () => narrowed.previewPage?.modesSource === "registration" && narrowed.previewPage.shows === false
      && !narrowed.planQuestions.questions.some((x) => x.id === QID) && /shows no view-mode item/.test(narrowed.plan),
    () => narrowed.previewPage);

  const cased = runMigration(manifest({ previewPage: { schema: SCHEMA, modes: ["View", "ADD"] } }));
  check("preview page: registration modes are matched case-insensitively — `View` still shows the card",
    () => cased.previewPage?.modeIssue === null && cased.previewPage.modes.join() === "view,add" && cased.previewPage.shows === true
      && cased.planQuestions.questions.some((x) => x.id === QID),
    () => cased.previewPage);
  const typo = runMigration(manifest({ previewPage: { schema: SCHEMA, modes: ["Veiw"] } }));
  check("preview page: an unknown registration mode makes the structure incomplete and names the raw value, instead of reading as no card",
    () => /unknown mode\(s\) "Veiw"/.test(typo.previewPage?.modeIssue || "") && typo.previewPage.shows === false
      && typo.structure.complete === false
      && typo.structure.issues.some((x) => x.includes(`preview mini page '${SCHEMA}': modes NOT read`) && x.includes('"Veiw"'))
      && /modes of Classic mini page `ContactMiniPage` were NOT read/.test(typo.plan),
    () => ({ pp: typo.previewPage, issues: typo.structure.issues }));
  const VIEW_LAYER = 'attributes:{"MiniPageModes":{"value":[Terrasoft.ConfigurationEnums.CardOperation.VIEW]}}';
  const odd = readViewMode({ bodies: [VIEW_LAYER, 'attributes:{"MiniPageModes":{"value":this.getModes()}}'], eff: null });
  const oddList = readViewMode({ bodies: [VIEW_LAYER, 'attributes:{"MiniPageModes":{"value":[modes.VIEW]}}'], eff: null });
  const emptyList = readViewMode({ bodies: [VIEW_LAYER, 'attributes:{"MiniPageModes":{"value":[]}}'], eff: null });
  check("preview page: a top-layer `MiniPageModes` that cannot be read is a mode issue — an older layer never stands in for it",
    () => odd.modeIssue?.includes("could not be read") && odd.modesSource === "schema" && odd.shows === false
      && oddList.modeIssue?.includes('"modes.VIEW"') && declaredModes([VIEW_LAYER, 'attributes:{"MiniPageModes":{"value":[modes.VIEW]}}']) === null
      && emptyList.modeIssue === null && emptyList.modes.length === 0 && emptyList.modesSource === "schema",
    () => ({ odd, oddList, emptyList }));
  const UNREAD = 'define("UnreadMiniPage",[],function(){return{entitySchemaName:"Contact",attributes:{"MiniPageModes":{"value":this.modes}},diff:[]};});';
  const unread = runMigration(manifest({ addRecordMiniPage: { schema: "UnreadMiniPage" }, miniPageSchemas: { UnreadMiniPage: { entity: "Contact", seed: contact.seed, schemas: [{ pkg: "P", body: UNREAD }] } } }));
  check("preview page: an add mini page whose modes cannot be read is reported even with no `previewPage` declaration",
    () => unread.previewPage?.modeIssue && unread.structure.issues.some((x) => x.includes("preview mini page 'UnreadMiniPage': modes NOT read")),
    () => ({ pp: unread.previewPage, issues: unread.structure.issues }));

  // A view-only mini page named in `previewPage`: a web link, Activity status buttons and a field shown through a
  // view-mode converter (show X, or Y when X is empty).
  const VIEW = 'define("UsrDealViewMiniPage",[],function(){return{entitySchemaName:"Contact",'
    + 'attributes:{"MiniPageModes":{"value":[Terrasoft.ConfigurationEnums.CardOperation.VIEW]}},diff:['
    + '{operation:"insert",name:"Web",parentName:"MiniPage",propertyName:"items",values:{itemType:Terrasoft.ViewItemType.HYPERLINK,caption:{bindTo:"Web"},click:{bindTo:"onExternalLinkClick"},visible:{bindTo:"isViewMode"}}},'
    + '{operation:"insert",name:"CompleteButton",parentName:"MiniPage",propertyName:"items",values:{itemType:Terrasoft.ViewItemType.BUTTON,click:{bindTo:"onChangeStatusButtonClick"},tag:"Done"}},'
    + '{operation:"insert",name:"Customer",parentName:"MiniPage",propertyName:"items",values:{bindTo:"Account",isMiniPageModelItem:true,visible:{bindTo:"Account",bindConfig:{converter:"isNotEmptyColumnVisibleInViewMode"}}}}'
    + ']};});';
  const viewOnly = runMigration(manifest({ previewPage: { schema: "UsrDealViewMiniPage" }, planQuestions: [{ id: `${PREVIEW_PAGE_PREFIX}UsrDealViewMiniPage`, answer: "D1", choice: "build" }],
    miniPageSchemas: { [SCHEMA]: bundle, UsrDealViewMiniPage: { entity: "Contact", seed: contact.seed, schemas: [{ pkg: "P", body: VIEW }] } } }), { decisions, decisionRecords: records });
  const vrows = viewOnly.previewPage?.rows || [];
  const vstatus = (re) => vrows.find(([c]) => re.test(c));
  check("preview page: a web link maps to a field view, and a status button is an open row naming the status it sets",
    () => vstatus(/^Web link `Web`/)?.[2] === PREVIEW_PROVISIONAL && vstatus(/^Web link `Web`/)?.[1].includes(FIELD_VIEW) && vstatus(/^Status action `CompleteButton` \(sets `Done`\)/)?.[2] === PREVIEW_OPEN,
    () => vrows);
  check("preview page: a field shown through a view-mode converter names the attribute and the converter, as page code",
    () => vstatus(/^Field `Account` shown when `Account` through `isNotEmptyColumnVisibleInViewMode`/)?.[2] === PREVIEW_PAGE_CODE
      && viewOnly.previewPage.items.find((i) => i.name === "Customer")?.viewBound === true,
    () => viewOnly.previewPage?.items);
  const viewOpen = previewPageRows(viewOnly.previewPage).find((r) => r.deliverableId === "page:preview-open");
  check("preview page: a mini page named only in `previewPage` is read, not folded — its open row says the conditions are read from the bundle",
    () => viewOnly.previewPage.declared === true && viewOnly.previewPage.folded === false && /not folded/.test(viewOpen?.label || ""),
    () => viewOpen);

  // Anti-vacuity: an add mini page with no view-mode binding and default modes raises nothing.
  const QUICK = 'define("QuickMiniPage",[],function(){return{entitySchemaName:"Contact",diff:[{operation:"insert",name:"Name",parentName:"MiniPage",propertyName:"items",values:{isMiniPageModelItem:true}}]};});';
  const plain = runMigration(manifest({ addRecordMiniPage: { schema: "QuickMiniPage" }, miniPageSchemas: { QuickMiniPage: { entity: "Contact", seed: contact.seed, schemas: [{ pkg: "P", body: QUICK }] } } }));
  check("preview page (anti-vacuity): an add mini page on the default modes with no view-mode binding raises no question and adds no block",
    () => plain.previewPage === null && !/### Preview page/.test(plain.plan) && !plain.planQuestions.questions.some((x) => x.id.startsWith(PREVIEW_PAGE_PREFIX)),
    () => plain.previewPage);
  check("preview page: a bundle with no merged layout, or no bundle at all, reads no card",
    () => readViewMode({ bodies, eff: null }).items.length === 0 && resolvePreviewPage({ decl: undefined, bundleOf: () => null, addMini: { schema: SCHEMA } }) === null,
    () => readViewMode({ bodies, eff: null }));
  const piped = previewPagePlanLines({ schema: "S", declared: true, shows: true, modes: ["view"], modesSource: "schema", target: "Contact_PreviewPage",
    choice: "build", rows: [["Field A|B", "target", PREVIEW_PROVISIONAL]] }, planEsc).find((l) => l.includes("Field A"));
  check("preview page: a pipe in a mapping-table cell is escaped once by the plan's own `esc`",
    () => piped.includes(String.raw`Field A\|B`) && !piped.includes(String.raw`A\\|B`) && piped.split(/(?<!\\)\|/).length === 5,
    () => piped);
  check("preview page: the plan block escapes the stand-derived text it prints",
    () => previewPagePlanLines({ unassembled: true, schema: "A|B" }, (s) => String(s).replaceAll("|", String.raw`\|`)).join("\n").includes(String.raw`A\|B`),
    () => previewPagePlanLines({ unassembled: true, schema: "A|B" }));
}
