// Contract layer 8/9. SYNTHETIC, hand-written: a layer that adds logic and no layout. A virtual attribute, two
// attribute dependencies, a lookup filter and an `onEntityInitialized` that writes on open. See fixtures/README.md.
define("ContractPageV2", [], function() {
	return {
		entitySchemaName: "Contract",
		attributes: {
			"DemoRegion": {
				"dataValueType": this.Terrasoft.DataValueType.LOOKUP,
				"type": this.Terrasoft.ViewModelColumnType.VIRTUAL_COLUMN
			},
			"CustomerBillingInfo": {
				"dataValueType": this.Terrasoft.DataValueType.LOOKUP,
				"lookupListConfig": {
					"columns": ["DemoRegion"],
					"filters": [function() { return this.getDemoBillingFilters(); }]
				},
				"dependencies": [{ columns: ["CustomerBillingInfo"], methodName: "setDemoRegion" }]
			},
			"Account": {
				"dependencies": [{ columns: ["Account"], methodName: "clearDemoBillingInfo" }]
			}
		},
		modules: /**SCHEMA_MODULES*/{}/**SCHEMA_MODULES*/,
		details: /**SCHEMA_DETAILS*/{}/**SCHEMA_DETAILS*/,
		businessRules: /**SCHEMA_BUSINESS_RULES*/{}/**SCHEMA_BUSINESS_RULES*/,
		methods: {
			onEntityInitialized: function() {
				this.callParent(arguments);
				this.setDemoRegion();
			},
			setDemoRegion: function() {
				var billingInfo = this.get("CustomerBillingInfo");
				this.set("DemoRegion", billingInfo ? billingInfo.DemoRegion : null);
			},
			clearDemoBillingInfo: function() {
				this.set("CustomerBillingInfo", null);
			},
			getDemoBillingFilters: function() {
				var filters = this.Terrasoft.createFilterGroup();
				filters.add("DemoActive", this.Terrasoft.createColumnFilterWithParameter(
					this.Terrasoft.ComparisonType.EQUAL, "DemoActive", true));
				return filters;
			}
		},
		dataModels: /**SCHEMA_DATA_MODELS*/{}/**SCHEMA_DATA_MODELS*/,
		diff: /**SCHEMA_DIFF*/[]/**SCHEMA_DIFF*/
	};
});
