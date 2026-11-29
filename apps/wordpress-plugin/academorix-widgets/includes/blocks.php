<?php
/**
 * One block per widget (blocks/<slug>/block.json), all rendered on the server by
 * academorix_widgets_render(). The editor shows a quiet placeholder and the block's settings; it
 * never loads a widget, so the page editor makes no request to Academorix.
 *
 * @package Academorix_Widgets
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

add_action( 'init', 'academorix_widgets_register_blocks' );

/**
 * Registers the editor script and the eight blocks.
 *
 * @return void
 */
function academorix_widgets_register_blocks() {
	wp_register_script(
		'academorix-widgets-editor',
		ACADEMORIX_WIDGETS_URL . 'assets/editor.js',
		array( 'wp-blocks', 'wp-element', 'wp-block-editor', 'wp-components' ),
		ACADEMORIX_WIDGETS_VERSION,
		true
	);
	wp_register_style( 'academorix-widgets-editor', ACADEMORIX_WIDGETS_URL . 'assets/editor.css', array(), ACADEMORIX_WIDGETS_VERSION );
	$kinds = academorix_widgets_kinds();
	foreach ( $kinds as $slug => $label ) {
		register_block_type(
			ACADEMORIX_WIDGETS_DIR . 'blocks/' . $slug,
			array(
				'title'           => $label,
				/* translators: %s: the name of a widget, for example "Timetable". */
				'description'     => sprintf( __( 'Shows your academy\'s %s on this page, in its own sealed frame.', 'academorix-widgets' ), $label ),
				'render_callback' => 'academorix_widgets_render_block',
			)
		);
	}
}

/**
 * Renders a block on the server: the widget element inside the block's own wrapper.
 *
 * @param array<string,mixed> $attributes The block's attributes.
 * @param string              $content    Unused: the blocks have no saved markup.
 * @param WP_Block            $block      The block, whose name is academorix/<slug>.
 * @return string
 */
function academorix_widgets_render_block( $attributes, $content, $block ) {
	unset( $content );
	$slug = str_replace( 'academorix/', '', (string) $block->name );
	$html = academorix_widgets_render( $slug, $attributes );
	if ( '' === $html ) {
		return '';
	}
	return '<div ' . get_block_wrapper_attributes() . '>' . $html . '</div>';
}

add_action( 'enqueue_block_editor_assets', 'academorix_widgets_editor_data' );

/**
 * Hands the editor script its words, the widget names, the fifteen languages and the connection's
 * state (so a block can say the key does not fit). Nothing secret: the key itself is not sent.
 *
 * @return void
 */
function academorix_widgets_editor_data() {
	wp_localize_script(
		'academorix-widgets-editor',
		'academorixWidgets',
		array(
			'kinds'       => academorix_widgets_kinds(),
			'languages'   => academorix_widgets_languages(),
			'status'      => academorix_widgets_status(),
			'settingsUrl' => admin_url( 'options-general.php?page=academorix-widgets' ),
			'keysUrl'     => academorix_widgets_keys_url(),
			'revokedAt'   => academorix_widgets_revoked_label(),
			'strings'     => array(
				'brand'          => __( 'Academorix', 'academorix-widgets' ),
				'theme'          => __( 'Theme', 'academorix-widgets' ),
				'visitor'        => __( 'Visitor', 'academorix-widgets' ),
				'light'          => __( 'Light', 'academorix-widgets' ),
				'dark'           => __( 'Dark', 'academorix-widgets' ),
				'language'       => __( 'Language', 'academorix-widgets' ),
				'followPage'     => __( 'Follow the page', 'academorix-widgets' ),
				'branch'         => __( 'Branch key, optional', 'academorix-widgets' ),
				'unconfigured'   => __( 'Connect your academy under Settings, Academorix to show this widget.', 'academorix-widgets' ),
				'notListed'      => __( "This site isn't on the key's allowed sites. Visitors see a link to your website instead.", 'academorix-widgets' ),
				'revoked'        => __( 'The key was revoked on %s. Connect again to show widgets.', 'academorix-widgets' ),
				'fixInAcademorix' => __( 'Fix in Academorix', 'academorix-widgets' ),
				'connect'        => __( 'Connect', 'academorix-widgets' ),
			),
		)
	);
}
