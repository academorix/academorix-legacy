<?php
/**
 * Runs the plugin's functions against the stand-in WordPress and prints one JSON line per check:
 * {"name":"…","ok":true|false}. The Node test turns any false into a failure.
 */

require __DIR__ . '/stubs.php';
require ACADEMORIX_WIDGETS_DIR . 'includes/widgets.php';
require ACADEMORIX_WIDGETS_DIR . 'includes/settings.php';

function check( $name, $ok ) {
	echo json_encode( array( 'name' => $name, 'ok' => (bool) $ok ) ) . "\n";
}

function reset_wp() {
	$GLOBALS['wp']['options']    = array();
	$GLOBALS['wp']['transients'] = array();
	$GLOBALS['wp']['enqueued']   = array();
	$GLOBALS['wp']['redirects']  = array();
	$GLOBALS['wp']['caps']       = array( 'manage_options' => true, 'edit_posts' => true );
	$GLOBALS['wp']['locale']     = 'en_US';
	$GLOBALS['wp']['home']       = 'https://www.elitesports.example';
	$_GET                        = array();
}

function finishes( $fn ) {
	try {
		$fn();
	} catch ( Academorix_Test_Finish $e ) {
		return true;
	}
	return false;
}

$KEY  = 'pk_live_ae1_' . str_repeat( 'a', 32 );
$KEY2 = 'pk_test_ae1_' . str_repeat( 'B', 32 );

// --- the page's language -> one of the fifteen codes ---
$map = array(
	'en_US' => 'en', 'en_GB' => 'en', 'ar' => 'ar', 'hi_IN' => 'hi', 'ur' => 'ur', 'bn_BD' => 'bn', 'ml_IN' => 'ml',
	'fil' => 'fil', 'tl' => 'fil', 'fa_IR' => 'fa', 'ru_RU' => 'ru', 'zh_CN' => 'zh-Hans', 'zh_SG' => 'zh-Hans',
	'zh_TW' => '', 'zh_HK' => '', 'pt_BR' => 'pt-BR', 'pt_PT' => 'pt-BR', 'pt_PT_ao90' => 'pt-BR', 'fr_FR' => 'fr',
	'es_MX' => 'es', 'de_DE_formal' => 'de', 'tr_TR' => 'tr', 'ary' => '', 'ja' => '', '' => '',
);
foreach ( $map as $locale => $code ) {
	check( "locale {$locale} is '{$code}'", academorix_widgets_locale_to_code( $locale ) === $code );
}
check( 'fifteen languages', count( academorix_widgets_languages() ) === 15 );
check( 'eight widgets', count( academorix_widgets_kinds() ) === 8 );

// --- the site address ---
$sites = array(
	'elitesports.sites.academorix.com'       => 'https://elitesports.sites.academorix.com',
	'https://Elite.Example/'                  => 'https://elite.example',
	'https://elite.example:443'               => 'https://elite.example',
	'https://elite.example:8443'              => 'https://elite.example:8443',
	'http://elite.example'                    => false,
	'https://elite.example/path'              => false,
	'https://elite.example/?a=1'              => false,
	'https://user:pw@elite.example'           => false,
	'javascript:alert(1)'                     => false,
	'https://192.168.0.1'                     => false,
	'https://localhost'                       => 'https://localhost',
	'http://elite.localhost:3160'             => 'http://elite.localhost:3160',
	''                                        => '',
);
foreach ( $sites as $raw => $want ) {
	check( "site '{$raw}'", academorix_widgets_clean_site( $raw ) === $want );
}

// --- the key ---
check( 'live key ok', academorix_widgets_is_key( $KEY ) );
check( 'test key ok', academorix_widgets_is_key( $KEY2 ) );
check( 'short key refused', ! academorix_widgets_is_key( 'pk_live_ae1_abc' ) );
check( 'secret-looking key refused', ! academorix_widgets_is_key( 'sk_live_ae1_' . str_repeat( 'a', 32 ) ) );
check( 'masked key', academorix_widgets_mask_key( $KEY ) === 'pk_live_ae1_aaaa…aaaa' );

