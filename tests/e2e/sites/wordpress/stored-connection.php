<?php
/**
 * SI7: the WordPress plugin's stored connection, in a REAL WordPress with a REAL database.
 *
 * Run by .github/workflows/sites-smoke.yml through WP-CLI:
 *   wp eval-file stored-connection.php write   (as the admin; changes the option several ways)
 *   wp eval-file stored-connection.php read    (a NEW php process: what the database kept)
 *
 * The verdict that created this check (HIGH-RISK-VERDICTS, SI7): "The WordPress plugin's settings sanitizer
 * runs on every internal save and throws the connection record away, which ends in an endless reload loop."
 * In a real WordPress, `register_setting` puts the sanitizer on `sanitize_option_academorix_widgets`, and
 * every `update_option` runs it. So every write below goes through the plugin's own handlers and the real
 * option API, and the result is read back from the `wp_options` table itself, not from the option cache.
 *
 * Prints one JSON line per check ({"name":"…","ok":true|false}); the exit status is 1 when any is false.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit( 1 );
}

$mode = isset( $args[0] ) ? $args[0] : 'write';
$KEY  = 'pk_test_ae1_' . str_repeat( 'a', 32 );
$KEY2 = 'pk_test_ae1_' . str_repeat( 'b', 32 );
$HOST = 'elitesports.sites.academorix.com';

$GLOBALS['amx_failed'] = 0;
function amx_check( $name, $ok ) {
	if ( ! $ok ) {
		$GLOBALS['amx_failed']++;
	}
	echo wp_json_encode( array( 'name' => $name, 'ok' => (bool) $ok ) ) . "\n";
}

/** The option as the database holds it: no object cache, no autoload cache. */
function amx_stored() {
	global $wpdb;
	wp_cache_flush();
	$raw = $wpdb->get_var( $wpdb->prepare( "SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", 'academorix_widgets' ) );
	return null === $raw ? null : maybe_unserialize( $raw );
}

/** Runs a handler that ends with academorix_widgets_finish() / wp_die (see mu-plugin.php). */
function amx_run( $fn ) {
	$GLOBALS['amx_redirects'] = array();
	ob_start();
	try {
		call_user_func( $fn );
	} catch ( Academorix_Smoke_Finish $e ) {
		// The handler's normal ending.
	}
	ob_end_clean();
	return end( $GLOBALS['amx_redirects'] );
}

if ( ! function_exists( 'academorix_widgets_save_connection' ) ) {
	// The admin half of the plugin is loaded only for wp-admin; WP-CLI is not wp-admin.
	require_once ACADEMORIX_WIDGETS_DIR . 'includes/settings.php';
}
if ( ! function_exists( 'add_settings_error' ) ) {
	// The sanitizer reports a refused value with it; wp-admin (options.php) has it, WP-CLI does not load it.
	require_once ABSPATH . 'wp-admin/includes/template.php';
}
academorix_widgets_register_settings(); // what `admin_init` does in a browser.
amx_check( 'the plugin is active', in_array( 'academorix-widgets/academorix-widgets.php', (array) get_option( 'active_plugins' ), true ) );
amx_check( 'the settings sanitizer is registered on the option, as register_setting does', false !== has_filter( 'sanitize_option_academorix_widgets', 'academorix_widgets_sanitize_options' ) );

if ( 'read' === $mode ) {
	// A new process: nothing from the write phase is in memory.
	$o = academorix_widgets_options();
	$s = amx_stored();
	amx_check( 'read: the option is in the database', is_array( $s ) );
	amx_check( 'read: the key survived the process', $o['key'] === $KEY && $s['key'] === $KEY );
	amx_check( 'read: the site address survived', $o['site'] === 'https://' . $HOST );
	amx_check( 'read: the connection record survived (academy, who, status)', 'Elite Sports Academy' === $o['academy'] && 'Mariam Saleh' === $o['by'] && 'connected' === $o['status'] );
	amx_check( 'read: the plugin says connected (no reconnect loop)', 'connected' === academorix_widgets_status() );
	exit( $GLOBALS['amx_failed'] > 0 ? 1 : 0 );
}

// --- write phase -------------------------------------------------------------------------------------
wp_set_current_user( 1 ); // the administrator `wp core install` created.
delete_option( 'academorix_widgets' );
amx_check( 'unconfigured: the plugin says so', 'unconfigured' === academorix_widgets_status() );

