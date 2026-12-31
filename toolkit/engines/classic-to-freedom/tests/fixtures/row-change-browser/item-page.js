define("UsrRowChangeItem_FormPage", /**SCHEMA_DEPS*/[]/**SCHEMA_DEPS*/, function/**SCHEMA_ARGS*/()/**SCHEMA_ARGS*/ {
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
				"name": "UsrTotal",
				"parentName": "SideAreaProfileContainer",
				"propertyName": "items",
				"index": 1,
				"values": {
					"type": "crt.NumberInput",
					"label": "$Resources.Strings.PDS_UsrTotal",
					"control": "$PDS_UsrTotal",
					"labelPosition": "above",
					"layoutConfig": {
						"column": 1,
						"row": 2,
						"colSpan": 1,
						"rowSpan": 1
					}
				}
			},
			{
				"operation": "insert",
				"name": "PlusTen",
				"parentName": "SideAreaProfileContainer",
				"propertyName": "items",
				"index": 2,
				"values": {
					"type": "crt.Button",
					"caption": "#ResourceString(PlusTen_caption)#",
					"color": "default",
					"size": "medium",
					"clicked": {
						"request": "usr.PlusTen"
					},
					"layoutConfig": {
						"column": 1,
						"row": 3,
						"colSpan": 1,
						"rowSpan": 1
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
					"PDS_UsrTotal": {
						"modelConfig": {
							"path": "PDS.UsrTotal"
						}
					},
					"PDS_UsrParent": {
						"modelConfig": {
							"path": "PDS.UsrParent"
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
								"entitySchemaName": "UsrRowChangeItem"
							}
						}
					}
				}
			}
		]/**SCHEMA_MODEL_CONFIG_DIFF*/,
		handlers: /**SCHEMA_HANDLERS*/[
			{
				request: "usr.PlusTen",
				handler: async (request, next) => {
					request.$context.PDS_UsrTotal = (await request.$context.PDS_UsrTotal || 0) + 10;
					return next?.handle(request);
				}
			}
		]/**SCHEMA_HANDLERS*/,
		converters: /**SCHEMA_CONVERTERS*/{}/**SCHEMA_CONVERTERS*/,
		validators: /**SCHEMA_VALIDATORS*/{}/**SCHEMA_VALIDATORS*/
	};
});