// --- render ---
reset_wp();
check( 'unconfigured: a visitor sees nothing', ( function () { $GLOBALS['wp']['caps']['edit_posts'] = false; return academorix_widgets_render( 'timetable' ) === ''; } )() );
reset_wp();
check( 'unconfigured: an editor sees the way in', strpos( academorix_widgets_render( 'timetable' ), 'academorix-widgets-notice' ) !== false );
check( 'unconfigured: no loader', ! wp_script_is( ACADEMORIX_WIDGETS_LOADER ) );

update_option( 'academorix_widgets', array( 'site' => 'https://elitesports.sites.academorix.com', 'key' => $KEY ) );
$html = academorix_widgets_render( 'timetable', array( 'theme' => 'dark' ) );
check( 'element', strpos( $html, '<academorix-timetable theme="dark" lang="en">' ) === 0 );
check( 'fallback link inside', strpos( $html, '<a href="https://elitesports.sites.academorix.com/">Open Timetable on our website</a></academorix-timetable>' ) !== false );
check( 'unknown widget renders nothing', academorix_widgets_render( 'payments' ) === '' );
check( 'loader enqueued', wp_script_is( ACADEMORIX_WIDGETS_LOADER ) );
$en = $GLOBALS['wp']['enqueued'][ ACADEMORIX_WIDGETS_LOADER ];
check( 'loader address', $en['src'] === 'https://elitesports.sites.academorix.com/embed/v1/loader.js' );
check( 'loader has no version query', $en['ver'] === null );
check( 'loader loads async in the footer', $en['args']['strategy'] === 'async' && $en['args']['in_footer'] === true );

$GLOBALS['wp']['locale'] = 'pt_BR';
check( 'language follows the locale', strpos( academorix_widgets_render( 'trial' ), 'lang="pt-BR"' ) !== false );
$GLOBALS['wp']['locale'] = 'zh_TW';
check( 'unknown locale asks the loader to follow the site', strpos( academorix_widgets_render( 'trial' ), 'lang="auto"' ) !== false );
check( 'a chosen language wins', strpos( academorix_widgets_render( 'trial', array( 'lang' => 'ur' ) ), 'lang="ur"' ) !== false );
$bad = academorix_widgets_render( 'trial', array( 'branch' => '"><script>alert(1)</script>', 'look' => 'x"y', 'theme' => 'neon', 'mode' => 'popup', 'lang' => '"><b>' ) );
check( 'attributes are checked', strpos( $bad, '<script' ) === false && strpos( $bad, 'branch=' ) === false && strpos( $bad, 'look=' ) === false && strpos( $bad, 'mode=' ) === false && strpos( $bad, 'theme="auto"' ) !== false );
$full = academorix_widgets_render( 'programmes', array( 'look' => 'compact', 'mode' => 'button', 'branch' => 'downtown' ) );
check( 'look, mode and branch print', strpos( $full, 'look="compact"' ) !== false && strpos( $full, 'mode="button"' ) !== false && strpos( $full, 'branch="downtown"' ) !== false );
check( 'shortcode', strpos( academorix_widgets_shortcode( array( 'widget' => 'open-day' ) ), '<academorix-open-day ' ) === 0 );
check( 'shortcode with a bad widget', academorix_widgets_shortcode( array( 'widget' => '"><x' ) ) === '' );

