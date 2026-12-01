<?php
/**
 * Settings, Academorix: the academy's site address and publishable key (nothing secret), the
 * connection, and the loader version.
 *
 * Connecting follows apps/academorix/docs/src/internal/integrations/connect-contract.md. The calls to Academorix's public connect
 * endpoints are made by assets/admin.js in the admin's own browser, never from PHP: Connect asks for a
 * request, opens the console's approval page (where an admin signs in and says yes), waits, and hands
 * the answer (the publishable key, what the connection recorded and the connection's left proof) to this
 * file's save handler. The plugin holds the publishable key and the left proof, which only lets this site
 * tell Academorix it left (Disconnect sends it, so the academy's console can believe it); it is handed to
 * the settings script on this screen only, for an admin. The two one-time values of an attempt (code,
 * poll) live in the browser tab for up to ten minutes and are never sent to WordPress.
 *
 * @package Academorix_Widgets
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

add_action( 'admin_menu', 'academorix_widgets_menu' );
add_action( 'admin_init', 'academorix_widgets_register_settings' );
add_action( 'admin_post_academorix_widgets_save_connection', 'academorix_widgets_save_connection' );
add_action( 'wp_ajax_academorix_widgets_status', 'academorix_widgets_store_status' );
add_action( 'admin_post_academorix_widgets_disconnect', 'academorix_widgets_disconnect' );
add_action( 'admin_enqueue_scripts', 'academorix_widgets_admin_assets' );
add_filter( 'plugin_action_links_' . plugin_basename( ACADEMORIX_WIDGETS_FILE ), 'academorix_widgets_action_links' );

if ( ! function_exists( 'academorix_widgets_finish' ) ) {
	/**
	 * Ends the request after a redirect. A function of its own so the tests can stand in for it.
	 *
	 * @return void
	 */
	function academorix_widgets_finish() {
		exit;
	}
}

/**
 * Adds Settings, Academorix.
 *
 * @return void
 */
function academorix_widgets_menu() {
	add_options_page(
		__( 'Academorix widgets', 'academorix-widgets' ),
		__( 'Academorix', 'academorix-widgets' ),
		'manage_options',
		'academorix-widgets',
		'academorix_widgets_page'
	);
}

/**
 * A Settings link on the Plugins screen.
 *
 * @param string[] $links The plugin's action links.
 * @return string[]
 */
function academorix_widgets_action_links( $links ) {
	// WordPress's own word, translated by WordPress.
	$label = __( 'Settings' ); // phpcs:ignore WordPress.WP.I18n.MissingArgDomain
	array_unshift( $links, '<a href="' . esc_url( admin_url( 'options-general.php?page=academorix-widgets' ) ) . '">' . esc_html( $label ) . '</a>' );
	return $links;
}

/**
 * Loads the page's stylesheet and script on this screen only, and hands the script what it needs: the
 * API origin, this site's address, (for a check) the saved key and site host, and (for Disconnect) the
 * connection's left proof. The screen needs manage_options.
 *
 * @param string $hook The admin screen's hook suffix.
 * @return void
 */
function academorix_widgets_admin_assets( $hook ) {
	if ( 'settings_page_academorix-widgets' !== $hook ) {
		return;
	}
	wp_enqueue_style( 'academorix-widgets-admin', ACADEMORIX_WIDGETS_URL . 'assets/admin.css', array(), ACADEMORIX_WIDGETS_VERSION );
	wp_enqueue_script( 'academorix-widgets-admin', ACADEMORIX_WIDGETS_URL . 'assets/admin.js', array(), ACADEMORIX_WIDGETS_VERSION, true );
	$o         = academorix_widgets_options();
	$home      = academorix_widgets_home_origin();
	$admin     = wp_parse_url( admin_url( 'options-general.php?page=academorix-widgets' ) );
	$same      = is_array( $admin ) && isset( $admin['host'] ) && academorix_widgets_home_origin_of( $admin ) === $home;
	$site_host = (string) wp_parse_url( $o['site'], PHP_URL_HOST );
	wp_localize_script(
		'academorix-widgets-admin',
		'academorixAdmin',
		array(
			'api'         => academorix_widgets_api_origin(),
			'shop'        => $home,
			'returnPath'  => $same ? $admin['path'] . '?' . $admin['query'] : '',
			'siteHost'    => $site_host,
			'key'         => academorix_widgets_is_key( $o['key'] ) ? $o['key'] : '',
			'leftProof'   => academorix_widgets_is_left_proof( $o['left_proof'] ) ? $o['left_proof'] : '',
			'status'      => $o['status'],
			'checkedAt'   => (int) $o['checked_at'],
			'ajaxUrl'     => admin_url( 'admin-ajax.php' ),
			'statusNonce' => wp_create_nonce( 'academorix_widgets_status' ),
			'strings'     => array(
				'waiting'     => __( 'Waiting for an admin in Academorix', 'academorix-widgets' ),
				'cancel'      => __( 'Cancel', 'academorix-widgets' ),
				'tooLong'     => __( 'That took too long. Connect again.', 'academorix-widgets' ),
				'unreachable' => __( 'Academorix could not be reached. Try again.', 'academorix-widgets' ),
			),
		)
	);
}