// 1. The connection's answer (the admin's browser posts it to admin-post.php).
$good = array(
	'key'       => $KEY,
	'shop'      => academorix_widgets_home_origin(),
	'site_host' => $HOST,
	'academy'   => '<b>Elite Sports Academy</b>',
	'by'        => 'Mariam Saleh',
	'at'        => gmdate( 'c', time() - 60 ),
	'console'   => 'https://app.academorix.com',
);
$_POST                   = $good;
$_REQUEST['_wpnonce']    = wp_create_nonce( 'academorix_widgets_save_connection' );
$to                      = amx_run( 'academorix_widgets_save_connection' );
$s                       = amx_stored();
amx_check( 'save: the handler answered "connected"', is_string( $to ) && false !== strpos( $to, 'academorix_notice=connected' ) );
amx_check( 'save: the connection is in the database after the sanitizer ran (SI7)', is_array( $s ) && 'connected' === $s['status'] && $KEY === $s['key'] && 'https://' . $HOST === $s['site'] );
amx_check( 'save: the names are text, not markup', is_array( $s ) && 'Elite Sports Academy' === $s['academy'] && 'Mariam Saleh' === $s['by'] );
amx_check( 'save: a console that is Academorix is kept', is_array( $s ) && 'https://app.academorix.com' === $s['console'] );
amx_check( 'save: read back through the plugin', 'connected' === academorix_widgets_status() && academorix_widgets_options()['key'] === $KEY );
amx_check( 'save: the sanitizer is still registered afterwards', false !== has_filter( 'sanitize_option_academorix_widgets', 'academorix_widgets_sanitize_options' ) );

// 2. A refused answer changes nothing.
$_POST                = array_merge( $good, array( 'shop' => 'https://evil.example' ) );
$_REQUEST['_wpnonce'] = wp_create_nonce( 'academorix_widgets_save_connection' );
$to                   = amx_run( 'academorix_widgets_save_connection' );
amx_check( 'save: another shop address is refused and the stored connection is untouched', false !== strpos( (string) $to, 'expired' ) && is_array( amx_stored() ) && amx_stored()['key'] === $KEY && 'connected' === amx_stored()['status'] );

// 3. The browser's check result (admin-ajax.php).
if ( ! defined( 'DOING_AJAX' ) ) {
	define( 'DOING_AJAX', true );
}
$_POST                = array( 'result' => 'revoked' );
$_REQUEST['_ajax_nonce'] = wp_create_nonce( 'academorix_widgets_status' );
amx_run( 'academorix_widgets_store_status' );
$s = amx_stored();
amx_check( 'status: "revoked" is stored with the day, and the rest of the record is kept (SI7)', is_array( $s ) && 'revoked' === $s['status'] && $s['revoked_at'] > 0 && $KEY === $s['key'] && 'Elite Sports Academy' === $s['academy'] );
$_POST = array( 'result' => 'connected' );
amx_run( 'academorix_widgets_store_status' );
amx_check( 'status: "connected" again clears the day', 'connected' === academorix_widgets_status() && 0 === amx_stored()['revoked_at'] );

// 4. The settings form (options.php runs the sanitizer on update_option).
update_option( 'academorix_widgets', array( 'site' => 'https://' . $HOST, 'key' => $KEY, 'version' => 'pinned' ) );
$s = amx_stored();
amx_check( 'form: the same address and key keep the connection and take the form\'s version', is_array( $s ) && 'connected' === $s['status'] && 'Elite Sports Academy' === $s['academy'] && 'pinned' === $s['version'] );
update_option( 'academorix_widgets', array( 'site' => 'https://' . $HOST, 'key' => $KEY2, 'version' => 'latest' ) );
$s = amx_stored();
amx_check( 'form: another key forgets the record that was about the old key', is_array( $s ) && '' === $s['status'] && '' === $s['academy'] && $KEY2 === $s['key'] );
update_option( 'academorix_widgets', array( 'site' => 'javascript:alert(1)', 'key' => 'sk_live_secret' ) );
$s = amx_stored();
amx_check( 'form: a bad address and a secret-looking key are refused', is_array( $s ) && 'https://' . $HOST === $s['site'] && $KEY2 === $s['key'] );

// 5. Disconnect.
$_POST                = array();
$_REQUEST['_wpnonce'] = wp_create_nonce( 'academorix_widgets_disconnect' );
$to                   = amx_run( 'academorix_widgets_disconnect' );
$s                    = amx_stored();
amx_check( 'disconnect: the key and the record are gone, the site address stays', is_array( $s ) && '' === $s['key'] && '' === $s['status'] && 'https://' . $HOST === $s['site'] );

// 6. Connect again, and leave it connected for the read phase and the page check.
$_POST                = $good;
$_REQUEST['_wpnonce'] = wp_create_nonce( 'academorix_widgets_save_connection' );
amx_run( 'academorix_widgets_save_connection' );
amx_check( 'connect again: the stored connection is the good one', is_array( amx_stored() ) && 'connected' === amx_stored()['status'] && amx_stored()['key'] === $KEY );

exit( $GLOBALS['amx_failed'] > 0 ? 1 : 0 );
