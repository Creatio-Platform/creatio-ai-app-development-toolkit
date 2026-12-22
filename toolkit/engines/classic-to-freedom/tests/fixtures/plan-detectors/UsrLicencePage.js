define("UsrLicencePage", ["MultiCurrencyEditUtilities", "BusinessRuleModule"], function(MultiCurrencyEditUtilities, BusinessRuleModule) {
	return {
		entitySchemaName: "UsrLicence",
		mixins: {
			MultiCurrencyEditUtilities: "Terrasoft.MultiCurrencyEditUtilities"
		},
		rules: {
			UsrEndDate: {
				RequireEndDate: {
					ruleType: BusinessRuleModule.enums.RuleType.BINDPARAMETER,
					property: BusinessRuleModule.enums.Property.REQUIRED,
					conditions: [{
						leftExpression: { type: BusinessRuleModule.enums.ValueType.ATTRIBUTE, attribute: "UsrIsTerm" },
						comparisonType: Terrasoft.ComparisonType.EQUAL,
						rightExpression: { type: BusinessRuleModule.enums.ValueType.CONSTANT, value: true }
					}]
				}
			}
		},
		methods: {
			onEntityInitialized: function() {
				this.callParent(arguments);
				if (this.isAddMode()) {
					this.usrTakeNumber();
				}
			},
			usrTakeNumber: function() {
				var next = (Terrasoft.SysSettings.cachedSettings.UsrLicenceLastNumber || 0) + 1;
				Terrasoft.SysSettings.postSysSettingsValue("UsrLicenceLastNumber", next);
				this.set("UsrNumber", String(next));
			},
			usrLoadDashboards: function() {
				this.loadModule("SectionDashboardsModule", "UsrDashboardContainer", [this.get("Id")]);
			},
			loadModule: function(moduleName, containerName, id) {
				this.sandbox.loadModule(moduleName, { renderTo: containerName, id: this.sandbox.id + "_Dashboards",
					parameters: { parameter1: id } });
			},
			onSaved: function() {
				this.callParent(arguments);
				this.sandbox.publish("UsrReloadOpener");
			},
			setCopyColumnValues: function(entity) {
				this.callParent(arguments);
				this.set("UsrKind", entity.get("UsrKind"));
			},
			usrExtendSupport: function() {
				this.set("UsrSupportUntil", this.get("UsrEndDate"));
			}
		},
		diff: [
			{
				"operation": "insert",
				"name": "UsrDashboardContainer",
				"parentName": "Tabs",
				"propertyName": "tabs",
				"values": {
					"itemType": Terrasoft.ViewItemType.CONTAINER,
					"items": [],
					"afterrender": {"bindTo": "usrLoadDashboards"}
				}
			}
		]
	};
});