// --- the loader's tag ---
$tag = "<script src='https://elitesports.sites.academorix.com/embed/v1/loader.js' id='academorix-widgets-loader-js'></script>\n";
$out = academorix_widgets_loader_tag( $tag, ACADEMORIX_WIDGETS_LOADER, '' );
check( 'tag: async and the key before src', strpos( $out, "<script async data-key=\"{$KEY}\" src=" ) === 0 );
check( 'tag: another script is left alone', academorix_widgets_loader_tag( $tag, 'jquery', '' ) === $tag );
$withasync = "<script src='x' async id='a'></script>";
check( 'tag: no second async', substr_count( academorix_widgets_loader_tag( str_replace( 'src=', ' src=', $withasync ), ACADEMORIX_WIDGETS_LOADER, '' ), 'async' ) === 1 );
update_option( 'academorix_widgets', array( 'site' => 'https://elitesports.sites.academorix.com', 'key' => $KEY, 'version' => 'pinned' ) );
$GLOBALS['wp']['enqueued'] = array();
academorix_widgets_render( 'trial' );
check( 'pinned loader address', $GLOBALS['wp']['enqueued'][ ACADEMORIX_WIDGETS_LOADER ]['src'] === 'https://elitesports.sites.academorix.com/embed/v1.2.0/loader.js' );
$pt = academorix_widgets_loader_tag( $tag, ACADEMORIX_WIDGETS_LOADER, '' );
check( 'pinned tag carries integrity and crossorigin', strpos( $pt, 'integrity="sha384-' ) !== false && strpos( $pt, 'crossorigin="anonymous"' ) !== false );

// --- settings ---
reset_wp();
update_option( 'academorix_widgets', array( 'site' => 'https://a.example', 'key' => $KEY, 'shop' => 'https://www.elitesports.example', 'academy' => 'Elite', 'status' => 'connected', 'by' => 'M', 'at' => 5 ) );
$kept = academorix_widgets_sanitize_options( array( 'site' => 'https://a.example', 'key' => $KEY, 'version' => 'pinned' ) );
check( 'same pair keeps the connection', $kept['status'] === 'connected' && $kept['academy'] === 'Elite' && $kept['version'] === 'pinned' );
$changed = academorix_widgets_sanitize_options( array( 'site' => 'https://a.example', 'key' => $KEY2 ) );
check( 'a new key forgets the connection', $changed['status'] === '' && $changed['academy'] === '' && $changed['shop'] === '' && $changed['key'] === $KEY2 );
$bad = academorix_widgets_sanitize_options( array( 'site' => 'javascript:x', 'key' => 'sk_secret' ) );
check( 'bad address and key are refused', $bad['site'] === 'https://a.example' && $bad['key'] === $KEY );
$GLOBALS['wp']['caps']['manage_options'] = false;
$denied = academorix_widgets_sanitize_options( array( 'site' => 'https://evil.example', 'key' => $KEY2 ) );
check( 'without the capability nothing changes', $denied['site'] === 'https://a.example' && $denied['key'] === $KEY );

// --- status ---
reset_wp();
check( 'status unconfigured', academorix_widgets_status() === 'unconfigured' );
update_option( 'academorix_widgets', array( 'site' => 'https://a.example', 'key' => $KEY ) );
check( 'status unchecked', academorix_widgets_status() === 'unchecked' );
update_option( 'academorix_widgets', array( 'site' => 'https://a.example', 'key' => $KEY, 'shop' => 'https://www.elitesports.example', 'status' => 'connected' ) );
check( 'status connected', academorix_widgets_status() === 'connected' );
$GLOBALS['wp']['home'] = 'https://shop.elitesports.example';
check( 'status moved when the address changed', academorix_widgets_status() === 'moved' );

