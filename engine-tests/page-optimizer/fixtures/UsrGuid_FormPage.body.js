define("UsrGuid_FormPage", /**SCHEMA_DEPS*/["@creatio-devkit/common"]/**SCHEMA_DEPS*/, function/**SCHEMA_ARGS*/(sdk)/**SCHEMA_ARGS*/ {
	const OWNER_ID = "7f3a1c52-0d4e-4b9a-8c61-2e5f9a0b3d17";
	return {
		viewConfigDiff: /**SCHEMA_VIEW_CONFIG_DIFF*/[]/**SCHEMA_VIEW_CONFIG_DIFF*/,
		viewModelConfigDiff: /**SCHEMA_VIEW_MODEL_CONFIG_DIFF*/[]/**SCHEMA_VIEW_MODEL_CONFIG_DIFF*/,
		modelConfigDiff: /**SCHEMA_MODEL_CONFIG_DIFF*/[]/**SCHEMA_MODEL_CONFIG_DIFF*/,
		handlers: /**SCHEMA_HANDLERS*/[
			{
				request: "usr.Assign",
				handler: async (request, next) => {
					request.$context.Owner = "7f3a1c52-0d4e-4b9a-8c61-2e5f9a0b3d17";
					return next?.handle(request);
				}
			},
			{
				request: "usr.Reassign",
				handler: async (request, next) => {
					request.$context.Owner = "0b9d2c3e-5a71-4f08-9c2d-6e1a4b7f8c90";
					return next?.handle(request);
				}
			}
		]/**SCHEMA_HANDLERS*/,
		converters: /**SCHEMA_CONVERTERS*/{}/**SCHEMA_CONVERTERS*/,
		validators: /**SCHEMA_VALIDATORS*/{}/**SCHEMA_VALIDATORS*/
	};
});
