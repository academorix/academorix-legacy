<?php
/**
 * Plugin Name:       Academorix widgets
 * Plugin URI:        https://academorix.com/
 * Description:       Put your academy's booking form, timetable and other Academorix widgets on any page as blocks. Each widget runs in its own sealed frame. Beta.
 * Version:           1.1.0
 * Requires at least: 6.3
 * Requires PHP:      7.4
 * Author:            Academorix
 * Author URI:        https://academorix.com/
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       academorix-widgets
 * Domain Path:       /languages
 *
 * @package Academorix_Widgets
 */

/*
 * A thin wrapper round the same script tag the Academorix widget set-up screen hands out.
 * The plugin makes no remote call from PHP. It holds the academy's site address, its
 * publishable key (public by design) and the connection's left proof (which only lets this site
 * tell Academorix it left), never a secret key, session or token. On a page with a widget it adds
 * the academy's own loader script, once, with the key.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'ACADEMORIX_WIDGETS_VERSION', '1.1.0' );
define( 'ACADEMORIX_WIDGETS_FILE', __FILE__ );
define( 'ACADEMORIX_WIDGETS_DIR', plugin_dir_path( __FILE__ ) );
define( 'ACADEMORIX_WIDGETS_URL', plugin_dir_url( __FILE__ ) );

require_once ACADEMORIX_WIDGETS_DIR . 'includes/widgets.php';
require_once ACADEMORIX_WIDGETS_DIR . 'includes/blocks.php';
require_once ACADEMORIX_WIDGETS_DIR . 'includes/classic.php';

if ( is_admin() ) {
	require_once ACADEMORIX_WIDGETS_DIR . 'includes/settings.php';
}

add_action( 'init', 'academorix_widgets_load_textdomain', 1 );

/**
 * Loads the plugin's own words: a WordPress.org translation or the exact locale's file in /languages
 * first, then the bundled file of the same language for a regional locale (es_MX reads es_ES, pt_PT reads
 * pt_BR). A locale that is none of the fifteen stays in English.
 *
 * @return void
 */
function academorix_widgets_load_textdomain() {
	if ( load_plugin_textdomain( 'academorix-widgets', false, dirname( plugin_basename( ACADEMORIX_WIDGETS_FILE ) ) . '/languages' ) ) {
		return;
	}
	$code = academorix_widgets_locale_to_code( determine_locale() );
	$file = academorix_widgets_bundled_locale( $code );
	if ( '' !== $file ) {
		load_textdomain( 'academorix-widgets', ACADEMORIX_WIDGETS_DIR . 'languages/academorix-widgets-' . $file . '.mo' );
	}
}