/**
 * Registers the one option with its checks. The settings form posts through options.php, which checks
 * the nonce and the manage_options capability before this runs.
 *
 * @return void
 */
function academorix_widgets_register_settings() {
	register_setting(
		'academorix_widgets',
		'academorix_widgets',
		array(
			'type'              => 'array',
			'sanitize_callback' => 'academorix_widgets_sanitize_options',
			'default'           => array(),
			'show_in_rest'      => false,
		)
	);
}

/**
 * Checks what the settings form sent. A change of address or key forgets what the last connection
 * recorded, because that was about the old pair.
 *
 * @param mixed $input The posted values.
 * @return array<string,mixed>
 */
function academorix_widgets_sanitize_options( $input ) {
	$old = academorix_widgets_options();
	if ( ! current_user_can( 'manage_options' ) ) {
		return $old;
	}
	$input = is_array( $input ) ? $input : array();
	$new   = $old;

	$site = academorix_widgets_clean_site( isset( $input['site'] ) ? $input['site'] : '' );
	if ( false === $site ) {
		add_settings_error( 'academorix_widgets', 'academorix_site', __( 'Enter your Academorix site address, starting with https://.', 'academorix-widgets' ) );
		$site = $old['site'];
	}
	$key = isset( $input['key'] ) && is_scalar( $input['key'] ) ? trim( sanitize_text_field( (string) $input['key'] ) ) : '';
	if ( '' !== $key && ! academorix_widgets_is_key( $key ) ) {
		add_settings_error( 'academorix_widgets', 'academorix_key', __( 'That is not a publishable key. It starts with pk_live_ or pk_test_.', 'academorix-widgets' ) );
		$key = $old['key'];
	}
	if ( $site !== $old['site'] || $key !== $old['key'] ) {
		$new['shop']       = '';
		$new['academy']    = '';
		$new['by']         = '';
		$new['at']         = 0;
		$new['status']     = '';
		$new['revoked_at'] = 0;
		$new['checked_at'] = 0;
		$new['console']    = '';
		$new['left_proof'] = '';
	}
	$new['site']    = $site;
	$new['key']     = $key;
	$new['version'] = isset( $input['version'] ) && 'pinned' === $input['version'] ? 'pinned' : 'latest';
	return $new;
}

/**
 * The API origin of the environment an academy site lives in, read from the site's own address
 * (apps/sites/sites/wrangler.jsonc has one API per environment): `<slug>-sites-staging.academorix.com`
 * (staging's primary site host, ACA-2171: one label, so never `a.b-sites-staging…`) and the retired
 * two-level `*.sites-staging.academorix.com` are https://staging.api.academorix.com,
 * `*.academorix.online` (the retiring previews and the UAE staging) is https://api.academorix.online,
 * everything else (`*.academorix.site`, `*.sites.academorix.com` and an academy's own domain) is
 * production. A filter may point it elsewhere for a local test, but only at Academorix's own
 * API hosts or a local address: anything else is ignored.
 *
 * @param string $host A site host, lower case, no port.
 * @return string
 */
function academorix_widgets_api_origin_for_host( $host ) {
	$host = strtolower( (string) $host );
	if ( '.academorix.online' === substr( $host, -18 ) ) {
		return 'https://api.academorix.online';
	}
	if ( 1 === preg_match( '#^[a-z0-9]([a-z0-9-]*[a-z0-9])?-sites-staging\.academorix\.com$#', $host ) ) {
		return 'https://staging.api.academorix.com';
	}
	if ( '.sites-staging.academorix.com' === substr( $host, -29 ) ) {
		return 'https://staging.api.academorix.com';
	}
	return 'https://api.academorix.com';
}

