define("UsrDemoV5App_SharedModule", ["@creatio-devkit/common", "UsrDemoHelperModule"], function(sdk, helper) {
	"use strict";

	const idOf = (value) => (value && typeof value === "object" ? value.value : value) || null;

	// Flags start closed: a read that fails leaves them closed and the user is told.
	async function applyFlagsFailClosed($context, read, toValues, failureMessage) {
		let answer = null;
		let failed = false;
		try {
			answer = await read();
		} catch (e) {
			console.error(e);
			failed = true;
		}
		$context.setValue(toValues(answer, failed), { preventAttributeChangeRequest: true });
		if (failed) {
			await helper.showInformationDialog({ $context: $context, message: failureMessage });
		}
		return { failed: failed, answer: answer };
	}

	return {
		idOf: idOf,
		applyFlagsFailClosed: applyFlagsFailClosed
	};
});
