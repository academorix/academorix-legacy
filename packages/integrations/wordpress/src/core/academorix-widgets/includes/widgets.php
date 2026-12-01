<?php
/**
 * The widgets: the list, the options, the page's language, the loader and the one render function
 * the blocks and the shortcode share. Nothing here makes a remote call.
 *
 * @package Academorix_Widgets
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/** The loader's handle: one script per page. */
const ACADEMORIX_WIDGETS_LOADER = 'academorix-widgets-loader';

/**
 * The pinned loader (never changes). Version and hash are those of apps/sites/sites public/embed/versions.json,
 * checked by packages/integrations/wordpress/__tests__.
 *
 * @return array{version:string,integrity:string}
 */
function academorix_widgets_pinned_loader() {
	return array(
		'version'   => '1.2.0',
		'integrity' => 'sha384-p2Qzs4CAbViwnBtUj1v/9vXxFsIc9QfC7O1RrtRrIqjLTLbNEg0Kh8CU3Vk5uLGJ',
	);
}

/**
 * The widgets of version 1, as the loader names them (the element is academorix-<slug>), with their
 * words in the page's language. The order is the Academorix set-up screen's.
 *
 * @return array<string,string> slug => label
 */
function academorix_widgets_kinds() {
	return array(
		'trial'      => __( 'Trial booking', 'academorix-widgets' ),
		'timetable'  => __( 'Timetable', 'academorix-widgets' ),
		'open-day'   => __( 'Next open day', 'academorix-widgets' ),
		'branches'   => __( 'Branches map', 'academorix-widgets' ),
		'programmes' => __( 'Programmes', 'academorix-widgets' ),
		'register'   => __( 'Registration start', 'academorix-widgets' ),
		'enquiry'    => __( 'Enquiry form', 'academorix-widgets' ),
		'results'    => __( 'Fixtures and results', 'academorix-widgets' ),
	);
}

/**
 * The fifteen languages of an Academorix site, each in its own script (names, not translated), as the
 * loader spells them (apps/sites/sites embed/loader.src.js, LANGS).
 *
 * @return array<string,string> code => name
 */
function academorix_widgets_languages() {
	return array(
		'en'      => 'English',
		'ar'      => 'العربية',
		'hi'      => 'हिन्दी',
		'ur'      => 'اردو',
		'bn'      => 'বাংলা',
		'ml'      => 'മലയാളം',
		'fil'     => 'Filipino',
		'fa'      => 'فارسی',
		'ru'      => 'Русский',
		'zh-Hans' => '简体中文',
		'fr'      => 'Français',
		'es'      => 'Español',
		'pt-BR'   => 'Português (Brasil)',
		'de'      => 'Deutsch',
		'tr'      => 'Türkçe',
	);
}

/**
 * The file name suffix of the bundled translation for one of the fifteen codes (the WordPress locale the
 * translation was written for), or '' for a code without one.
 *
 * @param string $code One of the keys of academorix_widgets_languages().
 * @return string
 */
function academorix_widgets_bundled_locale( $code ) {
	$files = array(
		'en'      => 'en_US',
		'ar'      => 'ar',
		'hi'      => 'hi_IN',
		'ur'      => 'ur',
		'bn'      => 'bn_BD',
		'ml'      => 'ml_IN',
		'fil'     => 'fil',
		'fa'      => 'fa_IR',
		'ru'      => 'ru_RU',
		'zh-Hans' => 'zh_CN',
		'fr'      => 'fr_FR',
		'es'      => 'es_ES',
		'pt-BR'   => 'pt_BR',
		'de'      => 'de_DE',
		'tr'      => 'tr_TR',
	);
	return isset( $files[ $code ] ) ? $files[ $code ] : '';
}

