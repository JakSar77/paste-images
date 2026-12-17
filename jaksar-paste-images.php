<?php
/*
Plugin Name: JakSar Paste Images
Plugin URI: https://github.com/JakSar77/paste-images
Description: Press Ctrl+V to upload a screenshot or a copied image straight into your post, page or Media Library. Rename, resize, crop and blur it before the upload.
Version: 1.0.0
Author: Jakub Šarm
Author URI: https://jakubsarm.eu/
Text Domain: jaksar-paste-images
Domain Path: /languages
Requires at least: 5.8
Requires PHP: 7.4
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html
*/

defined( 'ABSPATH' ) || exit;

define( 'JAKSAR_PASTE_VERSION', '1.0.0' );
define( 'JAKSAR_PASTE_FILE', __FILE__ );
define( 'JAKSAR_PASTE_DIR', plugin_dir_path( __FILE__ ) );
define( 'JAKSAR_PASTE_URL', plugin_dir_url( __FILE__ ) );
define( 'JAKSAR_PASTE_BASENAME', plugin_basename( __FILE__ ) );

require_once JAKSAR_PASTE_DIR . 'includes/class-i18n.php';
require_once JAKSAR_PASTE_DIR . 'includes/class-settings.php';
require_once JAKSAR_PASTE_DIR . 'includes/class-uploads.php';
require_once JAKSAR_PASTE_DIR . 'includes/class-assets.php';
require_once JAKSAR_PASTE_DIR . 'includes/admin/class-admin.php';

// Translations bundled with the plugin, in languages/.
Jaksar_Paste_I18n::register();

add_action( 'plugins_loaded', static function (): void {
	Jaksar_Paste_Uploads::register();
	Jaksar_Paste_Assets::register();

	if ( is_admin() ) {
		Jaksar_Paste_Admin::register();
	}
} );
