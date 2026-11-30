define("BaseSectionV2", [], function() {
	return {
		methods: {
			linkClicked: function(rowId, columnName) {
				var handled = this.phoneLinkClicked(rowId, columnName);
				return !(handled || !this.callParent(arguments));
			}
		}
	};
});
