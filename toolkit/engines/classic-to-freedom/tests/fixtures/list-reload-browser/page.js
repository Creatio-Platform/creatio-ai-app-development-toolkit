define("UsrReloadRace_Page", /**SCHEMA_DEPS*/["@creatio-devkit/common"]/**SCHEMA_DEPS*/, function/**SCHEMA_ARGS*/(sdk)/**SCHEMA_ARGS*/ {
	return {
		viewConfigDiff: /**SCHEMA_VIEW_CONFIG_DIFF*/[
			{
				"operation": "insert",
				"name": "RaceButtons",
				"parentName": "MainContainer",
				"propertyName": "items",
				"index": 0,
				"values": {
					"type": "crt.FlexContainer",
					"direction": "row",
					"items": [],
					"fitContent": true,
					"gap": "small"
				}
			},
			{
				"operation": "insert",
				"name": "CaseA",
				"parentName": "RaceButtons",
				"propertyName": "items",
				"index": 0,
				"values": {
					"type": "crt.Button",
					"caption": "#ResourceString(CaseA_caption)#",
					"color": "default",
					"size": "medium",
					"clicked": {
						"request": "usr.UpdateRows",
						"params": {
							"reload": "plain"
						}
					}
				}
			},
			{
				"operation": "insert",
				"name": "CaseB",
				"parentName": "RaceButtons",
				"propertyName": "items",
				"index": 1,
				"values": {
					"type": "crt.Button",
					"caption": "#ResourceString(CaseB_caption)#",
					"color": "default",
					"size": "medium",
					"clicked": {
						"request": "usr.UpdateRows",
						"params": {
							"reload": "keep"
						}
					}
				}
			},
			{
				"operation": "insert",
				"name": "CaseC",
				"parentName": "RaceButtons",
				"propertyName": "items",
				"index": 2,
				"values": {
					"type": "crt.Button",
					"caption": "#ResourceString(CaseC_caption)#",
					"color": "default",
					"size": "medium",
					"clicked": {
						"request": "usr.UpdateRows",
						"params": {
							"reload": "none"
						}
					}
				}
			},
			{
				"operation": "insert",
				"name": "RaceGrid",
				"parentName": "MainContainer",
				"propertyName": "items",
				"index": 1,
				"values": {
					"type": "crt.DataGrid",
					"items": "$Rows",
					"primaryColumnName": "RowsDS_Id",
					"fitContent": false,
					"features": {
						"rows": {
							"selection": {
								"enable": true,
								"multiple": true
							}
						},
						"editable": {
							"enable": false
						}
					},
					"columns": [
						{
							"id": "b6a1c1b0-0001-4b6c-9a51-000000000001",
							"code": "RowsDS_UsrName",
							"caption": "#ResourceString(RowsDS_UsrName)#",
							"dataValueType": 27
						},
						{
							"id": "b6a1c1b0-0001-4b6c-9a51-000000000002",
							"code": "RowsDS_UsrIsActive",
							"caption": "#ResourceString(RowsDS_UsrIsActive)#",
							"dataValueType": 12
						},
						{
							"id": "b6a1c1b0-0001-4b6c-9a51-000000000003",
							"code": "RowsDS_UsrRun",
							"caption": "#ResourceString(RowsDS_UsrRun)#",
							"dataValueType": 4
						}
					]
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
					"Rows": {
						"isCollection": true,
						"modelConfig": {
							"path": "RowsDS",
							"sortingConfig": {
								"default": [
									{
										"direction": "asc",
										"columnName": "UsrName"
									}
								]
							}
						},
						"viewModelConfig": {
							"attributes": {
								"RowsDS_Id": {
									"modelConfig": {
										"path": "RowsDS.Id"
									}
								},
								"RowsDS_UsrName": {
									"modelConfig": {
										"path": "RowsDS.UsrName"
									}
								},
								"RowsDS_UsrIsActive": {
									"modelConfig": {
										"path": "RowsDS.UsrIsActive"
									}
								},
								"RowsDS_UsrRun": {
									"modelConfig": {
										"path": "RowsDS.UsrRun"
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
					"dataSources": {
						"RowsDS": {
							"type": "crt.EntityDataSource",
							"scope": "viewElement",
							"config": {
								"entitySchemaName": "UsrReloadRaceRow",
								"attributes": {
									"UsrName": {
										"path": "UsrName"
									},
									"UsrIsActive": {
										"path": "UsrIsActive"
									},
									"UsrRun": {
										"path": "UsrRun"
									}
								}
							}
						}
					}
				}
			}
		]/**SCHEMA_MODEL_CONFIG_DIFF*/,
		handlers: /**SCHEMA_HANDLERS*/[
			{
				request: "usr.UpdateRows",
				handler: async (request, next) => {
					const model = await sdk.Model.create("UsrReloadRaceRow");
					const rows = await model.load({ attributes: ["Id", "UsrName", "UsrIsActive", "UsrRun"], parameters: [] });
					for (const row of rows.filter((x) => !x.UsrName.startsWith("Row 8"))) {
						await model.update({ UsrIsActive: !row.UsrIsActive, UsrRun: row.UsrRun + 1 }, [{ type: "primaryColumnValue", value: row.Id }]);
					}
					if (request.reload !== "none") {
						const config = request.reload === "keep" ? { loadType: "reload", useLastLoadParameters: true } : { loadType: "reload" };
						await sdk.HandlerChainService.instance.process({
							type: "crt.LoadDataRequest",
							$context: request.$context,
							scopes: [...request.scopes],
							dataSourceName: "RowsDS",
							config
						});
					}
					return next?.handle(request);
				}
			}
		]/**SCHEMA_HANDLERS*/,
		converters: /**SCHEMA_CONVERTERS*/{}/**SCHEMA_CONVERTERS*/,
		validators: /**SCHEMA_VALIDATORS*/{}/**SCHEMA_VALIDATORS*/
	};
});
