define("BasePageV2", [], function() {
	return {
		diff: [
			{ "operation": "insert", "name": "LeftContainer", "values": { "itemType": 7, "items": [] } },
			{
				"operation": "insert", "name": "SaveButton", "parentName": "LeftContainer", "propertyName": "items",
				"values": { "itemType": 5, "tag": "save", "caption": { "bindTo": "Resources.Strings.SaveButtonCaption" }, "click": { "bindTo": "save" }, "visible": { "bindTo": "ShowSaveButton" } }
			},
			{
				"operation": "insert", "name": "CloseButton", "parentName": "LeftContainer", "propertyName": "items",
				"values": { "itemType": 5, "caption": { "bindTo": "Resources.Strings.CloseButtonCaption" }, "click": { "bindTo": "onCloseClick" }, "visible": { "bindTo": "ShowCloseButton" } }
			},
			{ "operation": "insert", "name": "Header", "values": { "itemType": 0, "items": [] } }
		],
		methods: {
			save: function() { this.saveEntityInChain(this.onSaved, this); },
			onCloseClick: function() { this.onCloseCardButtonClick(); }
		}
	};
});
