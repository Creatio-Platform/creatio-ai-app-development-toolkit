define("UsrDemoV5App_ItemFormPageModule", ["@creatio-devkit/common", "UsrDemoHelperModule", "UsrDemoV5App_SharedModule"], function(sdk, helper, shared) {
	"use strict";

	const ITEM_FLAGS_ATTRIBUTES = ["CanEditItem", "CanDeleteItem"];

	// One record by its id, or null.
	async function readItem(recordId, attributes) {
		const model = await sdk.Model.create("UsrDemoItem");
		const filters = new sdk.FilterGroup();
		await filters.addSchemaColumnFilterWithParameter(sdk.ComparisonType.Equal, "Id", recordId);
		const rows = await model.load({
			attributes: attributes,
			parameters: [{ type: sdk.ModelParameterType.Filter, value: filters }]
		});
		return rows?.[0] || null;
	}

	// The newest price of the item that starts on or before the date.
	async function readItemPrice(itemId, date) {
		const filters = new sdk.FilterGroup();
		await filters.addSchemaColumnFilterWithParameter(sdk.ComparisonType.Equal, "Item", itemId);
		await filters.addSchemaColumnFilterWithParameter(sdk.ComparisonType.Less_or_equal, "StartDate", date);
		const model = await sdk.Model.create("UsrDemoItemPrice");
		const rows = await model.load({
			attributes: ["Price", "PriceScale"],
			parameters: [{ type: sdk.ModelParameterType.Filter, value: filters }],
			options: {
				pagingConfig: { rowCount: 1 },
				sortingConfig: { columns: [{ columnName: "StartDate", direction: "desc" }] }
			}
		});
		const row = rows?.[0];
		return row ? Number(row.Price) / Math.pow(10, row.PriceScale || 0) : null;
	}

	// { isPackaged, unitName } of the item's unit.
	async function readItemUnit(itemId) {
		const filters = new sdk.FilterGroup();
		await filters.addSchemaColumnFilterWithParameter(sdk.ComparisonType.Equal, "Item", itemId);
		await filters.addSchemaColumnFilterWithParameter(sdk.ComparisonType.Equal, "IsPrimary", true);
		const model = await sdk.Model.create("UsrDemoItemUnit");
		const rows = await model.load({
			attributes: ["Id", { name: "UnitName", path: "Unit.Name" }],
			parameters: [{ type: sdk.ModelParameterType.Filter, value: filters }],
			options: { pagingConfig: { rowCount: 1 } }
		});
		const row = rows?.[0];
		return { isPackaged: !!row, unitName: row?.UnitName || "" };
	}

	// The open discount of the account, or null.
	async function readOpenDiscount(accountId) {
		const model = await sdk.Model.create("UsrDemoDiscount");
		const filters = new sdk.FilterGroup();
		await filters.addSchemaColumnFilterWithParameter(sdk.ComparisonType.Equal, "Account", accountId);
		await filters.addSchemaColumnFilterWithParameter(sdk.ComparisonType.Equal, "IsOpen", true);
		const rows = await model.load({
			attributes: ["Id", "Percent"],
			parameters: [{ type: sdk.ModelParameterType.Filter, value: filters }]
		});
		const first = rows?.[0];
		return first ? Number(first.Percent) : null;
	}

	// A caller of the one-record read is a use of it, not a repeat.
	async function readItemName(itemId) {
		const item = await readItem(itemId, ["Name"]);
		return item?.Name || "";
	}

	// The flags go through the shared fail-closed helper.
	async function applyItemFlags($context, failureMessage) {
		return shared.applyFlagsFailClosed($context,
			() => helper.getOperationsAndFeaturesStateRequest(ITEM_FLAGS_ATTRIBUTES),
			(answer) => ({ CanEditItem: answer?.[0] === true, CanDeleteItem: answer?.[1] === true }),
			failureMessage);
	}

	// The edit lock written out again although the module imports the shared helper.
	async function applyEditLock($context, failureMessage) {
		let canEdit = false;
		let failed = false;
		try {
			canEdit = (await readItem(shared.idOf(await $context.Id), ["IsLocked"]))?.IsLocked !== true;
		} catch (e) {
			console.error(e);
			failed = true;
		}
		$context.setValue({ CanEditFields: canEdit }, { preventAttributeChangeRequest: true });
		if (failed) {
			await helper.showInformationDialog({ $context: $context, message: failureMessage });
		}
		return canEdit;
	}

	return {
		readItemPrice: readItemPrice,
		readItemUnit: readItemUnit,
		readOpenDiscount: readOpenDiscount,
		readItemName: readItemName,
		applyItemFlags: applyItemFlags,
		applyEditLock: applyEditLock
	};
});
