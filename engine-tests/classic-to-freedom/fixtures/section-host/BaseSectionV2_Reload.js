define("BaseSectionV2", [], function() {
	return {
		methods: {
			onReloadDataButtonClick: function() { this.updateSection(); }
		},
		diff: /**SCHEMA_DIFF*/[
			{ "operation": "insert", "name": "ReloadDataContainer", "parentName": "FiltersContainer", "propertyName": "items", "index": 0,
				"values": { "itemType": 7, "items": [] } },
			{ "operation": "insert", "name": "ReloadDataButton", "parentName": "ReloadDataContainer", "propertyName": "items", "index": 0,
				"values": { "itemType": 5, "click": { "bindTo": "onReloadDataButtonClick" } } }
		]/**SCHEMA_DIFF*/
	};
});
