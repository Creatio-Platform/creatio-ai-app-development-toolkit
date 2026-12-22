define("UsrDemo_FormPage", /**SCHEMA_DEPS*/["@creatio-devkit/common", "UsrDemoHelpers"]/**SCHEMA_DEPS*/, function/**SCHEMA_ARGS*/(sdk, helpers)/**SCHEMA_ARGS*/ {
	return {
		viewConfigDiff: /**SCHEMA_VIEW_CONFIG_DIFF*/[]/**SCHEMA_VIEW_CONFIG_DIFF*/,
		viewModelConfigDiff: /**SCHEMA_VIEW_MODEL_CONFIG_DIFF*/[]/**SCHEMA_VIEW_MODEL_CONFIG_DIFF*/,
		modelConfigDiff: /**SCHEMA_MODEL_CONFIG_DIFF*/[]/**SCHEMA_MODEL_CONFIG_DIFF*/,
		handlers: /**SCHEMA_HANDLERS*/[
			{
				request: "crt.HandleViewModelInitRequest",
				handler: async (request, next) => {
					// D12 keep the owner in sync
					await next?.handle(request);
				}
			},
			{
				request: "usr.Go",
				handler: async (request, next) => {
					try {
						await request.$context.save();
					} catch (e) {
						console.log(e);
					}
				}
			}
		]/**SCHEMA_HANDLERS*/,
		converters: /**SCHEMA_CONVERTERS*/{}/**SCHEMA_CONVERTERS*/,
		validators: /**SCHEMA_VALIDATORS*/{}/**SCHEMA_VALIDATORS*/
	};
});
