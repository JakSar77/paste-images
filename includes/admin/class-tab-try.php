<?php
declare( strict_types=1 );

defined( 'ABSPATH' ) || exit;

final class Jaksar_Paste_Tab_Try {

	public function render(): void {
		?>
		<div class="jsp-card">
			<h3 class="jsp-card__title"><span class="dashicons dashicons-clipboard" aria-hidden="true"></span><?php esc_html_e( 'Try it here', 'jaksar-paste-images' ); ?></h3>
			<p class="jsp-card__desc"><?php esc_html_e( 'Copy a screenshot or an image, then press Ctrl+V (⌘V on a Mac). Nothing is uploaded on this screen.', 'jaksar-paste-images' ); ?></p>

			<div class="jsp-zone" tabindex="0" data-jsp-zone>
				<span class="dashicons dashicons-clipboard" aria-hidden="true"></span>
				<strong><?php esc_html_e( 'Press Ctrl+V here', 'jaksar-paste-images' ); ?></strong>
			</div>
			<p class="jsp-field__help" data-jsp-zone-result aria-live="polite"></p>
		</div>

		<div class="jsp-steps">
			<div class="jsp-step">
				<h3><span class="dashicons dashicons-camera" aria-hidden="true"></span><?php esc_html_e( 'Copy an image', 'jaksar-paste-images' ); ?></h3>
				<p>
					<?php
					/* translators: %s: keyboard shortcut of the Windows snipping tool */
					printf( esc_html__( 'Take a screenshot (on Windows %s) or copy an image from a web page or a graphics program.', 'jaksar-paste-images' ), '<kbd>Win</kbd> <kbd>Shift</kbd> <kbd>S</kbd>' );
					?>
				</p>
			</div>
			<div class="jsp-step">
				<h3><span class="dashicons dashicons-edit-page" aria-hidden="true"></span><?php esc_html_e( 'Paste it where you write', 'jaksar-paste-images' ); ?></h3>
				<p>
					<?php
					/* translators: %s: the keys Ctrl and V */
					printf( esc_html__( 'In a post or page press %s. In the Media Library and in the image window it works the same way.', 'jaksar-paste-images' ), '<kbd>Ctrl</kbd> <kbd>V</kbd>' );
					?>
				</p>
			</div>
			<div class="jsp-step">
				<h3><span class="dashicons dashicons-yes-alt" aria-hidden="true"></span><?php esc_html_e( 'Done', 'jaksar-paste-images' ); ?></h3>
				<p><?php esc_html_e( 'The image is in your Media Library with a readable file name, and in your text.', 'jaksar-paste-images' ); ?></p>
			</div>
		</div>
		<?php
	}
}
