define("MembershipPage", [], function() {
	return {
		entitySchemaName: "Membership",
		methods: {
			onRenewClick: function() {
				this.set("RenewalDate", new Date());
			}
		},
		diff: /**SCHEMA_DIFF*/[
			{ "operation": "insert", "name": "Tab1", "parentName": "Tabs", "propertyName": "tabs", "values": { "itemType": 15, "isTab": true } },
			{ "operation": "insert", "name": "Number", "parentName": "Tab1", "propertyName": "items", "values": { "bindTo": "Number" } },
			{ "operation": "insert", "name": "RenewalDate", "parentName": "Tab1", "propertyName": "items", "values": { "bindTo": "RenewalDate" } },
			{ "operation": "insert", "name": "RenewButton", "parentName": "Tab1", "propertyName": "items", "values": { "itemType": 5, "click": { "bindTo": "onRenewClick" } } }
		]/**SCHEMA_DIFF*/
	};
});
