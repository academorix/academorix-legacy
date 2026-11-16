<?php
/**
 * The classic editor: an "Add Academorix widget" button over the post box that inserts the shortcode.
 * The shortcode itself works everywhere, in a Classic block, a text widget or a page builder.
 *
 * @package Academorix_Widgets
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * True on a post screen that uses the classic editor.
 *
 * @return bool
 */
function academorix_widgets_is_classic_screen() {
	if ( ! function_exists( 'get_current_screen' ) ) {
		return false;
	}
	$screen = get_current_screen();
	return $screen && 'post' === $screen->base && ! $screen->is_block_editor();
}

add_action( 'media_buttons', 'academorix_widgets_classic_button' );

/**
 * Prints the widget chooser beside "Add Media".
 *
 * @return void
 */
function academorix_widgets_classic_button() {
	if ( ! academorix_widgets_is_classic_screen() || ! current_user_can( 'edit_posts' ) ) {
		return;
	}
	echo '<span class="academorix-classic">';
	echo '<label for="academorix-classic-kind">' . esc_html__( 'Academorix', 'academorix-widgets' ) . '</label> ';
	echo '<select id="academorix-classic-kind">';
	foreach ( academorix_widgets_kinds() as $slug => $label ) {
		echo '<option value="' . esc_attr( $slug ) . '">' . esc_html( $label ) . '</option>';
	}
	echo '</select> ';
	echo '<button type="button" class="button" id="academorix-classic-add" aria-label="' . esc_attr__( 'Add Academorix widget', 'academorix-widgets' ) . '">' . esc_html__( 'Insert', 'academorix-widgets' ) . '</button>';
	echo '</span>';
}

add_action( 'admin_enqueue_scripts', 'academorix_widgets_classic_assets' );

/**
 * Loads the button's script on classic post screens only.
 *
 * @return void
 */
function academorix_widgets_classic_assets() {
	if ( ! academorix_widgets_is_classic_screen() ) {
		return;
	}
	wp_enqueue_script( 'academorix-widgets-classic', ACADEMORIX_WIDGETS_URL . 'assets/classic.js', array( 'jquery', 'media-editor' ), ACADEMORIX_WIDGETS_VERSION, true );
}
