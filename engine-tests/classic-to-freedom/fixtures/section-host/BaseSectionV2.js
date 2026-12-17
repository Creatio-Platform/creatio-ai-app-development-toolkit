define("BaseSectionV2", [], function() {
	return {
		methods: {
			init: function() { this.callParent(arguments); },
			onRender: function() { this.callParent(arguments); },
			loadGridData: function() { this.callParent(arguments); },
			updateSection: function() { this.loadGridData(); },
			getSectionActions: function() {
				var items = this.Ext.create("Terrasoft.BaseViewModelCollection");
				items.addItem(this.getButtonMenuItem({ "Caption": { "bindTo": "Resources.Strings.DeleteCaption" }, "Click": { "bindTo": "deleteRecords" }, "Enabled": { "bindTo": "isAnySelected" } }));
				return items;
			}
		},
		diff: /**SCHEMA_DIFF*/[]/**SCHEMA_DIFF*/
	};
});
