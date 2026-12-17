define("UsrDemoV5App_QuotaFormPageModule", ["UsrDemoHelperModule"], function(helper) {
	"use strict";

	const EDIT_QUOTA_OPERATION = "CanEditDemoQuota";
	const CAN_EDIT_QUOTA_ATTRIBUTE = "CanEditQuota";

	function isValidQuota(quota) {
		return quota === null || quota === undefined || quota === "" || Number(quota) >= 0;
	}

	// The quota fields stay locked unless the right is read and granted.
	async function readEditQuotaRight($context, failureMessage) {
		let canEdit = false;
		let failed = false;
		try {
			const [rights] = await helper.getOperationsAndFeaturesStateRequest([EDIT_QUOTA_OPERATION]);
			canEdit = Array.isArray(rights) && rights[0] === true;
		} catch (e) {
			console.error(e);
			failed = true;
		}
		await $context.set(CAN_EDIT_QUOTA_ATTRIBUTE, canEdit);
		if (failed) {
			await helper.showInformationDialog({ $context: $context, message: failureMessage });
		}
		return !failed;
	}

	return {
		isValidQuota: isValidQuota,
		readEditQuotaRight: readEditQuotaRight
	};
});
