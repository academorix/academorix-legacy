<?php
/**
 * Just enough of WordPress to run the plugin's own functions under `php` with no WordPress installed.
 * Nothing here makes a request. Used by smoke.php only.
 */

define( 'ABSPATH', __DIR__ . '/' );
define( 'DAY_IN_SECONDS', 86400 );
define( 'ACADEMORIX_WIDGETS_VERSION', 'test' );
define( 'ACADEMORIX_WIDGETS_FILE', __DIR__ . '/../../academorix-widgets/academorix-widgets.php' );
define( 'ACADEMORIX_WIDGETS_DIR', __DIR__ . '/../../academorix-widgets/' );
define( 'ACADEMORIX_WIDGETS_URL', 'https://wp.example/wp-content/plugins/academorix-widgets/' );

$GLOBALS['wp'] = array(
	'options'    => array(),
	'transients' => array(),
	'enqueued'   => array(),
	'redirects'  => array(),
	'filters'    => array(),
	'caps'       => array( 'manage_options' => true, 'edit_posts' => true ),
	'locale'     => 'en_US',
	'home'       => 'https://www.elitesports.example',
	'user'       => 7,
);

class Academorix_Test_Finish extends Exception {}

function academorix_widgets_finish() {
	throw new Academorix_Test_Finish( 'finish' );
}

function __( $text ) { return $text; }
function esc_html__( $text ) { return esc_html( $text ); }
function esc_attr__( $text ) { return esc_attr( $text ); }
function esc_html( $text ) { return htmlspecialchars( (string) $text, ENT_QUOTES, 'UTF-8' ); }
function esc_attr( $text ) { return htmlspecialchars( (string) $text, ENT_QUOTES, 'UTF-8' ); }
function esc_url( $url ) { return preg_match( '#^https?://#', (string) $url ) ? htmlspecialchars( (string) $url, ENT_QUOTES, 'UTF-8' ) : ''; }
function esc_url_raw( $url ) { return preg_match( '#^https?://#', (string) $url ) ? (string) $url : ''; }
function wp_parse_url( $url, $component = -1 ) { return parse_url( $url, $component ); }
function home_url() { return $GLOBALS['wp']['home'] . '/'; }
function get_option( $name, $default = false ) { return array_key_exists( $name, $GLOBALS['wp']['options'] ) ? $GLOBALS['wp']['options'][ $name ] : $default; }
// Like WordPress: a value saved through update_option goes through the filters registered for the option
// (register_setting adds the sanitize_callback as `sanitize_option_<name>`), so a sanitizer that throws
// away an internal write shows up in the tests instead of staying invisible.
function update_option( $name, $value ) { $GLOBALS['wp']['options'][ $name ] = apply_filters( "sanitize_option_{$name}", $value, $name ); return true; }
function register_setting( $group, $name, $args = array() ) { if ( ! empty( $args['sanitize_callback'] ) ) { add_filter( "sanitize_option_{$name}", $args['sanitize_callback'] ); } }
function determine_locale() { return $GLOBALS['wp']['locale']; }
function add_filter( $tag, $callback, $priority = 10 ) { $GLOBALS['wp']['filters'][ $tag ][ $priority ][] = $callback; return true; }
function has_filter( $tag, $callback = false ) {
	foreach ( isset( $GLOBALS['wp']['filters'][ $tag ] ) ? $GLOBALS['wp']['filters'][ $tag ] : array() as $priority => $callbacks ) {
		if ( in_array( $callback, $callbacks, true ) ) { return $priority; }
	}
	return false;
}
function remove_filter( $tag, $callback, $priority = 10 ) {
	if ( empty( $GLOBALS['wp']['filters'][ $tag ][ $priority ] ) ) { return false; }
	$GLOBALS['wp']['filters'][ $tag ][ $priority ] = array_values( array_diff( $GLOBALS['wp']['filters'][ $tag ][ $priority ], array( $callback ) ) );
	return true;
}
function apply_filters( $tag, $value ) {
	$by_priority = isset( $GLOBALS['wp']['filters'][ $tag ] ) ? $GLOBALS['wp']['filters'][ $tag ] : array();
	ksort( $by_priority );
	foreach ( $by_priority as $callbacks ) {
		foreach ( $callbacks as $callback ) { $value = call_user_func( $callback, $value ); }
	}
	return $value;
}
function current_user_can( $cap ) { return ! empty( $GLOBALS['wp']['caps'][ $cap ] ); }
function get_current_user_id() { return $GLOBALS['wp']['user']; }
function add_shortcode() {}
function add_action() {}
function shortcode_atts( $pairs, $atts ) { return array_merge( $pairs, array_intersect_key( (array) $atts, $pairs ) ); }
function sanitize_key( $key ) { return preg_replace( '/[^a-z0-9_\-]/', '', strtolower( (string) $key ) ); }
function sanitize_text_field( $text ) { return trim( preg_replace( '/[\r\n\t ]+/', ' ', strip_tags( (string) $text ) ) ); }
function wp_unslash( $v ) { return is_string( $v ) ? stripslashes( $v ) : $v; }
function absint( $n ) { return abs( (int) $n ); }
function wp_generate_password() { return bin2hex( random_bytes( 16 ) ); }
function set_transient( $name, $value ) { $GLOBALS['wp']['transients'][ $name ] = $value; return true; }
function get_transient( $name ) { return isset( $GLOBALS['wp']['transients'][ $name ] ) ? $GLOBALS['wp']['transients'][ $name ] : false; }
function delete_transient( $name ) { unset( $GLOBALS['wp']['transients'][ $name ] ); return true; }
function wp_safe_redirect( $url ) { $GLOBALS['wp']['redirects'][] = $url; return true; }
function wp_redirect( $url ) { $GLOBALS['wp']['redirects'][] = $url; return true; }
function admin_url( $path = '' ) { return $GLOBALS['wp']['home'] . '/wp-admin/' . $path; }
function add_query_arg( $k, $v, $url ) { return $url . ( false === strpos( $url, '?' ) ? '?' : '&' ) . rawurlencode( $k ) . '=' . rawurlencode( $v ); }
function wp_die( $message ) { throw new Exception( 'wp_die: ' . $message ); }
function check_admin_referer() { return true; }
function wp_date( $format, $ts ) { return gmdate( 'j M Y', $ts ); }
function wp_script_is( $handle ) { return isset( $GLOBALS['wp']['enqueued'][ $handle ] ); }
function wp_enqueue_script( $handle, $src, $deps, $ver, $args ) {
	$GLOBALS['wp']['enqueued'][ $handle ] = array( 'src' => $src, 'ver' => $ver, 'args' => $args );
}
function plugin_basename( $f ) { return basename( dirname( $f ) ) . '/' . basename( $f ); }

function add_settings_error( $setting, $code, $message ) { $GLOBALS['wp']['errors'][] = $message; }
