define("BaseModulePageV2", ["RightUtilities", "ServiceHelper"], function(RightUtilities, ServiceHelper) {
	return {
		attributes: {
			IsLogged: { dataValueType: Terrasoft.DataValueType.BOOLEAN, type: Terrasoft.ViewModelColumnType.VIRTUAL_COLUMN }
		},
		details: {
			Log: { schemaName: "VendorLogDetail", entitySchemaName: "VendorLogRecord", filter: { detailColumn: "RecordId", masterColumn: "Id" } }
		},
		methods: {
			checkCanReadLog: function(callback, scope) {
				RightUtilities.checkCanExecuteOperation({ operation: "CanReadVendorLog" }, function(result) {
					if (!result) {
						this.hideLogTab("LogTab");
					} else {
						callback.call(scope);
					}
				}, this);
			},
			setLogVisible: function() {
				var config = {
					serviceName: "VendorLogService",
					methodName: "IsLogged",
					callback: function(response) { this.set("IsLogged", response.IsLoggedResult); },
					scope: this,
					data: { schemaName: this.entitySchemaName }
				};
				ServiceHelper.callService(config, this);
			},
			readLogSettings: function() {
				Terrasoft.SysSettings.querySysSettingsItem("VendorLogEnabled", function(value) { this.set("LogEnabled", value); }, this);
				this.set("LogFeatureOn", this.getIsFeatureEnabled("VendorLogFeature"));
			},
			init: function() {
				this.callParent(arguments);
				this.readLogSettings();
				this.checkCanReadLog(this.setLogVisible, this);
			},
			hideLogTab: function(tabName) {
				this.get("TabsCollection").removeByKey(tabName);
			}
		},
		diff: [
			{ operation: "insert", name: "LogTab", parentName: "Tabs", propertyName: "tabs", values: { items: [] } },
			{ operation: "insert", name: "Log", parentName: "LogTab", propertyName: "items", index: 0,
				values: { itemType: 2, visible: { bindTo: "IsLogged" } } }
		]
	};
});
