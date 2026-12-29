define("UsrClaimReviewPage", ["CustomProcessPageV2Utilities"], function() {
	return {
		entitySchemaName: "UsrClaim",
		mixins: { ProcessPage: "Terrasoft.CustomProcessPageV2Utilities" },
		methods: {
			approve: function() {
				this.processParameters.push({ key: "Result", value: "Approve" });
				this.finishReview(true);
			},
			postpone: function() {
				this.processParameters.push({ key: "Result", value: "Postpone" });
				this.finishReview(false);
			},
			finishReview: function(checked) {
				if (checked) {
					if (!this.validate()) {
						return;
					}
				}
				var reviewer = this.get("UsrReviewer");
				this.processParameters.push({ key: "ReviewerId", value: reviewer ? reviewer.value : null });
				this.completeExecution(arguments);
			},
			openHistory: function() {
				this.showInformationDialog("History");
			}
		},
		diff: [
			{ "operation": "merge", "name": "SaveButton", "values": { "visible": false } },
			{
				"operation": "insert", "name": "ReviewButton", "parentName": "LeftContainer", "propertyName": "items",
				"values": {
					"itemType": 5,
					"caption": { "bindTo": "Resources.Strings.ReviewCaption" },
					"controlConfig": {
						"menu": {
							"items": [
								{ "caption": { "bindTo": "Resources.Strings.ApproveCaption" }, "click": { "bindTo": "approve" } },
								{ "caption": { "bindTo": "Resources.Strings.PostponeCaption" }, "click": { "bindTo": "postpone" } }
							]
						}
					}
				}
			},
			{ "operation": "insert", "name": "UsrReviewer", "parentName": "Header", "propertyName": "items", "values": { "bindTo": "UsrReviewer", "layout": { "column": 0, "row": 0, "colSpan": 12 } } },
			{ "operation": "insert", "name": "UsrRemark", "parentName": "Header", "propertyName": "items", "values": { "bindTo": "UsrRemark", "layout": { "column": 0, "row": 1, "colSpan": 12 } } }
		]
	};
});