/**
 * A WordPress locale (hi_IN, zh_CN, pt_PT_ao90) as one of the fifteen codes, or '' when it is none of
 * them (zh_TW and zh_HK are Traditional Chinese, which a site does not offer). An empty answer lets the
 * loader fall back to the academy's default language.
 *
 * @param string $locale A WordPress locale such as "pt_BR".
 * @return string One of the keys of academorix_widgets_languages(), or ''.
 */
function academorix_widgets_locale_to_code( $locale ) {
	$locale = strtolower( str_replace( '-', '_', trim( (string) $locale ) ) );
	if ( '' === $locale ) {
		return '';
	}
	$parts = explode( '_', $locale );
	$base  = $parts[0];
	if ( 'zh' === $base ) {
		$rest = implode( '_', array_slice( $parts, 1 ) );
		return preg_match( '/^(hant|tw|hk|mo)/', $rest ) ? '' : 'zh-Hans';
	}
	if ( 'pt' === $base ) {
		return 'pt-BR';
	}
	if ( 'tl' === $base ) {
		return 'fil';
	}
	foreach ( array_keys( academorix_widgets_languages() ) as $code ) {
		if ( strtolower( $code ) === $base ) {
			return $code;
		}
	}
	return '';
}

/**
 * The plugin's one option: the academy's site address, its publishable key, what the connection
 * recorded and the connection's left proof (`left_proof`, CONNECT-CONTRACT.md address 4: it only lets
 * this site tell Academorix that it left, and opens or reads nothing). Never a secret key, a session or
 * a token.
 *
 * @return array<string,mixed>
 */
function academorix_widgets_options() {
	$saved = get_option( 'academorix_widgets', array() );
	return array_merge(
		array(
			'site'       => '',
			'key'        => '',
			'version'    => 'latest',
			'shop'       => '',
			'academy'    => '',
			'by'         => '',
			'at'         => 0,
			'status'     => '',
			'revoked_at' => 0,
			'console'    => '',
			'checked_at' => 0,
			'left_proof' => '',
		),
		is_array( $saved ) ? $saved : array()
	);
}

/**
 * Stores the plugin's option for an INTERNAL write: the connection's answer, the browser's check result
 * and the disconnect. The sanitizer registered with the settings form belongs to what a person posts: it
 * keeps the stored connection and takes only the form's fields from the input, so on these writes it would
 * throw the new connection record away and the page would start the connect handshake again, forever.
 * They go around it; the fields they write are checked by their own handlers.
 *
 * @param array<string,mixed> $o The whole option.
 * @return void
 */
function academorix_widgets_store_internal( $o ) {
	$priority = has_filter( 'sanitize_option_academorix_widgets', 'academorix_widgets_sanitize_options' );
	if ( false !== $priority ) {
		remove_filter( 'sanitize_option_academorix_widgets', 'academorix_widgets_sanitize_options', $priority );
	}
	update_option( 'academorix_widgets', $o );
	if ( false !== $priority ) {
		add_filter( 'sanitize_option_academorix_widgets', 'academorix_widgets_sanitize_options', $priority );
	}
}

/**
 * True for a well-formed left proof: 43 base64url characters (the pattern of
 * packages/academorix/domain WIDGET_CONNECT_SECRET_PATTERN).
 *
 * @param mixed $proof A candidate proof.
 * @return bool
 */
function academorix_widgets_is_left_proof( $proof ) {
	return is_string( $proof ) && 1 === preg_match( '/^[A-Za-z0-9_-]{43}$/', $proof );
}

/**
 * True for a well-formed publishable key (the pattern of packages/academorix/domain site-widget-keys.ts).
 *
 * @param mixed $key A candidate key.
 * @return bool
 */
function academorix_widgets_is_key( $key ) {
	return is_string( $key ) && 1 === preg_match( '/^pk_(live|test)_[a-z]{2}\d_[A-Za-z0-9_-]{32}$/', $key );
}

/**
 * The key as shown on screen: its start and its last four characters.
 *
 * @param string $key A publishable key.
 * @return string
 */
