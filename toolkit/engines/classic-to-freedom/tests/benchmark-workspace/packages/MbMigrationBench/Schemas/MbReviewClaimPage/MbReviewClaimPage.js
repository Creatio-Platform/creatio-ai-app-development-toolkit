define("MbReviewClaimPage", ["CustomProcessPageV2Utilities"], function() {
	return {
		entitySchemaName: "MbClaim",
		mixins: {
			CustomProcessPageV2Utilities: "Terrasoft.CustomProcessPageV2Utilities"
		},
		details: /**SCHEMA_DETAILS*/{}/**SCHEMA_DETAILS*/,
		businessRules: /**SCHEMA_BUSINESS_RULES*/{}/**SCHEMA_BUSINESS_RULES*/,
		methods: {
			/**
			 * Opens the claim the step passes in its ClaimId parameter.
			 */
			initEntity: function() {
				const parameters = this.get("ProcessData").parameters;
				this.set("Operation", "edit");
				this.set("PrimaryColumnValue", parameters.ClaimId);
				this.callParent(arguments);
			},

			mbAccept: function() {
				this.mbFinishReview("Accept", true);
			},

			mbReturn: function() {
				this.mbFinishReview("Return", false);
			},

			mbFinishReview: function(result, isChecked) {
				if (isChecked && !this.validate()) {
					return;
				}
				this.processParameters.push({key: "Result", value: result});
				this.completeExecution(arguments);
			}
		},
		diff: /**SCHEMA_DIFF*/[
			{
				"operation": "insert",
				"name": "MbAcceptButton",
				"values": {
					"itemType": Terrasoft.ViewItemType.BUTTON,
					"caption": {"bindTo": "Resources.Strings.MbAcceptButtonCaption"},
					"click": {"bindTo": "mbAccept"},
					"style": Terrasoft.controls.ButtonEnums.style.GREEN
				},
				"parentName": "LeftContainer",
				"propertyName": "items",
				"index": 0
			},
			{
				"operation": "insert",
				"name": "MbReturnButton",
				"values": {
					"itemType": Terrasoft.ViewItemType.BUTTON,
					"caption": {"bindTo": "Resources.Strings.MbReturnButtonCaption"},
					"click": {"bindTo": "mbReturn"},
					"style": Terrasoft.controls.ButtonEnums.style.DEFAULT
				},
				"parentName": "LeftContainer",
				"propertyName": "items",
				"index": 1
			},
			{
				"operation": "insert",
				"name": "MbName",
				"values": {
					"layout": {"colSpan": 12, "rowSpan": 1, "column": 0, "row": 0, "layoutName": "Header"},
					"bindTo": "MbName"
				},
				"parentName": "Header",
				"propertyName": "items"
			},
			{
				"operation": "insert",
				"name": "MbDescription",
				"values": {
					"layout": {"colSpan": 12, "rowSpan": 1, "column": 12, "row": 0, "layoutName": "Header"},
					"bindTo": "MbDescription"
				},
				"parentName": "Header",
				"propertyName": "items"
			},
			{
				"operation": "insert",
				"name": "MbContract",
				"values": {
					"layout": {"colSpan": 12, "rowSpan": 1, "column": 0, "row": 1, "layoutName": "Header"},
					"bindTo": "MbContract"
				},
				"parentName": "Header",
				"propertyName": "items"
			}
		]/**SCHEMA_DIFF*/
	};
});
