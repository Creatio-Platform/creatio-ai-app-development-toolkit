// The client module of the guide `page-schema-list-row-changes`, with the names of this folder and one line that logs.
define("UsrRowChangeTotals", ["@creatio-devkit/common"], function(sdk) {
    const LINE = "UsrRowChangeItem", ORDER = "UsrRowChangeParent";
    const linesOf = (orderId) => {
        const filter = new sdk.FilterGroup();
        filter.addSchemaColumnFilterWithParameter(sdk.ComparisonType.Equal, "UsrParent", orderId);
        return filter;
    };
    const byFilter = (value) => [{ type: sdk.ModelParameterType.Filter, value }];

    const deletedRows = new Set();

    // One deleted row sends the event and the delete request, in either order: true for the first of the two.
    // The toolbar deletes by filter and names no rows: always true.
    function isNewDelete(ids) {
        const isNew = !ids?.length || ids.some((id) => !deletedRows.has(id));
        ids?.forEach((id) => deletedRows.add(id));
        return isNew;
    }

    // False for an added row of another order: its event comes too. False for a delete that is already calculated.
    async function changesTotal(request) {
        const { type, payload } = request.modelEvent;
        const ids = (payload?.primaryAttributesValues || []).flat().map((key) => key.value);
        if (type === "delete") {
            return isNewDelete(ids);
        }
        if (type !== "create") {
            return true;
        }
        const filter = linesOf(await request.$context.Id);
        filter.addSchemaColumnInFilterWithParameters(sdk.ComparisonType.Equal, "Id", ids);
        const lines = await sdk.Model.create(LINE);
        return (await lines.load({ attributes: ["Id"], parameters: byFilter(filter) })).length > 0;
    }

    async function hasEditedRows(request) {
        const rows = [...(await request.$context.Items || [])];
        return (await Promise.all(rows.map((row) => row.HasUnsavedData))).some(Boolean);
    }

    async function recalculate(request) {
        (window.rowChangeLog ??= []).push("recalculated UsrAmount");
        const orderId = await request.$context.Id;
        const lines = await sdk.Model.create(LINE);
        const [row] = await lines.load({
            attributes: [{ name: "Total", path: "UsrTotal", type: "function",
                functionConfig: { type: "aggregation", aggregation: sdk.AggregationFunction.Sum, aggregationEval: "all" } }],
            parameters: byFilter(linesOf(orderId))
        });
        const total = row?.Total || 0;
        const orders = await sdk.Model.create(ORDER);
        await orders.update({ UsrAmount: total }, [{ type: "primaryColumnValue", value: orderId }]);
        await request.$context.set("PDS_UsrAmount", total, { silent: true });
    }

    return { changesTotal, isNewDelete, hasEditedRows, recalculate };
});