function academorix_widgets_mask_key( $key ) {
	if ( ! academorix_widgets_is_key( $key ) ) {
		return '';
	}
	return substr( $key, 0, 16 ) . '…' . substr( $key, -4 );
}

/**
 * A site address as the plugin stores it: scheme and host (and a port), nothing else. https only; http
 * only for localhost and *.localhost (a local test). Returns '' for nothing typed and false for a
 * value that is not an address.
 *
 * @param mixed $raw What the person typed.
 * @return string|false
 */
function academorix_widgets_clean_site( $raw ) {
	$raw = trim( (string) $raw );
	if ( '' === $raw ) {
		return '';
	}
	if ( strlen( $raw ) > 300 ) {
		return false;
	}
	if ( ! preg_match( '#^[a-z][a-z0-9+.-]*://#i', $raw ) ) {
		$raw = 'https://' . $raw;
	}
	$parts = wp_parse_url( $raw );
	if ( ! is_array( $parts ) || empty( $parts['host'] ) || ! empty( $parts['user'] ) || ! empty( $parts['pass'] ) || ! empty( $parts['query'] ) || ! empty( $parts['fragment'] ) ) {
		return false;
	}
	if ( ! empty( $parts['path'] ) && '/' !== $parts['path'] ) {
		return false;
	}
	$scheme = strtolower( (string) $parts['scheme'] );
	$host   = strtolower( (string) $parts['host'] );
	$local  = 'localhost' === $host || ( strlen( $host ) > 10 && '.localhost' === substr( $host, -10 ) );
	if ( 'https' !== $scheme && ! ( 'http' === $scheme && $local ) ) {
		return false;
	}
	if ( ! $local && ! preg_match( '/^(?=.{1,253}$)([a-z0-9-]{1,63}\.)+[a-z][a-z0-9-]{1,62}$/', $host ) ) {
		return false;
	}
	$port = '';
	if ( ! empty( $parts['port'] ) ) {
		$default = 'https' === $scheme ? 443 : 80;
		$port    = (int) $parts['port'] === $default ? '' : ':' . (int) $parts['port'];
	}
	return $scheme . '://' . $host . $port;
}

/**
 * The origin (scheme, host, port) of a parsed URL, as a browser writes it, or ''.
 *
 * @param array<string,mixed> $parts The result of wp_parse_url().
 * @return string
 */
function academorix_widgets_home_origin_of( $parts ) {
	if ( ! is_array( $parts ) || empty( $parts['host'] ) ) {
		return '';
	}
	$scheme = isset( $parts['scheme'] ) ? strtolower( (string) $parts['scheme'] ) : 'https';
	$port   = '';
	if ( ! empty( $parts['port'] ) ) {
		$default = 'https' === $scheme ? 443 : 80;
		$port    = (int) $parts['port'] === $default ? '' : ':' . (int) $parts['port'];
	}
	return $scheme . '://' . strtolower( (string) $parts['host'] ) . $port;
}

/**
 * This WordPress site's own origin as a browser writes it: the address a visitor's page has. It is the
 * address that must be on the key's allowed sites.
 *
 * @return string
 */
function academorix_widgets_home_origin() {
	return academorix_widgets_home_origin_of( wp_parse_url( home_url() ) );
}

/**
 * What the plugin knows about its connection (the boards' states). It reads only what is stored: the
 * connection check itself is a round trip through the Academorix console in the admin's own browser.
 *
 * unconfigured: no site address or no key. moved: this site's address is no longer the one that was
 * connected, so it is not on the key's allowed sites. revoked and not_listed: what the console said on
 * the last check. connected: the console approved this site. unchecked: a key typed in by hand.
 *
 * @return string One of unconfigured, moved, revoked, not_listed, connected, unchecked.
 */
