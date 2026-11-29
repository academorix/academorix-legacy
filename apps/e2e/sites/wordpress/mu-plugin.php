<?php
/**
 * Plugin Name: Academorix smoke test hooks (CI only)
 *
 * Copied into wp-content/mu-plugins of the throw-away WordPress that the `sites-smoke` workflow starts. It
 * lets `wp eval-file stored-connection.php` call the plugin's real admin handlers in one PHP process: the
 * handlers redirect and stop with `exit` (academorix_widgets_finish) or wp_die, which would end the script.
 * Nothing here changes what the handlers store.
 */

class Academorix_Smoke_Finish extends Exception {}

// The plugin defines this one only `if ( ! function_exists(...) )`; a must-use plugin loads first.
function academorix_widgets_finish() {
	throw new Academorix_Smoke_Finish( 'finish' );
}

// Remember where a handler wanted to redirect, and send no header.
add_filter(
	'wp_redirect',
	function ( $location ) {
		$GLOBALS['amx_redirects'][] = $location;
		return false;
	}
);

// wp_die (a refused nonce, a missing capability, wp_send_json_*) stops the handler, not the process.
$amx_die = function () {
	return function () {
		throw new Academorix_Smoke_Finish( 'die' );
	};
};
add_filter( 'wp_die_handler', $amx_die );
add_filter( 'wp_die_ajax_handler', $amx_die );
add_filter( 'wp_die_json_handler', $amx_die );
