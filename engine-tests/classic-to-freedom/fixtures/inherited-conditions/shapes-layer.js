define("BaseModulePageV2", ["RightUtilities"], function(RightUtilities) {
	return {
		details: {
			Log: { schemaName: "VendorLogDetail", entitySchemaName: "VendorLogRecord" }
		},
		methods: {
			checkRights: function() {
				RightUtilities.checkCanExecuteOperations({ operations: ["CanReadA", "CanReadB"] }, Terrasoft.emptyFn, this);
				RightUtilities.checkCanExecuteOperation("CanReadC", Terrasoft.emptyFn, this);
			},
			readSettings: function() {
				Terrasoft.SysSettings.querySysSettings(["SettingA", "SettingB"], Terrasoft.emptyFn, this);
				Terrasoft.SysSettings.postSysSettingsValue("WrittenSetting", 1);
			},
			checkAgain: function() {
				RightUtilities.getCanExecuteOperation("CanReadC", Terrasoft.emptyFn, this);
			},
			askService: function() {
				this.callService("PlainService", "PlainMethod", Terrasoft.emptyFn, {}, this);
			}
		},
		diff: [
			{ operation: "insert", name: "LogTab", parentName: "Tabs", propertyName: "tabs", values: { items: [] } },
			{ operation: "insert", name: "Log", parentName: "LogTab", propertyName: "items", values: { itemType: 2 } }
		]
	};
});
