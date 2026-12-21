define("UsrDeliveryReportPage", [], function() {
	return {
		entitySchemaName: "",
		attributes: {},
		details: {
			"UsrDeliveryProducts": {
				"schemaName": "UsrDeliveryProductDetail",
				"entitySchemaName": "UsrDeliveryProduct",
				"filter": {
					"detailColumn": "UsrOrder",
					"masterColumn": "UsrOrderParam"
				}
			}
		},
		businessRules: {},
		methods: {},
		diff: [
			{
				"operation": "merge",
				"name": "Button-3a8ac667899d4aa68021a07eb1c7c49c",
				"values": {
					"caption": { "bindTo": "Resources.Strings.ClosePageButtonCaption" },
					"click": { "bindTo": "onCancelProcessElementClick" },
					"enabled": true
				}
			},
			{
				"operation": "insert",
				"name": "LOOKUPa1",
				"values": {
					"layout": { "colSpan": 12, "rowSpan": 1, "column": 0, "row": 0, "layoutName": "Header" },
					"bindTo": "UsrOrderParam",
					"enabled": false,
					"contentType": 5
				},
				"parentName": "Header",
				"propertyName": "items",
				"index": 0
			},
			{
				"operation": "insert",
				"name": "UsrDeliveryProducts",
				"values": {
					"itemType": 2,
					"markerValue": "added-detail"
				},
				"parentName": "NewTab1",
				"propertyName": "items",
				"index": 0
			},
			{
				"operation": "remove",
				"name": "Button-be6148b819154a0791eaee8f1635d859"
			}
		]
	};
});