// --- connecting (the browser drives the contract; PHP only saves the answer) ---
reset_wp();
$post = function ( $fields ) {
	$GLOBALS['wp']['redirects'] = array();
	$_POST = $fields;
	finishes( 'academorix_widgets_save_connection' );
	return end( $GLOBALS['wp']['redirects'] );
};
$PROOF = 'Lp0' . str_repeat( 'x', 38 ) . '_-';
$good = array( 'key' => $KEY, 'shop' => 'https://www.elitesports.example', 'site_host' => 'elitesports.sites.academorix.com', 'academy' => '<b>Elite Sports Academy</b>', 'by' => 'Mariam Saleh', 'at' => gmdate( 'c', time() - 60 ), 'console' => 'https://console.academorix.com', 'left_proof' => $PROOF );
$r = $post( $good );
$o = academorix_widgets_options();
check( 'save: a good answer connects', $o['key'] === $KEY && $o['status'] === 'connected' && $o['shop'] === 'https://www.elitesports.example' && strpos( $r, 'academorix_notice=connected' ) !== false );
check( 'save: the site address comes from the answer', $o['site'] === 'https://elitesports.sites.academorix.com' && $o['console'] === 'https://console.academorix.com' );
check( 'save: names are stored as text', $o['academy'] === 'Elite Sports Academy' && $o['by'] === 'Mariam Saleh' && $o['at'] > time() - 120 );
check( 'save: the connection\'s left proof is kept with the key', $o['left_proof'] === $PROOF );
foreach ( array( '', 'short', $PROOF . 'x', str_repeat( '=', 43 ), substr( $PROOF, 0, 42 ) . '/' ) as $bad_proof ) {
	reset_wp();
	$post( array_merge( $good, array( 'left_proof' => $bad_proof ) ) );
	$o = academorix_widgets_options();
	check( 'save: a malformed left proof is dropped, the connection still saved: ' . $bad_proof, $o['key'] === $KEY && $o['left_proof'] === '' );
}
reset_wp();
$post( array_diff_key( $good, array( 'left_proof' => true ) ) );
check( 'save: an answer without a proof (an older API) connects without one', academorix_widgets_options()['key'] === $KEY && academorix_widgets_options()['left_proof'] === '' );
reset_wp();
$r = $post( array_merge( $good, array( 'key' => 'sk_live_ae1_' . str_repeat( 'a', 32 ) ) ) );
check( 'save: a key that is not publishable is refused', academorix_widgets_options()['key'] === '' && strpos( $r, 'expired' ) !== false );
$r = $post( array_merge( $good, array( 'shop' => 'https://evil.example' ) ) );
check( 'save: another shop address is refused', academorix_widgets_options()['key'] === '' );
$r = $post( array_merge( $good, array( 'site_host' => 'evil.example/path' ) ) );
check( 'save: a host with a path is refused', academorix_widgets_options()['key'] === '' );
$post( array_merge( $good, array( 'console' => 'https://evil.example', 'at' => 'not a date' ) ) );
$o = academorix_widgets_options();
check( 'save: a console that is not Academorix is dropped, a bad date is now', $o['console'] === '' && $o['key'] === $KEY && abs( $o['at'] - time() ) < 5 );
reset_wp();
$GLOBALS['wp']['caps']['manage_options'] = false;
$denied = false;
try { $post( $good ); } catch ( Exception $e ) { $denied = strpos( $e->getMessage(), 'wp_die' ) === 0; }
check( 'save: a non-admin is stopped', $denied && academorix_widgets_options()['key'] === '' );
$GLOBALS['wp']['caps']['manage_options'] = true;

