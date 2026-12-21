define("BaseDataView", ["RightUtilities"], function(RightUtilities) {
	return {
		attributes: { "CanAddDynamicFolder": { dataValueType: 1, value: false } },
		methods: {
			init: function() {
				this.callParent(arguments);
				RightUtilities.checkCanExecuteOperation({ operation: "CanAddDynamicFolder" }, function(result) {
					this.set("CanAddDynamicFolder", result);
				}, this);
			},
			getIsFoldersVisible: function(value) {
				return value && this.get("CanAddDynamicFolder");
			}
		},
		diff: [
			{ "operation": "merge", "name": "AddFolderButton", "values": { "visible": { "bindTo": "IsFoldersVisible", "bindConfig": { "converter": "getIsFoldersVisible" } } } }
		]
	};
});
