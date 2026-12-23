// Contract layer 6/9. SYNTHETIC, hand-written: a customization layer over the product layers below it. It gives
// the goldens what a customer layer adds: two removes (one of a group a lower layer filled), header moves with
// wide coordinates, two field inserts, one rule removed by name, a constant-condition rule and handler methods of
// several categories. See fixtures/README.md.
define("ContractPageV2", ["BusinessRuleModule", "ConfigurationConstants", "MultiCurrencyEdit",
	"MultiCurrencyEditUtilities", "DemoRefreshMixin"], function(BusinessRuleModule, ConfigurationConstants) {
	var enums = BusinessRuleModule.enums;
	return {
		entitySchemaName: "Contract",
		messages: {
			"DemoProductsChanged": {
				mode: this.Terrasoft.MessageMode.PTP,
				direction: this.Terrasoft.MessageDirectionType.SUBSCRIBE
			}
		},
		mixins: {
			MultiCurrencyEditUtilities: "Terrasoft.MultiCurrencyEditUtilities",
			DemoRefreshMixin: "Terrasoft.DemoRefreshMixin"
		},
		details: /**SCHEMA_DETAILS*/{}/**SCHEMA_DETAILS*/,
		attributes: {
			"Currency": {
				lookupListConfig: {
					filter: function() {
						return this.Terrasoft.createColumnIsNotNullFilter("Symbol");
					}
				},
				isRequired: true
			},
			"OurCompany": {
				dependencies: [{ columns: ["OurCompany"], methodName: "onDemoCompanyChanged" }]
			}
		},
		methods: {
			init: function() {
				this.callParent(arguments);
				this.loadDemoReminderDays();
			},
			subscribeSandboxEvents: function() {
				this.callParent(arguments);
				this.sandbox.subscribe("DemoProductsChanged", this.onDemoProductsChanged, this);
			},
			onDemoProductsChanged: function() {
				this.updateDetail({ detail: "Product" });
			},
			loadDemoReminderDays: function() {
				this.Terrasoft.SysSettings.querySysSettingsItem("DemoReminderDays", function(days) {
					this.set("DemoReminderDays", days);
				}, this);
			},
			onDemoCompanyChanged: function() {
				if (!this.get("OurCompany")) {
					this.set("SupplierBillingInfo", null);
				}
			},
			isDemoRenewalVisible: function() {
				var type = this.get("Type");
				return Boolean(type) && type.value === ConfigurationConstants.ContractType.Contract;
			}
		},
		diff: /**SCHEMA_DIFF*/[
			{ "operation": "remove", "name": "ContractSumGroup", "parentName": "GeneralInfoTab" },
			{ "operation": "remove", "name": "Contact", "parentName": "GeneralInfoTab" },
			{ "operation": "move", "name": "Number", "parentName": "Header", "propertyName": "items",
				"values": { "layout": { "column": 0, "row": 0, "colSpan": 6, "rowSpan": 1 } } },
			{ "operation": "move", "name": "Type", "parentName": "Header", "propertyName": "items",
				"values": { "layout": { "column": 6, "row": 0, "colSpan": 6, "rowSpan": 1 } } },
			{ "operation": "move", "name": "StartDate", "parentName": "Header", "propertyName": "items",
				"values": { "layout": { "column": 0, "row": 1, "colSpan": 12, "rowSpan": 1 } } },
			{ "operation": "move", "name": "EndDate", "parentName": "Header", "propertyName": "items",
				"values": { "layout": { "column": 0, "row": 2, "colSpan": 12, "rowSpan": 1 } } },
			{ "operation": "move", "name": "Order", "parentName": "Header", "propertyName": "items",
				"values": { "layout": { "column": 0, "row": 3, "colSpan": 12, "rowSpan": 1 } } },
			{ "operation": "move", "name": "Owner", "parentName": "Header", "propertyName": "items",
				"values": { "layout": { "column": 12, "row": 0, "colSpan": 12, "rowSpan": 1 } } },
			{ "operation": "move", "name": "State", "parentName": "Header", "propertyName": "items",
				"values": { "layout": { "column": 12, "row": 1, "colSpan": 12, "rowSpan": 1 } } },
			{ "operation": "move", "name": "Parent", "parentName": "Header", "propertyName": "items",
				"values": { "layout": { "column": 12, "row": 2, "colSpan": 12, "rowSpan": 1 } } },
			{ "operation": "insert", "name": "Amount", "parentName": "Header", "propertyName": "items",
				"values": {
					"bindTo": "Amount",
					"layout": { "column": 12, "row": 3, "colSpan": 12, "rowSpan": 1 },
					"primaryAmount": "PrimaryAmount",
					"currency": "Currency",
					"rate": "CurrencyRate",
					"generator": "MultiCurrencyEditViewGenerator.generate"
				} },
			{ "operation": "move", "name": "Account", "parentName": "group_gridLayout", "propertyName": "items",
				"values": { "layout": { "column": 0, "row": 0 } } },
			{ "operation": "move", "name": "CustomerBillingInfo", "parentName": "group_gridLayout", "propertyName": "items",
				"values": { "layout": { "column": 12, "row": 0 }, "contentType": this.Terrasoft.ContentType.LOOKUP } },
			{ "operation": "move", "name": "OurCompany", "parentName": "group_gridLayout", "propertyName": "items",
				"values": { "layout": { "column": 0, "row": 1 } }, "index": 2 },
			{ "operation": "merge", "name": "SupplierBillingInfo", "parentName": "group_gridLayout",
				"values": { "layout": { "column": 12, "row": 1 }, "contentType": this.Terrasoft.ContentType.LOOKUP } },
			{ "operation": "insert", "name": "DemoRenewal", "parentName": "group_gridLayout", "propertyName": "items",
				"values": {
					"bindTo": "DemoRenewal",
					"visible": { "bindTo": "isDemoRenewalVisible" },
					"layout": { "column": 0, "row": 2, "colSpan": 12, "rowSpan": 1 }
				}, "index": 3 }
		]/**SCHEMA_DIFF*/,
		rules: {
			"Currency": {
				"DemoCurrencyAlwaysVisible": {
					"ruleType": enums.RuleType.BINDPARAMETER,
					"property": enums.Property.VISIBLE,
					"conditions": [{
						"leftExpression": { "type": enums.ValueType.CONSTANT, "value": true },
						"comparisonType": this.Terrasoft.ComparisonType.EQUAL,
						"rightExpression": { "type": enums.ValueType.CONSTANT, "value": true }
					}]
				}
			},
			"Account": {
				"FiltrationAccountByOrder": { "removed": true }
			}
		}
	};
});