function academorix_widgets_status() {
	$o = academorix_widgets_options();
	if ( '' === $o['site'] || ! academorix_widgets_is_key( $o['key'] ) ) {
		return 'unconfigured';
	}
	if ( '' !== $o['shop'] && academorix_widgets_home_origin() !== $o['shop'] ) {
		return 'moved';
	}
	if ( in_array( $o['status'], array( 'revoked', 'not_listed', 'connected' ), true ) ) {
		return $o['status'];
	}
	return 'unchecked';
}

/**
 * The day the key was revoked, as the site's own date format writes it, or '' when it was not.
 *
 * @return string
 */
function academorix_widgets_revoked_label() {
	$o = academorix_widgets_options();
	if ( 'revoked' !== $o['status'] || (int) $o['revoked_at'] <= 0 ) {
		return '';
	}
	return wp_date( get_option( 'date_format' ), (int) $o['revoked_at'] );
}

/**
 * The widget options a block or shortcode may carry, each checked against its allowed values; anything
 * else falls back to the default. The language 'auto' follows the page's WordPress locale.
 *
 * @param array<string,mixed> $raw The raw attributes.
 * @return array{look:string,theme:string,lang:string,mode:string,branch:string}
 */
function academorix_widgets_clean_atts( $raw ) {
	$raw   = is_array( $raw ) ? $raw : array();
	$pick  = static function ( $value, $allowed, $default ) {
		$value = strtolower( trim( is_scalar( $value ) ? (string) $value : '' ) );
		return in_array( $value, $allowed, true ) ? $value : $default;
	};
	$lang  = isset( $raw['lang'] ) && is_scalar( $raw['lang'] ) ? trim( (string) $raw['lang'] ) : 'auto';
	$codes = array_keys( academorix_widgets_languages() );
	if ( ! in_array( $lang, $codes, true ) ) {
		/** Filters the page's locale (a multilingual plugin may answer for the page). */
		$locale = apply_filters( 'academorix_widgets_locale', determine_locale() );
		$lang   = academorix_widgets_locale_to_code( $locale );
		$lang   = '' === $lang ? 'auto' : $lang;
	}
	$branch = isset( $raw['branch'] ) && is_scalar( $raw['branch'] ) ? trim( (string) $raw['branch'] ) : '';
	return array(
		'look'   => $pick( isset( $raw['look'] ) ? $raw['look'] : '', array( 'card', 'plain', 'compact' ), 'card' ),
		'theme'  => $pick( isset( $raw['theme'] ) ? $raw['theme'] : '', array( 'auto', 'light', 'dark' ), 'auto' ),
		'lang'   => $lang,
		'mode'   => $pick( isset( $raw['mode'] ) ? $raw['mode'] : '', array( 'inline', 'button' ), 'inline' ),
		'branch' => 1 === preg_match( '/^[A-Za-z0-9_-]{1,40}$/', $branch ) ? $branch : '',
	);
}

/**
 * Asks WordPress to print the academy's loader once, in the footer. Called by the render function, so a
 * page without a widget loads nothing.
 *
 * @return void
 */
function academorix_widgets_enqueue_loader() {
	$o = academorix_widgets_options();
	if ( '' === $o['site'] || wp_script_is( ACADEMORIX_WIDGETS_LOADER, 'enqueued' ) ) {
		return;
	}
	$pinned = academorix_widgets_pinned_loader();
	$path   = 'pinned' === $o['version'] ? '/embed/v' . $pinned['version'] . '/loader.js' : '/embed/v1/loader.js';
	// A null version keeps WordPress from adding ?ver=: a pinned loader's address is exact.
	wp_enqueue_script(
		ACADEMORIX_WIDGETS_LOADER,
		esc_url_raw( $o['site'] . $path ),
		array(),
		null,
		array(
			'in_footer' => true,
			'strategy'  => 'async',
		)
	);
}

add_filter( 'script_loader_tag', 'academorix_widgets_loader_tag', 10, 3 );

