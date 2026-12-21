define("BaseModulePageV2", [], function() {
	return {
		details: {
			Log: { schemaName: "VendorLogDetail", entitySchemaName: "VendorLogRecord" }
		},
		methods: {
			init: function() {
				this.callParent(arguments);
				this.set("LogCaption", "Log");
			}
		},
		diff: [
			{ operation: "insert", name: "LogTab", parentName: "Tabs", propertyName: "tabs", values: { items: [] } },
			{ operation: "insert", name: "Log", parentName: "LogTab", propertyName: "items", values: { itemType: 2 } }
		]
	};
});
