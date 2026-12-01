// The manifest `run-mapper-plan-layout.mjs` renders: a record page with a rebuilt child page (which has a related
// list of its own), a related list that belongs to another section, and a detail a vendor template layer declares.
// Imports nothing from the engine, so the same manifest can be rendered by any engine version.
const detailOf = (key, schema, entity) => `${key}:{schemaName:"${schema}",entitySchemaName:"${entity}",filter:{detailColumn:"Par",masterColumn:"Id"}}`;
const placed = (key) => `{operation:"insert",name:"${key}",parentName:"T",propertyName:"items",values:{itemType:2}}`;
const pageBody = (schema, entity, details) => `define("${schema}",[],function(){return{entitySchemaName:"${entity}",`
  + `details:{${details.map(([k, s, e]) => detailOf(k, s, e)).join(",")}},diff:[`
  + `{operation:"insert",name:"T",parentName:"Tabs",propertyName:"tabs",values:{itemType:15,isTab:true}},`
  + `{operation:"insert",name:"F",parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"Name"}}`
  + details.map(([k]) => "," + placed(k)).join("") + "]};});";
const detailBody = (schema, entity) => `define("${schema}",[],function(){return{entitySchemaName:"${entity}",diff:[]};});`;
const vendorLayer = { pkg: "Vendor.Logging", body: `define("BaseModulePageV2",[],function(){return{details:{Log:{schemaName:"VendorLogDetail",entitySchemaName:"ChangeLog"}},diff:[{operation:"insert",name:"Log",parentName:"ChangesHistoryTab",propertyName:"items",values:{itemType:2}}]};});` };

export function planLayoutManifest({ CLEAN_SEED, FULL_PLANMETA, FULL_SIGNALS, FULL_PLACEMENT, FULL_CONVENTIONS }) {
  return {
    entity: "Par", targetPackage: "TgtPkg", seed: [...CLEAN_SEED, vendorLayer], planMeta: FULL_PLANMETA, signals: FULL_SIGNALS,
    placement: FULL_PLACEMENT,
    projectConventions: { ...FULL_CONVENTIONS, requestPrefix: "ab", helperModules: ["AbHelper"], constantsModules: ["AbConstants"] },
    schemas: [{ pkg: "P", body: pageBody("ParPage", "Par", [["Stages", "StageDetail", "Stage"], ["Requests", "RequestDetail", "InternalRequest"]]) }],
    detailSchemas: {
      StageDetail: { body: detailBody("StageDetail", "Stage"), editPage: "StagePage" },
      RequestDetail: { body: detailBody("RequestDetail", "InternalRequest"), editPage: "InternalRequestPage", opensClassicPage: "InternalRequestPage", ownSection: "Internal requests" },
    },
    childPageSchemas: {
      StagePage: { entity: "Stage", seed: CLEAN_SEED, signals: FULL_SIGNALS,
        schemas: [{ pkg: "C", body: pageBody("StagePage", "Stage", [["Notes", "StageNoteDetail", "StageNote"]]) }],
        detailSchemas: { StageNoteDetail: { body: detailBody("StageNoteDetail", "StageNote"), editPage: false } } },
    },
  };
}
