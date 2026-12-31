define("UsrRowChange_FormPage", /**SCHEMA_DEPS*/["@creatio-devkit/common"]/**SCHEMA_DEPS*/, function/**SCHEMA_ARGS*/(sdk)/**SCHEMA_ARGS*/ {
	return {
		viewConfigDiff: /**SCHEMA_VIEW_CONFIG_DIFF*/[
			{
				"operation": "insert",
				"name": "UsrName",
				"parentName": "SideAreaProfileContainer",
				"propertyName": "items",
				"index": 0,
				"values": {
					"type": "crt.Input",
					"label": "$Resources.Strings.PDS_UsrName",
					"control": "$PDS_UsrName",
					"labelPosition": "above",
					"layoutConfig": {
						"column": 1,
						"row": 1,
						"colSpan": 1,
						"rowSpan": 1
					}
				}
			},
			{
				"operation": "insert",
				"name": "UsrAmount",
				"parentName": "SideAreaProfileContainer",
				"propertyName": "items",
				"index": 1,
				"values": {
					"type": "crt.NumberInput",
					"label": "$Resources.Strings.PDS_UsrAmount",
					"control": "$PDS_UsrAmount",
					"labelPosition": "above",
					"layoutConfig": {
						"column": 1,
						"row": 2,
						"colSpan": 1,
						"rowSpan": 1
					},
					"readonly": true
				}
			},
			{
				"operation": "insert",
				"name": "UsrAmountReload",
				"parentName": "SideAreaProfileContainer",
				"propertyName": "items",
				"index": 2,
				"values": {
					"type": "crt.NumberInput",
					"label": "$Resources.Strings.PDS_UsrAmountReload",
					"control": "$PDS_UsrAmountReload",
					"labelPosition": "above",
					"layoutConfig": {
						"column": 1,
						"row": 3,
						"colSpan": 1,
						"rowSpan": 1
					},
					"readonly": true
				}
			},
			{
				"operation": "insert",
				"name": "UsrAmountCompare",
				"parentName": "SideAreaProfileContainer",
				"propertyName": "items",
				"index": 3,
				"values": {
					"type": "crt.NumberInput",
					"label": "$Resources.Strings.PDS_UsrAmountCompare",
					"control": "$PDS_UsrAmountCompare",
					"labelPosition": "above",
					"layoutConfig": {
						"column": 1,
						"row": 4,
						"colSpan": 1,
						"rowSpan": 1
					},
					"readonly": true
				}
			},
			{
				"operation": "insert",
				"name": "RowButtons",
				"parentName": "GeneralInfoTabContainer",
				"propertyName": "items",
				"index": 0,
				"values": {
					"type": "crt.FlexContainer",
					"direction": "row",
					"gap": "small",
					"fitContent": true,
					"items": [],
					"layoutConfig": {
						"column": 1,
						"row": 1,
						"colSpan": 2,
						"rowSpan": 1
					}
				}
			},
			{
				"operation": "insert",
				"name": "RowOwnPage",
				"parentName": "RowButtons",
				"propertyName": "items",
				"index": 0,
				"values": {
					"type": "crt.Button",
					"caption": "#ResourceString(RowOwnPage_caption)#",
					"color": "default",
					"size": "medium",
					"clicked": {
						"request": "usr.ActOnRow",
						"params": {
							"action": "OwnPage"
						}
					}
				}
			},
			{
				"operation": "insert",
				"name": "RowMiniPage",
				"parentName": "RowButtons",
				"propertyName": "items",
				"index": 1,
				"values": {
					"type": "crt.Button",
					"caption": "#ResourceString(RowMiniPage_caption)#",
					"color": "default",
					"size": "medium",
					"clicked": {
						"request": "usr.ActOnRow",
						"params": {
							"action": "MiniPage"
						}
					}
				}
			},
			{
				"operation": "insert",
				"name": "RowAdd",
				"parentName": "RowButtons",
				"propertyName": "items",
				"index": 2,
				"values": {
					"type": "crt.Button",
					"caption": "#ResourceString(RowAdd_caption)#",
					"color": "default",
					"size": "medium",
					"clicked": {
						"request": "usr.ActOnRow",
						"params": {
							"action": "Add"
						}
					}
				}
			},
			{
				"operation": "insert",
				"name": "RowDelete",
				"parentName": "RowButtons",
				"propertyName": "items",
				"index": 3,
				"values": {
					"type": "crt.Button",
					"caption": "#ResourceString(RowDelete_caption)#",
					"color": "default",
					"size": "medium",
					"clicked": {
						"request": "usr.ActOnRow",
						"params": {
							"action": "Delete"
						}
					}
				}
			},
			{
				"operation": "insert",
				"name": "ItemsSummaries",
				"parentName": "GeneralInfoTabContainer",
				"propertyName": "items",
				"index": 1,
				"values": {
					"type": "crt.Summaries",
					"items": [],
					"visible": true,
					"expanded": true,
					"_designOptions": {
						"modelName": "ItemsDS"
					},
					"layoutConfig": {
						"column": 1,
						"row": 2,
						"colSpan": 2,
						"rowSpan": 1
					}
				}
			},
			{
				"operation": "insert",
				"name": "ItemsSum",
				"parentName": "ItemsSummaries",
				"propertyName": "items",
				"index": 0,
				"values": {
					"type": "crt.SummaryItem",
					"label": "#ResourceString(ItemsSum_label)#",
					"_designOptions": {
						"value": {
							"attribute": "ItemsSum_Value",
							"modelName": "ItemsDS",
							"expression": {
								"function": "sum",
								"columns": [
									{
										"type": "Column",
										"path": "UsrTotal"
									}
								],
								"resultDataValueType": 6
							}
						}
					}
				}
			},
			{
				"operation": "insert",
				"name": "ItemsGrid",
				"parentName": "GeneralInfoTabContainer",
				"propertyName": "items",
				"index": 2,
				"values": {
					"type": "crt.DataGrid",
					"items": "$Items",
					"primaryColumnName": "ItemsDS_Id",
					"fitContent": true,
					"features": {
						"rows": {
							"selection": {
								"enable": true,
								"multiple": true
							}
						},
						"editable": {
							"enable": true,
							"itemsCreation": false
						}
					},
					"columns": [
						{
							"id": "c7a1c1b0-0001-4b6c-9a51-000000000001",
							"code": "ItemsDS_UsrName",
							"caption": "#ResourceString(ItemsDS_UsrName)#",
							"dataValueType": 28
						},
						{
							"id": "c7a1c1b0-0001-4b6c-9a51-000000000002",
							"code": "ItemsDS_UsrTotal",
							"caption": "#ResourceString(ItemsDS_UsrTotal)#",
							"dataValueType": 6
						}
					],
					"layoutConfig": {
						"column": 1,
						"row": 3,
						"colSpan": 2,
						"rowSpan": 6
					}
				}
			}
		]/**SCHEMA_VIEW_CONFIG_DIFF*/,
		viewModelConfigDiff: /**SCHEMA_VIEW_MODEL_CONFIG_DIFF*/[
			{
				"operation": "merge",
				"path": [
					"attributes"
				],
				"values": {
					"PDS_UsrName": {
						"modelConfig": {
							"path": "PDS.UsrName"
						}
					},
					"PDS_UsrAmount": {
						"modelConfig": {
							"path": "PDS.UsrAmount"
						}
					},
					"PDS_UsrAmountReload": {
						"modelConfig": {
							"path": "PDS.UsrAmountReload"
						}
					},
					"PDS_UsrAmountCompare": {
						"modelConfig": {
							"path": "PDS.UsrAmountCompare"
						}
					},
					"ItemsStamp": {},
					"Items": {
						"isCollection": true,
						"modelConfig": {
							"path": "ItemsDS",
							"sortingConfig": {
								"default": [
									{
										"columnName": "UsrName",
										"direction": "asc"
									}
								]
							}
						},
						"viewModelConfig": {
							"attributes": {
								"ItemsDS_Id": {
									"modelConfig": {
										"path": "ItemsDS.Id"
									}
								},
								"ItemsDS_UsrName": {
									"modelConfig": {
										"path": "ItemsDS.UsrName"
									}
								},
								"ItemsDS_UsrTotal": {
									"modelConfig": {
										"path": "ItemsDS.UsrTotal"
									}
								}
							}
						}
					}
				}
			}
		]/**SCHEMA_VIEW_MODEL_CONFIG_DIFF*/,
		modelConfigDiff: /**SCHEMA_MODEL_CONFIG_DIFF*/[
			{
				"operation": "merge",
				"path": [],
				"values": {
					"primaryDataSourceName": "PDS",
					"dataSources": {
						"PDS": {
							"type": "crt.EntityDataSource",
							"scope": "page",
							"config": {
								"entitySchemaName": "UsrRowChangeParent"
							}
						},
						"ItemsDS": {
							"type": "crt.EntityDataSource",
							"scope": "viewElement",
							"config": {
								"entitySchemaName": "UsrRowChangeItem",
								"attributes": {
									"UsrName": {
										"path": "UsrName"
									},
									"UsrTotal": {
										"path": "UsrTotal"
									}
								}
							}
						}
					},
					"dependencies": {
						"ItemsDS": [
							{
								"attributePath": "UsrParent",
								"relationPath": "PDS.Id"
							}
						]
					}
				}
			}
		]/**SCHEMA_MODEL_CONFIG_DIFF*/,
		handlers: /**SCHEMA_HANDLERS*/[
			// Way 1, the event of the changed row: the column UsrAmount.
			{
				request: "crt.HandleModelEventRequest",
				handler: async (request, next) => {
					const result = await next?.handle(request);
					(window.rowChangeLog ??= []).push(`event ${request.modelName} ${request.modelEvent?.type}`);
					let ofRecord = request.modelName === "ItemsDS";
					if (ofRecord && request.modelEvent.type === "delete") {
						const removed = request.modelEvent.payload?.primaryAttributesValues || [];
						window.rowChangeReported = new Set([...(window.rowChangeReported || []), ...removed.flat().map((key) => key.value)]);
					}
					if (ofRecord && request.modelEvent.type === "create") {
						// The event of an added row comes for every record's rows: only a row of the open record counts.
						const filter = new sdk.FilterGroup();
						const added = request.modelEvent.payload.primaryAttributesValues.map(([key]) => key.value);
						filter.addSchemaColumnInFilterWithParameters(sdk.ComparisonType.Equal, "Id", added);
						filter.addSchemaColumnFilterWithParameter(sdk.ComparisonType.Equal, "UsrParent", await request.$context.Id);
						const items = await sdk.Model.create("UsrRowChangeItem");
						ofRecord = (await items.load({ attributes: ["Id"], parameters: [{ type: sdk.ModelParameterType.Filter, value: filter }] })).length > 0;
					}
					if (ofRecord) {
						await sdk.HandlerChainService.instance.process({
							type: "usr.RecalculateTotal", column: "UsrAmount", $context: request.$context, scopes: [...request.scopes]
						});
					}
					return result;
				}
			},
			// Way 1 for rows deleted with the toolbar of the list, for which no event is sent. A delete with the row's own menu
			// sends the event too: its total is already calculated when the event reported every deleted row.
			{
				request: "crt.DeleteRecordsRequest",
				handler: async (request, next) => {
					const deleted = await next?.handle(request);
					const ids = request.recordIds || [];
					const reported = ids.length > 0 && ids.every((id) => window.rowChangeReported?.has(id));
					(window.rowChangeLog ??= []).push(`delete request ${ids.length ? `${ids.length} ids` : "by filter"}${reported ? ", reported" : ""}`);
					if (deleted && !reported && request.dataSourceName === "ItemsDS") {
						await sdk.HandlerChainService.instance.process({
							type: "usr.RecalculateTotal", column: "UsrAmount", $context: request.$context, scopes: [...request.scopes]
						});
					}
					return deleted;
				}
			},
			// Way 1 for a row edited in the list itself: the page saved it, so no event is sent.
			{
				request: "crt.SaveRecordsRequest",
				handler: async (request, next) => {
					const saved = await next?.handle(request);
					if (saved && request.itemsAttributeName === "Items") {
						await sdk.HandlerChainService.instance.process({
							type: "usr.RecalculateTotal", column: "UsrAmount", $context: request.$context, scopes: [...request.scopes]
						});
					}
					return saved;
				}
			},
			// Way 1 for a row edited in the list and saved with the Save button of the page: no request names the list, so the
			// rows are asked before the save whether they have unsaved values.
			{
				request: "crt.SaveRecordRequest",
				handler: async (request, next) => {
					const rows = [...(await request.$context.Items || [])];
					const edited = (await Promise.all(rows.map((row) => row.HasUnsavedData))).some(Boolean);
					const saved = await next?.handle(request);
					if (saved && edited) {
						await sdk.HandlerChainService.instance.process({
							type: "usr.RecalculateTotal", column: "UsrAmount", $context: request.$context, scopes: [...request.scopes]
						});
					}
					return saved;
				}
			},
			// Way 2, a reload of the list: the column UsrAmountReload.
			{
				request: "crt.LoadDataRequest",
				handler: async (request, next) => {
					const result = await next?.handle(request);
					if (request.dataSourceName === "ItemsDS" && request.config?.loadType === "reload") {
						await sdk.HandlerChainService.instance.process({
							type: "usr.RecalculateTotal", column: "UsrAmountReload", $context: request.$context, scopes: [...request.scopes]
						});
					}
					return result;
				}
			},
			// Way 3, the list compared with what the page remembers of it: the column UsrAmountCompare.
			{
				request: "crt.HandleViewModelAttributeChangeRequest",
				handler: async (request, next) => {
					const result = await next?.handle(request);
					if (request.attributeName === "Items") {
						const model = await sdk.Model.create("UsrRowChangeItem");
						const filter = new sdk.FilterGroup();
						filter.addSchemaColumnFilterWithParameter(sdk.ComparisonType.Equal, "UsrParent", await request.$context.Id);
						const rows = await model.load({ attributes: ["Id", "UsrTotal"], parameters: [{ type: sdk.ModelParameterType.Filter, value: filter }] });
						const stamp = JSON.stringify(rows.map((row) => [row.Id, row.UsrTotal]).sort());
						const previous = await request.$context.ItemsStamp;
						if (previous !== stamp) {
							await request.$context.set("ItemsStamp", stamp);
							if (previous) {
								await sdk.HandlerChainService.instance.process({
									type: "usr.RecalculateTotal", column: "UsrAmountCompare", $context: request.$context, scopes: [...request.scopes]
								});
							}
						}
					}
					return result;
				}
			},
			// The same recalculation for all three: read the total from the database, write it to the record, show it.
			{
				request: "usr.RecalculateTotal",
				handler: async (request, next) => {
					(window.rowChangeLog ??= []).push(`recalculated ${request.column}`);
					const id = await request.$context.Id;
					const filter = new sdk.FilterGroup();
					filter.addSchemaColumnFilterWithParameter(sdk.ComparisonType.Equal, "UsrParent", id);
					const items = await sdk.Model.create("UsrRowChangeItem");
					const [row] = await items.load({
						attributes: [{
							name: "Total", path: "UsrTotal", type: "function",
							functionConfig: { type: "aggregation", aggregation: sdk.AggregationFunction.Sum, aggregationEval: "all" }
						}],
						parameters: [{ type: sdk.ModelParameterType.Filter, value: filter }]
					});
					const total = row?.Total || 0;
					const parents = await sdk.Model.create("UsrRowChangeParent");
					await parents.update({ [request.column]: total }, [{ type: "primaryColumnValue", value: id }]);
					await request.$context.set("PDS_" + request.column, total, { silent: true });
					return next?.handle(request);
				}
			},
			// The four buttons: what a user does with a row, on the first row (delete: on the last one).
			{
				request: "usr.ActOnRow",
				handler: async (request, next) => {
					const parentId = await request.$context.Id;
					const filter = new sdk.FilterGroup();
					filter.addSchemaColumnFilterWithParameter(sdk.ComparisonType.Equal, "UsrParent", parentId);
					const model = await sdk.Model.create("UsrRowChangeItem");
					const rows = await model.load({ attributes: ["Id", "UsrName"], parameters: [{ type: sdk.ModelParameterType.Filter, value: filter }] });
					rows.sort((a, b) => a.UsrName.localeCompare(b.UsrName));
					const first = rows[0]?.Id, last = rows[rows.length - 1]?.Id;
					const requests = {
						OwnPage: { type: "crt.OpenPageRequest", schemaName: "UsrRowChangeItem_FormPage", modelInitConfigs: [{ action: "edit", recordId: first }] },
						MiniPage: { type: "crt.OpenPageRequest", schemaName: "UsrRowChangeItem_MiniPage", modelInitConfigs: [{ action: "edit", recordId: first }] },
						Add: {
							type: "crt.OpenPageRequest", schemaName: "UsrRowChangeItem_FormPage",
							modelInitConfigs: [{ action: "add", defaultValues: [{ attributeName: "UsrParent", value: parentId }, { attributeName: "UsrName", value: "Row 9 (added)" }] }]
						},
						Delete: { type: "crt.DeleteRecordRequest", itemsAttributeName: "Items", recordId: last }
					};
					await sdk.HandlerChainService.instance.process({ ...requests[request.action], $context: request.$context, scopes: [...request.scopes] });
					return next?.handle(request);
				}
			}
		]/**SCHEMA_HANDLERS*/,
		converters: /**SCHEMA_CONVERTERS*/{}/**SCHEMA_CONVERTERS*/,
		validators: /**SCHEMA_VALIDATORS*/{}/**SCHEMA_VALIDATORS*/
	};
});
