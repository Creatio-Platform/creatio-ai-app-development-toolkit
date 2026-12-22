define("BaseSectionV2", ["RightUtilities"], function(RightUtilities) {
	return {
		methods: {
			getSectionActions: function() {
				var actionMenuItems = this.callParent(arguments);
				actionMenuItems.addItem(this.getButtonMenuItem({
					"Click": "$editSelectedRecords",
					"Caption": "$Resources.Strings.EditSelectedRecordsCaption",
					"Enabled": "$isAnySelected"
				}));
				return actionMenuItems;
			},
			editSelectedRecords: function() {
				this.sandbox.loadModule("GroupEditModule", { id: this.sandbox.id + "_GroupEdit" });
			}
		},
		diff: []
	};
});
