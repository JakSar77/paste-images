<?php
/**
 * Fires when the user deletes the plugin from the Plugins screen.
 * Removes the settings and the plugin's own note on each pasted image. The images stay in the Media Library.
 */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

$jaksar_paste_clean_site = static function (): void {
	delete_option( 'jaksar_paste_settings' );
	delete_post_meta_by_key( '_jaksar_paste_saved' );
};

if ( is_multisite() ) {
	foreach ( get_sites( [ 'fields' => 'ids', 'number' => 0 ] ) as $jaksar_paste_site_id ) {
		switch_to_blog( $jaksar_paste_site_id );
		$jaksar_paste_clean_site();
		restore_current_blog();
	}
} else {
	$jaksar_paste_clean_site();
}
