/* global QUnit */
QUnit.config.autostart = false;

sap.ui.require(["deudoresapp/deudorescpi/test/integration/AllJourneys"
], function () {
	QUnit.start();
});
