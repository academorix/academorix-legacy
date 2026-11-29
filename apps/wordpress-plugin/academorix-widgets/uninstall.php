<?php
/**
 * Removes everything the plugin stored: its one option and any connection request still waiting.
 *
 * @package Academorix_Widgets
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

/**
 * Deletes the plugin's data on one site.
 *
 * @return void
 */
function academorix_widgets_uninstall_site() {
	global $wpdb;
	delete_option( 'academorix_widgets' );
	// Connection requests are transients named academorix_widgets_req_<user id>.
	$like_value   = $wpdb->esc_like( '_transient_academorix_widgets_req_' ) . '%';
	$like_timeout = $wpdb->esc_like( '_transient_timeout_academorix_widgets_req_' ) . '%';
	$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s", $like_value, $like_timeout ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
}

if ( is_multisite() ) {
	foreach ( get_sites( array( 'fields' => 'ids' ) ) as $academorix_widgets_blog_id ) {
		switch_to_blog( $academorix_widgets_blog_id );
		academorix_widgets_uninstall_site();
		restore_current_blog();
	}
} else {
	academorix_widgets_uninstall_site();
}
