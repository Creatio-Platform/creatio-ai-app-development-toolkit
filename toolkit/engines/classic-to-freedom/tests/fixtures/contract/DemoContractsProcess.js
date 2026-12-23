// Contract layer 9/9 (last in F1 order). SYNTHETIC, hand-written: only what the goldens assert. The C5
// CONTROL_GROUP -> crt.ExpansionPanel with its nested grid and two fields, the State tombstone (removed by this
// last layer), the ESNTab base-tab merge, and the Owner (FILTRATION) and Parent (required) business rules. The
// generated-looking element names keep the shape the Classic designer writes. See fixtures/README.md.
define("ContractPageV2", [], function() {
	return {
		entitySchemaName: "Contract",
		details: {},
		diff: [
			{ "operation": "insert", "name": "GeneralInfoTabGroup0a1b2c3d", "parentName": "GeneralInfoTab",
				"propertyName": "items", "index": 1,
				"values": {
					"caption": { "bindTo": "Resources.Strings.GeneralInfoTabGroup0a1b2c3dGroupCaption" },
					"itemType": 15, "markerValue": "added-group", "items": []
				} },
			{ "operation": "insert", "name": "GeneralInfoTabGridLayout4e5f6a7b", "parentName": "GeneralInfoTabGroup0a1b2c3d",
				"propertyName": "items", "index": 0, "values": { "itemType": 0, "items": [] } },
			{ "operation": "insert", "name": "DemoMethod", "parentName": "GeneralInfoTabGridLayout4e5f6a7b",
				"propertyName": "items", "index": 0,
				"values": {
					"layout": { "colSpan": 12, "rowSpan": 1, "column": 0, "row": 0, "layoutName": "GeneralInfoTabGridLayout4e5f6a7b" },
					"bindTo": "DemoMethod", "enabled": true, "contentType": 3
				} },
			{ "operation": "insert", "name": "DemoDueDate", "parentName": "GeneralInfoTabGridLayout4e5f6a7b",
				"propertyName": "items", "index": 1,
				"values": {
					"layout": { "colSpan": 12, "rowSpan": 1, "column": 12, "row": 0, "layoutName": "GeneralInfoTabGridLayout4e5f6a7b" },
					"bindTo": "DemoDueDate"
				} },
			{ "operation": "remove", "name": "State" },
			{ "operation": "merge", "name": "ESNTab", "values": { "order": 6 } }
		],
		rules: {},
		businessRules: {
			"Owner": { "rule-owner": { "enabled": true, "removed": false, "ruleType": 1, "baseAttributePatch": "Account",
				"comparisonType": 3, "type": 0, "value": "acc-1", "dataValueType": 10 } },
			"Parent": { "rule-parent": { "enabled": true, "removed": false, "ruleType": 0, "property": 2, "logical": 0,
				"conditions": [{ "comparisonType": 3,
					"leftExpression": { "type": 1, "attribute": "Type", "attributePath": "DemoNeedsParent" },
					"rightExpression": { "type": 0, "value": true, "dataValueType": 12 } }] } }
		},
		methods: {}
	};
});
