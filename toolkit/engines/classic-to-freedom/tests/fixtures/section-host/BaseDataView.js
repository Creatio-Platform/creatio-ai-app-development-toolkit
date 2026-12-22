define("BaseDataView", [], function() {
	return {
		methods: {
			getIsFoldersVisible: function(value) { return value; },
			getSectionActions: function() {
				var items = this.Ext.create("Terrasoft.BaseViewModelCollection");
				items.addItem(this.getButtonMenuItem({ "Caption": { "bindTo": "Resources.Strings.ExportCaption" }, "Click": { "bindTo": "exportToFile" } }));
				return items;
			}
		},
		diff: /**SCHEMA_DIFF*/[
			{ "operation": "insert", "name": "FiltersContainer", "propertyName": "items", "values": { "itemType": 7, "items": [] } },
			{ "operation": "insert", "name": "AddFolderButton", "parentName": "FiltersContainer", "propertyName": "items", "values": { "itemType": 5 } }
		]/**SCHEMA_DIFF*/
	};
});
