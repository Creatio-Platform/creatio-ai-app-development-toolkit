define("UsrDemoHelpers", ["@creatio-devkit/common"], function (sdk) {
	// AC-3 helpers shared by the demo pages
	function pad(value) { return String(value).padStart(2, "0"); }
	return { pad };
});
