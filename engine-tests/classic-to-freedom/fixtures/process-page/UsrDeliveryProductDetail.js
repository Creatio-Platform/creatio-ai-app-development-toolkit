define("UsrDeliveryProductDetail", ["ConfigurationGrid", "ConfigurationGridGenerator", "ConfigurationGridUtilities"], function() {
	return {
		entitySchemaName: "UsrDeliveryProduct",
		mixins: {
			ConfigurationGridUtilities: "Terrasoft.ConfigurationGridUtilities"
		},
		attributes: {
			"IsEditable": { "value": true }
		},
		methods: {
			getCellControlsConfig: function(entitySchemaColumn) {
				var enabledColumnNames = ["UsrStartDate", "UsrLimitPerYear"];
				entitySchemaColumn.enabled = enabledColumnNames.indexOf(entitySchemaColumn.name) > -1;
				return entitySchemaColumn;
			}
		},
		diff: [
			{
				"operation": "merge",
				"name": "DataGrid",
				"values": {
					"className": "Terrasoft.ConfigurationGrid",
					"generator": "ConfigurationGridGenerator.generatePartial",
					"generateControlsConfig": { "bindTo": "generateActiveRowControlsConfig" },
					"changeRow": { "bindTo": "changeRow" },
					"unSelectRow": { "bindTo": "unSelectRow" },
					"onGridClick": { "bindTo": "onGridClick" },
					"activeRowActions": [],
					"initActiveRowKeyMap": { "bindTo": "initActiveRowKeyMap" },
					"activeRowAction": { "bindTo": "onActiveRowAction" },
					"multiSelect": { "bindTo": "MultiSelect" }
				}
			}
		]
	};
});