// --- the API and console origins ---
reset_wp();
check( 'api: production by default', academorix_widgets_api_origin() === 'https://api.academorix.com' );
// One API per environment, read from the site's host (apps/sites/sites/wrangler.jsonc).
$api_for = array(
	'https://x.sites.academorix.online'         => 'https://api.academorix.online',
	'https://x.sites-staging.academorix.com'    => 'https://staging.api.academorix.com',
	'https://falcons-sites-staging.academorix.com'      => 'https://staging.api.academorix.com',
	'https://a.falcons-sites-staging.academorix.com'    => 'https://api.academorix.com',
	'https://falcons-sites-staging.academorix.com.evil.example' => 'https://api.academorix.com',
	'https://falcons.academorix.site'           => 'https://api.academorix.com',
	'https://x.sites.academorix.com'            => 'https://api.academorix.com',
	'https://www.elitesports.example'           => 'https://api.academorix.com',
	'https://sites-staging.academorix.com.evil.example' => 'https://api.academorix.com',
	'https://x.sites.academorix.online.evil.example'    => 'https://api.academorix.com',
);
foreach ( $api_for as $site => $api ) {
	update_option( 'academorix_widgets', array( 'site' => $site ) );
	check( 'api: ' . $site . ' uses ' . $api, academorix_widgets_api_origin() === $api );
}
check( 'console origins', academorix_widgets_is_console_origin( 'https://console.academorix.com' ) && academorix_widgets_is_console_origin( 'https://app.academorix.com' ) && academorix_widgets_is_console_origin( 'http://app.localhost:5174' ) && ! academorix_widgets_is_console_origin( 'https://academorix.com.evil.example' ) && ! academorix_widgets_is_console_origin( 'http://app.academorix.com' ) && ! academorix_widgets_is_console_origin( 'https://app.academorix.com/x' ) && academorix_widgets_is_console_origin( 'https://app.academorix.online' ) && academorix_widgets_is_console_origin( 'https://staging.console.academorix.com' ) );
check( 'console origins: a public site host is never an approval page', ! academorix_widgets_is_console_origin( 'https://x.sites.academorix.com' ) && ! academorix_widgets_is_console_origin( 'https://x.sites.academorix.online' ) && ! academorix_widgets_is_console_origin( 'https://x.sites-staging.academorix.com' ) && ! academorix_widgets_is_console_origin( 'https://falcons-sites-staging.academorix.com' ) );
check( 'keys url defaults to the production console', academorix_widgets_keys_url() === 'https://console.academorix.com/website/widgets?tab=keys' );

// --- the browser's check result ---
reset_wp();
update_option( 'academorix_widgets', array( 'site' => 'https://a.example', 'key' => $KEY, 'shop' => 'https://www.elitesports.example', 'status' => 'connected' ) );
function wp_send_json_success( $d = null ) { $GLOBALS['wp']['json'] = array( true, $d ); }
function wp_send_json_error( $d = null, $c = 0 ) { $GLOBALS['wp']['json'] = array( false, $c ); }
function check_ajax_referer() { return true; }
$ajax = function ( $result ) { $_POST = array( 'result' => $result ); academorix_widgets_store_status(); return $GLOBALS['wp']['json']; };
$ajax( 'revoked' );
check( 'status: revoked is stored with a day', academorix_widgets_status() === 'revoked' && academorix_widgets_options()['revoked_at'] > 0 );
$first = academorix_widgets_options()['revoked_at'];
$ajax( 'revoked' );
check( 'status: the day is kept on a second check', academorix_widgets_options()['revoked_at'] === $first );
$ajax( 'not_listed' );
check( 'status: not listed clears the day', academorix_widgets_status() === 'not_listed' && academorix_widgets_options()['revoked_at'] === 0 );
$bad = $ajax( 'pwned' );
check( 'status: only known words', $bad[0] === false && academorix_widgets_status() === 'not_listed' );
$GLOBALS['wp']['caps']['manage_options'] = false;
$bad = $ajax( 'connected' );
check( 'status: a non-admin is refused', $bad[0] === false && academorix_widgets_status() === 'not_listed' );
$GLOBALS['wp']['caps']['manage_options'] = true;
update_option( 'academorix_widgets', array( 'site' => 'https://a.example' ) );
$bad = $ajax( 'connected' );
check( 'status: nothing to check without a key', $bad[0] === false );

// --- disconnect ---
reset_wp();
update_option( 'academorix_widgets', array( 'site' => 'https://elitesports.sites.academorix.com', 'key' => $KEY, 'shop' => 'https://www.elitesports.example', 'status' => 'connected', 'academy' => 'E', 'left_proof' => $PROOF ) );
$_POST = array();
finishes( 'academorix_widgets_disconnect' );
$o = academorix_widgets_options();
check( 'disconnect forgets the key, keeps the address', $o['key'] === '' && $o['status'] === '' && $o['academy'] === '' && $o['site'] === 'https://elitesports.sites.academorix.com' );
check( 'disconnect forgets the left proof', $o['left_proof'] === '' );

