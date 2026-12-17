<?php
declare( strict_types=1 );

defined( 'ABSPATH' ) || exit;

/**
 * Loads the translations bundled in languages/. The .pot file there is the template to translate from.
 *
 * A language pack from translate.wordpress.org (wp-content/languages/plugins/) comes first: load_plugin_textdomain()
 * looks there before it looks in the plugin folder. The bundled files matter for a language that has no pack.
 * WordPress 6.8 and later finds the files by itself, through the Domain Path header; older versions need the call below.
 */
final class Jaksar_Paste_I18n {

	public static function register(): void {
		add_action( 'init', [ self::class, 'load' ] );
	}

	public static function load(): void {
		// phpcs:ignore PluginCheck.CodeAnalysis.DiscouragedFunctions.load_plugin_textdomainFound -- WordPress before 6.8 does not load the bundled translations by itself.
		load_plugin_textdomain( 'jaksar-paste-images', false, dirname( JAKSAR_PASTE_BASENAME ) . '/languages' );
	}
}