/**
 * The origin of Academorix's public API for this site (see academorix_widgets_api_origin_for_host()).
 *
 * @return string
 */
function academorix_widgets_api_origin() {
	$o      = academorix_widgets_options();
	$host   = (string) wp_parse_url( $o['site'], PHP_URL_HOST );
	$origin = academorix_widgets_api_origin_for_host( $host );
	/** Filters the API origin (Academorix's own API hosts and local addresses are accepted). */
	$custom = apply_filters( 'academorix_widgets_api_origin', $origin );
	if ( is_string( $custom ) && 1 === preg_match( '#^(https://(staging\.)?api\.academorix\.(com|online)|http://(localhost|127\.0\.0\.1|[a-z0-9-]+\.localhost)(:\d{2,5})?)$#', $custom ) ) {
		return $custom;
	}
	return $origin;
}

/**
 * True for the address of an Academorix console (the origin of an approval page), as the plugin accepts
 * it: https on the console hosts only (`<name>.academorix.com` or `.online`, one label, so never a public
 * site host `<slug>.sites.academorix.com`; never a `-staging` label either, so never a staging site
 * `<slug>-sites-staging.academorix.com`, ACA-2171; the staging console), or a local test address.
 *
 * @param mixed $origin A candidate origin.
 * @return bool
 */
function academorix_widgets_is_console_origin( $origin ) {
	return is_string( $origin ) && 1 === preg_match( '#^(https://((?![a-z0-9-]*-staging\.)[a-z0-9-]+\.academorix\.(com|online)|staging\.console\.academorix\.com)|http://(localhost|127\.0\.0\.1|[a-z0-9-]+\.localhost)(:\d{2,5})?)$#', $origin );
}

/**
 * The console's Widgets, Keys screen (where the key's allowed sites are managed).
 *
 * @return string
 */
function academorix_widgets_keys_url() {
	$o       = academorix_widgets_options();
	$console = academorix_widgets_is_console_origin( $o['console'] ) ? $o['console'] : 'https://console.academorix.com';
	return $console . '/website/widgets?tab=keys';
}

/**
 * Saves a connection the admin's browser has seen approved (assets/admin.js posts it here). The values
 * come from Academorix's answer through the admin's browser, so each is checked: the key must be a
 * publishable key, the shop must be this site, the hosts must be hosts, the left proof must have its
 * shape (else none is kept, and Disconnect is then recorded unproven). Anyone able to post here is
 * already an admin who could paste the same key by hand.
 *
 * @return void
 */
