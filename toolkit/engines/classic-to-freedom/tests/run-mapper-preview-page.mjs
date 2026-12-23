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
  from "../engine/preview-page.mjs";
import { PLAN_QUESTION_KINDS } from "../engine/plan-questions.mjs";
import { parseDecisionRecords } from "../engine/directives.mjs";
import { checklistGroups, renderVerify, esc as planEsc } from "../engine/designspec.mjs";
import { buildTaskSet } from "../engine/tasks.mjs";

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
  // A synthetic layer: its `attributes` and its diff operations, as the source text of a Classic mini page body.
  const layer = (attributes, diff = "") => `define("UsrMiniPage",["UsrMiniPageResources"],function(res){return{entitySchemaName:"Contact",attributes:{${attributes}},diff:[${diff}]};});`;
  const modesOf = (...names) => `"MiniPageModes":{"value":[${names.map((n) => "Terrasoft.ConfigurationEnums.CardOperation." + n).join(",")}]}`;
  const insert = (name, parentName, values) => `{operation:"insert",name:"${name}",parentName:"${parentName}",propertyName:"items",values:{${values}}}`;
  const VIEW_ITEM = 'visible:{bindTo:"isViewMode"}';
  const VIT = "itemType:Terrasoft.ViewItemType";

  // Reading the view mode from the raw layers.
  check("preview page: `MiniPageModes` is read from the top layer that declares it, and an undeclared one is null",
    () => declaredModes(bodies).join() === "view,add" && declaredModes(["define('X',[],function(){return{};});"]) === null
      && declaredModes([layer(modesOf("VIEW")), layer(modesOf("ADD"))]).join() === "add"
      && declaredModes([layer(`/* ${modesOf("ADD")}, */ ${modesOf("VIEW")}`)]).join() === "view",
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
  check("preview page: a container is not a card element; the controls it declares inline are elements of their own",
    () => !kinds.some((k) => /Container:/.test(k)) && ["CurrentContactCallButton", "CurrentContactEmailButton", "CurrentContactLinkedEntityButton", "OwnerCallButton", "OwnerEmailButton"]
      .every((n) => kinds.includes(`${n}:menu-button`)),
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
  check("preview page: fields and empty-field hiding map to field views provisionally, a field shown by page code is marked so, and the header and local time stay open",
    () => status(/^Field `Account`/) === PREVIEW_PROVISIONAL && target(/^Field `Account`/).startsWith(`\`${FIELD_VIEW}\` bound to \`$Account\``)
      && status(/^Empty fields hidden/) === PREVIEW_PROVISIONAL && target(/^Empty fields hidden/).includes(FIELD_VIEW)
      && status(/^Header: record name `Name`/) === PREVIEW_OPEN
      && status(/^Field `Owner` shown when `isOwnerExist`/) === PREVIEW_PAGE_CODE
      && [/^Header: avatar/, /^Local time/].every((re) => status(re) === PREVIEW_OPEN),
    () => rows);
  check("preview page: a field bound to a virtual attribute is page code — no column of the object holds the value",
    () => status(/^Field `JobViewValue` \(virtual attribute\)$/) === PREVIEW_PAGE_CODE && /page code fills the value/.test(target(/^Field `JobViewValue`/))
      && !/virtual attribute/.test(rows.find(([c]) => c.startsWith("Field `Account`"))?.[0]),
    () => rows);
  check("preview page: a menu the card's own buttons serve is no second element, and the question counts each button once",
    () => !rows.some(([c]) => c.startsWith("Action menu")) && pp.menus.length === 0 && /\(4 field\(s\), 7 other element\(s\);/.test(q.question),
    () => ({ rows, question: q?.question }));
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
  // One run of a mini page named only in `previewPage`, built from the synthetic layers given.
  const cardOf = (layers) => runMigration(manifest({ previewPage: { schema: "UsrMiniPage" },
    miniPageSchemas: { [SCHEMA]: bundle, UsrMiniPage: { entity: "Contact", seed: contact.seed, schemas: layers.map((body, i) => ({ pkg: `P${i}`, body })) } } }));
  const button = (name, rest) => `{name:"${name}",${VIT}.BUTTON,${rest}}`;
  const buttons = cardOf([layer(modesOf("VIEW"), [
    insert("OpenInView", "HeaderContainer", `${VIT}.BUTTON,imageConfig:{bindTo:"Resources.Images.OpenCurrentEntityPageImage"},click:{bindTo:"openCurrentEntityPage"}`),
    insert("InlineBox", "HeaderContainer", `${VIT}.CONTAINER,${VIEW_ITEM},items:[${[
      button("OpenInline", 'imageConfig:res.localizableImages.OpenCurrentEntityPageImage,click:{bindTo:"openCurrentEntityPage"}'),
      button("DoneInline", 'click:{bindTo:"onChangeStatusButtonClick"},tag:"Done"'),
      button("ApproveInline", 'caption:{bindTo:"Resources.Strings.Approve"},click:{bindTo:"onApprove"}'),
      button("OwnerCall", 'imageConfig:res.localizableImages.CallButtonImage,extendedMenu:{Name:"Call",Click:{bindTo:"prepareCallButtonMenu"},PropertyName:"Owner"}'),
      button("RemovedInline", 'click:{bindTo:"onRemoved"}'), button("HiddenInline", 'click:{bindTo:"onHidden"}'),
      button("MergedInline", 'click:{bindTo:"onChangeStatusButtonClick"},tag:"Done"')].join(",")}]`)].join(",")),
  layer("", '{operation:"remove",name:"RemovedInline"},{operation:"merge",name:"HiddenInline",values:{visible:false}},{operation:"merge",name:"MergedInline",values:{tag:"Cancel"}}')]).previewPage.rows;
  check("preview page: the open-record button is the template's own icon-only `OpenRecordButton`, never a second button",
    () => { const [c, t, st] = buttons.find(([x]) => x.includes("`OpenInView`")) || [];
      return c === "Open the full record page (`OpenInView`)" && t.includes("`OpenRecordButton`") && t.includes("open-button-icon") && t.includes("add no button of your own") && st === PREVIEW_PROVISIONAL; },
    () => buttons);
  check("preview page: a button a container declares inline is read by its click and tag as any other button, with or without an image",
    () => { const of = (n) => buttons.find(([x]) => x.includes("`" + n + "`")) || [];
      return of("OpenInline")[0] === "Open the full record page (`OpenInline`)" && of("OpenInline")[2] === PREVIEW_PROVISIONAL
        && of("DoneInline")[0] === "Status action `DoneInline` (sets `Done`)" && of("ApproveInline")[0] === "Button `ApproveInline`"; },
    () => buttons);
  check("preview page: an extended menu's column is read whatever the order of its keys — a lookup's Call button is never bound to the record itself",
    () => { const [c, t] = buttons.find(([x]) => x.includes("`OwnerCall`")) || []; return c?.includes("of `Owner`") && t.includes('`recordId: "$Owner"`'); },
    () => buttons);
  check("preview page: an inline button a higher layer removes or hides is not on the card, and one it merges keeps the rest of its settings",
    () => !buttons.some(([x]) => /`(RemovedInline|HiddenInline)`/.test(x)) && buttons.some(([x]) => x === "Status action `MergedInline` (sets `Cancel`)"),
    () => buttons);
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
  check("preview page: `build` adds one row with no evidence key that names every element without a target and every page-code element",
    () => !!openRow && !openRow.vk && /6 element\(s\) without a Freedom UI target/.test(openRow.label)
      && /Menu button `OwnerCallButton`/.test(openRow.label) && !/CurrentContactCallButton/.test(openRow.label) && /Header: avatar `MiniPhoto`/.test(openRow.label)
      && !/Action menu/.test(openRow.label) && /2 element\(s\) shown or filled by page code \(Field `JobViewValue` \(virtual attribute\); Field `Owner` shown when `isOwnerExist`\)/.test(openRow.label)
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
      && contradicted.structure.issues.some((x) => x.includes(`preview mini page '${SCHEMA}': manifest.previewPage is false, but its view mode shows a hover card`) && x.includes("record its modes there (manifest.previewPage: { schema, modes })"))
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
  const VIEW_LAYER = layer(modesOf("VIEW"));
  const ODD_LIST = layer('"MiniPageModes":{"value":[modes.VIEW]}');
  const odd = readViewMode({ bodies: [VIEW_LAYER, layer('"MiniPageModes":{"value":this.getModes()}')], eff: null });
  const oddList = readViewMode({ bodies: [VIEW_LAYER, ODD_LIST], eff: null });
  const emptyList = readViewMode({ bodies: [VIEW_LAYER, layer(modesOf())], eff: null });
  check("preview page: a top-layer `MiniPageModes` that cannot be read is a mode issue — an older layer never stands in for it",
    () => odd.modeIssue?.includes("could not be read") && odd.modesSource === "schema" && odd.shows === false
      && oddList.modeIssue?.includes('"modes.VIEW"') && declaredModes([VIEW_LAYER, ODD_LIST]) === null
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

  // Which items the view mode shows, over the whole parent chain.
  const names = (r) => (r.previewPage?.items || []).map((i) => i.name).join();
  const hidden = cardOf([layer(modesOf("VIEW", "ADD"), [insert("Literal", "MiniPage", 'bindTo:"Account",visible:false'),
    insert("HiddenBox", "MiniPage", `${VIT}.CONTAINER,visible:false,items:[]`), insert("InHidden", "HiddenBox", `bindTo:"Name",${VIEW_ITEM}`),
    insert("AddBox", "MiniPage", `${VIT}.CONTAINER,visible:{bindTo:"isNotViewMode"},items:[]`), insert("InAdd", "AddBox", 'bindTo:"Budget",visible:{bindTo:"isBudgetAllowed"}')].join(","))]);
  check("preview page: an item is not on the card when it or any container above it is hidden for good or shown in add/edit only, whatever its own binding",
    () => names(hidden) === "" && hidden.previewPage.shows === false && !hidden.planQuestions.questions.some((x) => x.id.startsWith(PREVIEW_PAGE_PREFIX)),
    () => hidden.previewPage);
  const MERGED_HIDE = layer("", '{operation:"merge",name:"AccountInViewMode",values:{visible:false}}');
  const hiddenByLayer = runMigration(manifest({ miniPageSchemas: { [SCHEMA]: { ...bundle, schemas: [...contact.schemas, { pkg: "Usr", body: MERGED_HIDE }] } } }));
  check("preview page: a layer that hides one card field takes that field alone off the card",
    () => names(hiddenByLayer) === names(open).replace(",AccountInViewMode", "") && names(open).includes(",AccountInViewMode"),
    () => names(hiddenByLayer));
  const nested = cardOf([layer(modesOf("VIEW"), [insert("Box", "MiniPage", `${VIT}.CONTAINER,visible:{bindTo:"isAllowed"},items:[{name:"Owner",isMiniPageModelItem:true}]`),
    insert("Buttons", "Box", `${VIT}.CONTAINER,${VIEW_ITEM},items:[${button("OwnerCall", 'extendedMenu:{Name:"Call",PropertyName:"Owner"}')}]`),
    insert("Web", "MiniPage", `${VIT}.HYPERLINK,caption:{bindTo:"Web"},click:{bindTo:"onExternalLinkClick"},visible:{bindTo:"isWebAllowed"}`)].join(","))]);
  const nestedRow = (re) => (nested.previewPage?.rows || []).find(([c]) => re.test(c)) || [];
  check("preview page: a page-code condition is named on every kind of element, a container's one on all it holds, and a mapped element with one is page code",
    () => nestedRow(/^Web link `Web` shown when `isWebAllowed`$/)[2] === PREVIEW_PAGE_CODE && nestedRow(/^Field `Owner` shown when `isAllowed`$/)[2] === PREVIEW_PAGE_CODE
      && nestedRow(/^Menu button `OwnerCall` \(Call of `Owner`\) shown when `isAllowed`$/)[2] === PREVIEW_OPEN,
    () => nested.previewPage?.rows);

  // An element no rule maps is an open row, and a card of nothing else still raises the question.
  const TYPED = { L: "LABEL", D: "DETAIL", M: "MODULE", H: "HYPERLINK" };
  const typed = cardOf([layer(modesOf("VIEW"), [...Object.entries(TYPED).map(([n, t]) => insert(n, "MiniPage", `${VIT}.${t},click:{bindTo:"onOther"}`)),
    insert("Drawn", "MiniPage", "generator:function(){return{};}"), insert("Grid", "MiniPage", `${VIT}.GRID_LAYOUT,items:[]`), insert("Dynamic", "MiniPage", `${VIT}.CONTAINER,items:res.items`)].join(","))]);
  check("preview page: a label, link, related list, module or self-drawn control is an open row; an empty grid is nothing, and inline controls that cannot be read are named by their container",
    () => typed.previewPage.rows.slice(0, -1).map(([c, , st]) => `${c}|${st}`).join() === ["Label `L`", "Related list `D`", "Module `M`", "Link `H`", "Control `Drawn`", "Controls declared inline in `Dynamic`"].map((c) => `${c}|${PREVIEW_OPEN}`).join(),
    () => typed.previewPage.rows);
  const LABEL_ONLY = layer("", insert("Summary", "MiniPage", `${VIT}.LABEL,caption:{bindTo:"getSummary"},${VIEW_ITEM}`));
  const byDefault = runMigration(manifest({ addRecordMiniPage: { schema: "UsrMiniPage" }, miniPageSchemas: { UsrMiniPage: { entity: "Contact", seed: contact.seed, schemas: [{ pkg: "P", body: LABEL_ONLY }] } } }));
  check("preview page: a mini page on the default modes shows a card when an item is bound to the view mode, and the question is raised with no declaration",
    () => byDefault.previewPage?.modesSource === "default" && byDefault.previewPage.shows === true && byDefault.planQuestions.open.includes(`${PREVIEW_PAGE_PREFIX}UsrMiniPage`),
    () => byDefault.previewPage);
  const unserved = cardOf([layer(modesOf("VIEW"), insert("Account", "MiniPage", "isMiniPageModelItem:true")).replace("diff:", 'methods:{init:function(){this.initCallExtendedMenuButtonCollections(["Account","Owner"],this.close);}},diff:')]);
  check("preview page: a menu no declared button serves is an open row of its own",
    () => unserved.previewPage.rows.some(([c, , st]) => c === "Action menu Call for `Account`, `Owner`" && st === PREVIEW_OPEN),
    () => unserved.previewPage.rows);

  // A bundle that cannot be read whole is a named input gap, never a crash and never "no card".
  const unreadable = (schemas, extra) => runMigration(manifest({ miniPageSchemas: { [SCHEMA]: bundle, UsrMiniPage: { entity: "Contact", seed: contact.seed, schemas } }, ...extra }));
  const lost = unreadable([{ pkg: "P", file: "missing.js" }], { addRecordMiniPage: { schema: "UsrMiniPage" } });
  check("preview page: an add mini page whose body cannot be loaded stays one structure issue, and the run still renders a plan",
    () => lost.previewPage === null && lost.plan.length > 0 && lost.structure.issues.filter((x) => /mini page 'UsrMiniPage'/.test(x)).length === 1,
    () => lost.structure.issues);
  const denied = unreadable([{ pkg: "P", file: "missing.js" }], { addRecordMiniPage: { schema: "UsrMiniPage" }, previewPage: false });
  check("preview page: `previewPage: false` beside an add mini page that could not be read is not reported as checked",
    () => denied.structure.complete === false && /`UsrMiniPage` could not be read to check it/.test(denied.plan) && !/no assembled mini page shows one/.test(denied.plan),
    () => denied.previewPage);
  const VIEW_CARD = layer(modesOf("VIEW"), insert("Account", "MiniPage", "isMiniPageModelItem:true"));
  for (const { what, entry, why } of [
    { what: "cannot be loaded", entry: { pkg: "P" }, why: /neither an inline 'body'/ },
    { what: "does not parse", entry: { pkg: "P", body: `${VIEW_CARD} }` }, why: /P: acorn parse failed/ },
    { what: "builds its layout in a call", entry: { pkg: "P", body: VIEW_CARD.replace(/diff:\[.*\]/, "diff:buildDiff()") }, why: /P: diff is not static/ },
  ]) {
    const r = unreadable([entry], { previewPage: { schema: "UsrMiniPage" } });
    check(`preview page: a declared mini page whose body ${what} is a structure issue that names the reason, not "nothing to build"`,
      () => r.structure.issues.some((x) => x.startsWith("preview mini page 'UsrMiniPage': bundle NOT read") && why.test(x))
        && /The bundle of Classic mini page `UsrMiniPage` was NOT read/.test(r.plan) && !/nothing to build/.test(r.plan),
      () => ({ pp: r.previewPage, issues: r.structure.issues }));
  }

  // The block the user approves, whole: every row, in order, as the plan prints it.
  const block = built.plan.slice(built.plan.indexOf("### Preview page (hover card)"));
  check("preview page golden: the rendered block of the captured `ContactMiniPage`, answered `build`, matches the golden",
    () => block.slice(0, block.indexOf("\n\n", block.indexOf("\n> Rows marked open"))) + "\n" === fs.readFileSync(path.join(FIX, "preview-page", "preview-page-plan.golden.md"), "utf8"),
    () => block.slice(0, 6000));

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
  check("preview page: a row's code marks survive the plan's escaping, in the table and in the open row",
    () => built.plan.includes("| Field `Account` | `crt.FieldView` bound to `$Account` in the page's main container |")
      && /Field `JobViewValue` \(virtual attribute\)/.test(previewPageRows(built.previewPage, planEsc).find((r) => r.deliverableId === "page:preview-open").label),
    () => block.slice(0, 2000));
  check("preview page: the plan block escapes the stand-derived text it prints",
    () => previewPagePlanLines({ unassembled: true, schema: "A|B" }, (s) => String(s).replaceAll("|", String.raw`\|`)).join("\n").includes(String.raw`A\|B`),
    () => previewPagePlanLines({ unassembled: true, schema: "A|B" }));
}