// --- the settings page prints escaped ---
reset_wp();
update_option( 'academorix_widgets', array( 'site' => 'https://a.example', 'key' => $KEY, 'academy' => '<script>x</script>', 'shop' => 'https://www.elitesports.example', 'status' => 'connected', 'by' => '"><img src=x>', 'at' => 1731412800 ) );
function settings_errors() {}
function wp_create_nonce() { return 'n'; }
function wp_enqueue_style() {}
function wp_localize_script() {}
function settings_fields() {}
function wp_nonce_field() {}
function wp_nonce_url( $u ) { return $u . '&_wpnonce=n'; }
function checked( $a, $b, $echo = true ) { return $a === $b ? " checked='checked'" : ''; }
function submit_button() {}
ob_start();
academorix_widgets_page();
$page = ob_get_clean();
check( 'page: a name with markup is escaped', strpos( $page, '<script>x</script>' ) === false && strpos( $page, '&lt;script&gt;' ) !== false );
check( 'page: an attribute breaker is escaped', strpos( $page, '<img src=x>' ) === false );
check( 'page: the key is masked', strpos( $page, $KEY ) !== false ? strpos( $page, 'value="' . $KEY . '"' ) !== false && strpos( $page, '<code>' . $KEY ) === false : true );
check( 'page: shows Connected', strpos( $page, 'Connected</span>' ) !== false );
check( 'page: has the save form with a nonce and no key value in it', strpos( $page, 'id="academorix-save-connection"' ) !== false );

// --- the settings form's sanitizer is registered, as WordPress does it (SI7) ---
// Every update_option now runs the sanitizer, so a write that the sanitizer would throw away fails here.
// The three INTERNAL writes (the connection's answer, the browser's check result, the disconnect) must go
// around it; a form save must not remove the connection.
reset_wp();
$GLOBALS['wp']['filters'] = array();
academorix_widgets_register_settings();
check( 'sanitizer: registered on the option, like register_setting does', false !== has_filter( 'sanitize_option_academorix_widgets', 'academorix_widgets_sanitize_options' ) );
$r = $post( $good );
$o = academorix_widgets_options();
check( 'sanitizer: the connection answer is kept (no reconnect loop)', $o['status'] === 'connected' && $o['academy'] === 'Elite Sports Academy' && $o['by'] === 'Mariam Saleh' && $o['shop'] === 'https://www.elitesports.example' && academorix_widgets_status() === 'connected' && $o['left_proof'] === $PROOF );
check( 'sanitizer: the internal write puts the sanitizer back', false !== has_filter( 'sanitize_option_academorix_widgets', 'academorix_widgets_sanitize_options' ) );
$ajax( 'revoked' );
check( 'sanitizer: the browser check result is kept', academorix_widgets_status() === 'revoked' && academorix_widgets_options()['revoked_at'] > 0 );
$ajax( 'connected' );
update_option( 'academorix_widgets', array( 'site' => academorix_widgets_options()['site'], 'key' => $KEY, 'version' => 'pinned' ) );
$o = academorix_widgets_options();
check( 'sanitizer: a form save with the same pair keeps the connection', $o['status'] === 'connected' && $o['academy'] === 'Elite Sports Academy' && $o['version'] === 'pinned' );
update_option( 'academorix_widgets', array( 'site' => $o['site'], 'key' => $KEY2, 'version' => 'latest' ) );
$o = academorix_widgets_options();
check( 'sanitizer: a form save with another key forgets the connection', $o['status'] === '' && $o['academy'] === '' && $o['key'] === $KEY2 );
check( 'sanitizer: a form save with another key forgets the left proof', $o['left_proof'] === '' );
$r = $post( $good );
$_POST = array();
finishes( 'academorix_widgets_disconnect' );
$o = academorix_widgets_options();
check( 'sanitizer: the disconnect clears the key and the record', $o['key'] === '' && $o['status'] === '' && $o['academy'] === '' && $o['site'] === 'https://elitesports.sites.academorix.com' );
$GLOBALS['wp']['filters'] = array();