function academorix_widgets_save_connection() {
	if ( ! current_user_can( 'manage_options' ) ) {
		wp_die( esc_html__( 'You do not have permission to change these settings.', 'academorix-widgets' ), '', array( 'response' => 403 ) );
	}
	check_admin_referer( 'academorix_widgets_save_connection' );
	$settings = admin_url( 'options-general.php?page=academorix-widgets' );
	$field    = static function ( $name ) {
		return isset( $_POST[ $name ] ) ? sanitize_text_field( wp_unslash( $_POST[ $name ] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Missing -- the nonce is checked above.
	};
	$key      = $field( 'key' );
	$shop     = $field( 'shop' );
	$host     = strtolower( $field( 'site_host' ) );
	$console  = $field( 'console' );
	$proof    = $field( 'left_proof' );
	$site     = academorix_widgets_clean_site( $host );
	if ( ! academorix_widgets_is_key( $key ) || academorix_widgets_home_origin() !== $shop || ! $site || ! preg_match( '/^[a-z0-9.-]{3,253}$/', $host ) ) {
		wp_safe_redirect( add_query_arg( 'academorix_notice', 'expired', $settings ) );
		academorix_widgets_finish();
		return;
	}
	$at                = strtotime( $field( 'at' ) );
	$o                 = academorix_widgets_options();
	$o['site']         = $site;
	$o['key']          = $key;
	$o['shop']         = $shop;
	$o['academy']      = mb_substr( $field( 'academy' ), 0, 80 );
	$o['by']           = mb_substr( $field( 'by' ), 0, 80 );
	$o['at']           = $at && $at <= time() + DAY_IN_SECONDS ? $at : time();
	$o['console']      = academorix_widgets_is_console_origin( $console ) ? $console : '';
	$o['status']       = 'connected';
	$o['checked_at']   = time();
	$o['revoked_at']   = 0;
	$o['left_proof']   = academorix_widgets_is_left_proof( $proof ) ? $proof : '';
	academorix_widgets_store_internal( $o );
	wp_safe_redirect( add_query_arg( 'academorix_notice', 'connected', $settings ) );
	academorix_widgets_finish();
}

/**
 * Stores what the browser found when it asked Academorix whether this site is still on the key (the
 * contract's address 3). The editor shows it. A word from a fixed list, nothing else.
 *
 * @return void
 */
function academorix_widgets_store_status() {
	if ( ! current_user_can( 'manage_options' ) ) {
		wp_send_json_error( null, 403 );
		return;
	}
	check_ajax_referer( 'academorix_widgets_status' );
	$result = isset( $_POST['result'] ) ? sanitize_key( wp_unslash( $_POST['result'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Missing -- checked above.
	if ( ! in_array( $result, array( 'connected', 'not_listed', 'revoked' ), true ) ) {
		wp_send_json_error( null, 400 );
		return;
	}
	$o = academorix_widgets_options();
	if ( '' === $o['key'] ) {
		wp_send_json_error( null, 400 );
		return;
	}
	if ( 'revoked' === $result && 'revoked' !== $o['status'] ) {
		$o['revoked_at'] = time();
	} elseif ( 'revoked' !== $result ) {
		$o['revoked_at'] = 0;
	}
	$o['status']     = $result;
	$o['checked_at'] = time();
	academorix_widgets_store_internal( $o );
	wp_send_json_success( array( 'status' => academorix_widgets_status() ) );
}

/**
 * Forgets the key, what the connection recorded and its left proof, here (the settings script has
 * already sent the proof to Academorix). Removing the site from the key is done in Academorix (Website,
 * Widgets, Keys).
 *
 * @return void
 */
function academorix_widgets_disconnect() {
	if ( ! current_user_can( 'manage_options' ) ) {
		wp_die( esc_html__( 'You do not have permission to change these settings.', 'academorix-widgets' ), '', array( 'response' => 403 ) );
	}
	check_admin_referer( 'academorix_widgets_disconnect' );
	$o                 = academorix_widgets_options();
	$o['key']          = '';
	$o['shop']         = '';
	$o['academy']      = '';
	$o['by']           = '';
	$o['at']           = 0;
	$o['status']       = '';
	$o['revoked_at']   = 0;
	$o['checked_at']   = 0;
	$o['console']      = '';
	$o['left_proof']   = '';
	academorix_widgets_store_internal( $o );
	wp_safe_redirect( add_query_arg( 'academorix_notice', 'disconnected', admin_url( 'options-general.php?page=academorix-widgets' ) ) );
	academorix_widgets_finish();
}

/**
 * Prints one admin notice.
 *
 * @param string $kind  success, warning or error.
 * @param string $text  The words.
 * @param string $href  An address for the link, or ''.
 * @param string $label The link's words.
 * @return void
 */
function academorix_widgets_notice( $kind, $text, $href = '', $label = '' ) {
	echo '<div class="notice notice-' . esc_attr( $kind ) . ' inline"><p>' . esc_html( $text );
	if ( '' !== $href ) {
		echo ' <a href="' . esc_url( $href ) . '" target="_blank" rel="noopener noreferrer">' . esc_html( $label ) . '</a>';
	}
	echo '</p></div>';
}

/**
 * The Connect button. It does nothing without JavaScript (the key can be pasted below instead).
 *
 * @param string $class Extra classes for the button.
 * @param string $label The button's words.
 * @return void
 */
function academorix_widgets_connect_button( $class, $label ) {
	echo '<button type="button" class="academorix-connect ' . esc_attr( $class ) . '">' . esc_html( $label ) . '</button>';
}

/**
 * The page: Settings, Academorix.
 *
 * @return void
 */
function academorix_widgets_page() {
	if ( ! current_user_can( 'manage_options' ) ) {
		wp_die( esc_html__( 'You do not have permission to change these settings.', 'academorix-widgets' ), '', array( 'response' => 403 ) );
	}
	$o      = academorix_widgets_options();
	$status = academorix_widgets_status();
	// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- a word picked from a fixed list, never printed as typed.
	$note  = isset( $_GET['academorix_notice'] ) ? sanitize_key( wp_unslash( $_GET['academorix_notice'] ) ) : '';
	$notes = array(
		'connected'    => array( 'success', __( 'Connected. This site can now show your widgets.', 'academorix-widgets' ) ),
		'disconnected' => array( 'success', __( 'Disconnected here. Remove this site from the key in Academorix to close it completely.', 'academorix-widgets' ) ),
		'expired'      => array( 'error', __( 'This connection request expired or was already used. Start again.', 'academorix-widgets' ) ),
	);
	$keys  = academorix_widgets_keys_url();

	echo '<div class="wrap academorix-widgets">';
	echo '<h1>' . esc_html__( 'Academorix widgets', 'academorix-widgets' ) . '</h1>';
	echo '<p class="description">' . esc_html__( "Put your academy's booking form, timetable and other widgets on any page as blocks. Each widget runs in its own sealed frame.", 'academorix-widgets' ) . '</p>';
	settings_errors( 'academorix_widgets' );
	if ( isset( $notes[ $note ] ) ) {
		academorix_widgets_notice( $notes[ $note ][0], $notes[ $note ][1] );
	}
	if ( 'moved' === $status || 'not_listed' === $status ) {
		academorix_widgets_notice( 'warning', __( "This site isn't on the key's allowed sites. Visitors see a link to your website instead.", 'academorix-widgets' ), $keys, __( 'Fix in Academorix', 'academorix-widgets' ) );
	}
	if ( 'revoked' === $status ) {
		/* translators: %s: a date, for example 12 Nov 2026. */
		$words = sprintf( __( 'The key was revoked on %s. Connect again to show widgets.', 'academorix-widgets' ), academorix_widgets_revoked_label() );
		echo '<div class="notice notice-error inline"><p>' . esc_html( $words ) . ' ';
		academorix_widgets_connect_button( 'button-link', __( 'Connect', 'academorix-widgets' ) );
		echo '</p></div>';
	}
	echo '<p class="academorix-live" id="academorix-live" role="status" aria-live="polite"></p>';

	if ( 'unconfigured' !== $status ) {
		echo '<div class="academorix-card">';
		echo '<p class="academorix-state">';
		if ( 'connected' === $status ) {
			echo '<span class="academorix-chip academorix-chip-ok">' . esc_html__( 'Connected', 'academorix-widgets' ) . '</span>';
		} elseif ( 'unchecked' === $status ) {
			echo '<span class="academorix-chip">' . esc_html__( 'Key saved', 'academorix-widgets' ) . '</span>';
		}
		if ( '' !== $o['academy'] ) {
			echo ' <strong>' . esc_html( $o['academy'] ) . '</strong>';
		}
		echo '</p>';
		echo '<dl class="academorix-kv">';
		echo '<dt>' . esc_html__( 'Key', 'academorix-widgets' ) . '</dt><dd><code>' . esc_html( academorix_widgets_mask_key( $o['key'] ) ) . '</code></dd>';
		echo '<dt>' . esc_html__( 'This site', 'academorix-widgets' ) . '</dt><dd><code>' . esc_html( preg_replace( '#^https?://#', '', academorix_widgets_home_origin() ) ) . '</code>';
		if ( 'connected' === $status ) {
			echo '<br><span class="description">' . esc_html__( "On the key's allowed sites", 'academorix-widgets' ) . '</span>';
		}
		echo '</dd>';
		if ( '' !== $o['by'] && (int) $o['at'] > 0 ) {
			echo '<dt>' . esc_html__( 'Connected by', 'academorix-widgets' ) . '</dt><dd>' . esc_html( $o['by'] . ' · ' . wp_date( get_option( 'date_format' ) . ' ' . get_option( 'time_format' ), (int) $o['at'] ) ) . '</dd>';
		}
		echo '</dl>';
		echo '<p class="academorix-actions">';
		echo '<button type="button" class="button" id="academorix-check">' . esc_html__( 'Check connection', 'academorix-widgets' ) . '</button> ';
		echo '<a href="' . esc_url( $keys ) . '" target="_blank" rel="noopener noreferrer">' . esc_html__( 'Manage widgets in Academorix', 'academorix-widgets' ) . '</a>';
		echo '</p>';
		echo '<form method="post" id="academorix-disconnect" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '">';
		echo '<input type="hidden" name="action" value="academorix_widgets_disconnect">';
		wp_nonce_field( 'academorix_widgets_disconnect' );
		echo '<button type="submit" class="button-link button-link-delete">' . esc_html__( 'Disconnect', 'academorix-widgets' ) . '</button>';
		echo '</form>';
		echo '</div>';
	}
	if ( 'unconfigured' === $status || 'unchecked' === $status ) {
		echo '<div class="academorix-card"><h2>' . esc_html__( 'Connect your academy', 'academorix-widgets' ) . '</h2>';
		echo '<p>';
		academorix_widgets_connect_button( 'button button-primary', __( 'Connect in Academorix', 'academorix-widgets' ) );
		echo ' <button type="button" class="button" id="academorix-cancel" hidden></button></p></div>';
	}

	// The form the script submits when Academorix says yes (a nonce, then the checks in academorix_widgets_save_connection).
	echo '<form method="post" id="academorix-save-connection" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" hidden>';
	echo '<input type="hidden" name="action" value="academorix_widgets_save_connection">';
	wp_nonce_field( 'academorix_widgets_save_connection' );
	foreach ( array( 'key', 'shop', 'site_host', 'academy', 'by', 'at', 'console', 'left_proof' ) as $name ) {
		echo '<input type="hidden" name="' . esc_attr( $name ) . '" value="">';
	}
	echo '</form>';

	echo '<div class="academorix-card"><h2>' . esc_html__( 'Academy site address', 'academorix-widgets' ) . '</h2>';
	echo '<form method="post" action="' . esc_url( admin_url( 'options.php' ) ) . '">';
	settings_fields( 'academorix_widgets' );
	echo '<table class="form-table" role="presentation"><tbody>';
	echo '<tr><th scope="row"><label for="academorix-site">' . esc_html__( 'Academy site address', 'academorix-widgets' ) . '</label></th><td>';
	echo '<input type="url" class="regular-text code" id="academorix-site" name="academorix_widgets[site]" dir="ltr" placeholder="https://" value="' . esc_attr( $o['site'] ) . '" aria-describedby="academorix-site-hint">';
	echo '<p class="description" id="academorix-site-hint">' . esc_html__( 'The address of your Academorix site, starting with https://', 'academorix-widgets' ) . '</p></td></tr>';
	echo '<tr><th scope="row"><label for="academorix-key">' . esc_html__( 'Publishable key', 'academorix-widgets' ) . '</label></th><td>';
	echo '<input type="text" class="regular-text code" id="academorix-key" name="academorix_widgets[key]" dir="ltr" autocomplete="off" spellcheck="false" placeholder="pk_live_" value="' . esc_attr( $o['key'] ) . '" aria-describedby="academorix-key-hint">';
	echo '<p class="description" id="academorix-key-hint">' . esc_html__( 'A publishable key is public by design. It only lets your widgets open on this site. Nothing secret goes here.', 'academorix-widgets' ) . '</p></td></tr>';
	$pinned = academorix_widgets_pinned_loader();
	echo '<tr><th scope="row">' . esc_html__( 'Loader version', 'academorix-widgets' ) . '</th><td><fieldset>';
	echo '<label><input type="radio" name="academorix_widgets[version]" value="latest"' . checked( $o['version'], 'latest', false ) . '> ' . esc_html__( 'Latest, gets fixes', 'academorix-widgets' ) . '</label><br>';
	/* translators: %s: a loader version, for example 1.2.0. */
	$pinned_label = sprintf( __( 'Pinned to %s, never changes', 'academorix-widgets' ), $pinned['version'] );
	echo '<label><input type="radio" name="academorix_widgets[version]" value="pinned"' . checked( $o['version'], 'pinned', false ) . '> ' . esc_html( $pinned_label ) . '</label>';
	echo '</fieldset></td></tr>';
	echo '</tbody></table>';
	submit_button( __( 'Save settings', 'academorix-widgets' ) );
	echo '</form></div>';
	echo '</div>';
}