/**
 * Gives the loader's tag what the loader reads: async, the publishable key (data-key) and, when the
 * academy pinned a version, its integrity hash.
 *
 * @param string $tag    The script tag.
 * @param string $handle The script's handle.
 * @param string $src    The script's address.
 * @return string
 */
function academorix_widgets_loader_tag( $tag, $handle, $src ) {
	if ( ACADEMORIX_WIDGETS_LOADER !== $handle ) {
		return $tag;
	}
	$o     = academorix_widgets_options();
	$extra = '';
	if ( false === strpos( $tag, ' async' ) ) {
		$extra .= ' async';
	}
	if ( academorix_widgets_is_key( $o['key'] ) ) {
		$extra .= ' data-key="' . esc_attr( $o['key'] ) . '"';
	}
	if ( 'pinned' === $o['version'] ) {
		$pinned = academorix_widgets_pinned_loader();
		$extra .= ' integrity="' . esc_attr( $pinned['integrity'] ) . '" crossorigin="anonymous"';
	}
	$at = strpos( $tag, ' src=' );
	if ( false === $at ) {
		return $tag;
	}
	return substr_replace( $tag, $extra, $at, 0 );
}

/**
 * One widget as the loader expects it: the element with its attributes and the fallback link inside.
 * The loader keeps the link until the frame is ready, and a visitor without scripts keeps it for good.
 *
 * @param string              $kind A key of academorix_widgets_kinds().
 * @param array<string,mixed> $raw  Raw attributes (look, theme, lang, mode, branch).
 * @return string The escaped markup, or '' when there is nothing to show.
 */
function academorix_widgets_render( $kind, $raw = array() ) {
	$kinds = academorix_widgets_kinds();
	if ( ! isset( $kinds[ $kind ] ) ) {
		return '';
	}
	$o = academorix_widgets_options();
	if ( '' === $o['site'] ) {
		if ( ! current_user_can( 'edit_posts' ) ) {
			return '';
		}
		return '<p class="academorix-widgets-notice">' . esc_html__( 'Connect your academy under Settings, Academorix to show this widget.', 'academorix-widgets' ) . '</p>';
	}
	academorix_widgets_enqueue_loader();
	$a     = academorix_widgets_clean_atts( $raw );
	$attrs = '';
	if ( 'card' !== $a['look'] ) {
		$attrs .= ' look="' . esc_attr( $a['look'] ) . '"';
	}
	$attrs .= ' theme="' . esc_attr( $a['theme'] ) . '" lang="' . esc_attr( $a['lang'] ) . '"';
	if ( 'inline' !== $a['mode'] ) {
		$attrs .= ' mode="' . esc_attr( $a['mode'] ) . '"';
	}
	if ( '' !== $a['branch'] ) {
		$attrs .= ' branch="' . esc_attr( $a['branch'] ) . '"';
	}
	/* translators: %s: the name of a widget, for example "Timetable". */
	$text = sprintf( __( 'Open %s on our website', 'academorix-widgets' ), $kinds[ $kind ] );
	return '<academorix-' . esc_attr( $kind ) . $attrs . '><a href="' . esc_url( $o['site'] . '/' ) . '">' . esc_html( $text ) . '</a></academorix-' . esc_attr( $kind ) . '>';
}

add_shortcode( 'academorix', 'academorix_widgets_shortcode' );

/**
 * The shortcode [academorix widget="timetable" theme="auto" lang="auto" branch="downtown"].
 *
 * @param array<string,string>|string $atts Shortcode attributes.
 * @return string
 */
function academorix_widgets_shortcode( $atts ) {
	$atts = shortcode_atts(
		array(
			'widget' => '',
			'look'   => 'card',
			'theme'  => 'auto',
			'lang'   => 'auto',
			'mode'   => 'inline',
			'branch' => '',
		),
		$atts,
		'academorix'
	);
	return academorix_widgets_render( sanitize_key( $atts['widget'] ), $atts );
}
