<?php
declare( strict_types=1 );

defined( 'ABSPATH' ) || exit;

final class Jaksar_Paste_Tab_Settings {

	public function render(): void {
		$s = Jaksar_Paste_Settings::all();
		?>
		<form method="post" action="">
			<?php wp_nonce_field( 'jaksar_paste_settings' ); ?>
			<input type="hidden" name="jaksar_paste_submit" value="1">

			<div class="jsp-grid">
				<div class="jsp-card">
					<h3 class="jsp-card__title"><span class="dashicons dashicons-location" aria-hidden="true"></span><?php esc_html_e( 'Where Ctrl+V works', 'jaksar-paste-images' ); ?></h3>
					<p class="jsp-card__desc"><?php esc_html_e( 'Pasting text is never changed. The plugin acts only when the clipboard holds an image.', 'jaksar-paste-images' ); ?></p>

					<?php
					$this->switch_row( 'block', __( 'Block editor', 'jaksar-paste-images' ), __( 'Pasted images go through your name, size and format settings.', 'jaksar-paste-images' ), $s );
					$this->switch_row( 'classic', __( 'Classic editor', 'jaksar-paste-images' ), __( 'Upload and insert in the visual and text editor.', 'jaksar-paste-images' ), $s );
					$this->switch_row( 'media', __( 'Media Library', 'jaksar-paste-images' ), __( 'Upload in the library, on Add New and in the window where you choose an image.', 'jaksar-paste-images' ), $s );
					$this->switch_row( 'featured', __( 'Featured image', 'jaksar-paste-images' ), __( 'Paste with the pointer over the featured image box, or with the focus in it.', 'jaksar-paste-images' ), $s );
					?>
				</div>

				<div class="jsp-card">
					<h3 class="jsp-card__title"><span class="dashicons dashicons-image-crop" aria-hidden="true"></span><?php esc_html_e( 'Before the upload', 'jaksar-paste-images' ); ?></h3>
					<p class="jsp-card__desc"><?php esc_html_e( 'Everything happens in your browser, so only the finished image reaches the server.', 'jaksar-paste-images' ); ?></p>

					<?php $this->switch_row( 'dialog', __( 'Preview window', 'jaksar-paste-images' ), __( 'Show the image with name, alt text, crop, arrows and blur. Enter inserts it.', 'jaksar-paste-images' ), $s ); ?>

					<div class="jsp-field">
						<div class="jsp-field__label">
							<label for="max_width"><?php esc_html_e( 'Maximum width', 'jaksar-paste-images' ); ?></label>
							<?php Jaksar_Paste_Admin::print_hint( __( 'Wider images are scaled down. 0 keeps the width.', 'jaksar-paste-images' ) ); ?>
						</div>
						<div class="jsp-field__control">
							<input type="number" name="max_width" id="max_width" min="0" max="10000" step="1" value="<?php echo esc_attr( (string) $s['max_width'] ); ?>">
							<span class="jsp-unit">px</span>
						</div>
					</div>

					<div class="jsp-field">
						<div class="jsp-field__label"><label for="format"><?php esc_html_e( 'Format', 'jaksar-paste-images' ); ?></label></div>
						<div class="jsp-field__control">
							<select name="format" id="format">
								<option value="auto" <?php selected( $s['format'], 'auto' ); ?>><?php esc_html_e( 'Automatic', 'jaksar-paste-images' ); ?></option>
								<option value="keep" <?php selected( $s['format'], 'keep' ); ?>><?php esc_html_e( 'Keep the format', 'jaksar-paste-images' ); ?></option>
								<option value="webp" <?php selected( $s['format'], 'webp' ); ?>><?php esc_html_e( 'Always WebP', 'jaksar-paste-images' ); ?></option>
								<option value="jpeg" <?php selected( $s['format'], 'jpeg' ); ?>><?php esc_html_e( 'Always JPEG', 'jaksar-paste-images' ); ?></option>
							</select>
							<p class="jsp-field__help"><?php esc_html_e( 'Automatic turns a PNG screenshot into WebP (or JPEG, where the browser or the server cannot handle WebP) only when that is clearly smaller. Images with transparency are never turned into JPEG.', 'jaksar-paste-images' ); ?></p>
						</div>
					</div>

					<div class="jsp-field">
						<div class="jsp-field__label"><label for="quality"><?php esc_html_e( 'Quality', 'jaksar-paste-images' ); ?></label></div>
						<div class="jsp-field__control">
							<input type="number" name="quality" id="quality" min="40" max="100" step="1" value="<?php echo esc_attr( (string) $s['quality'] ); ?>">
							<span class="jsp-unit">%</span>
						</div>
					</div>
				</div>

				<div class="jsp-card">
					<h3 class="jsp-card__title"><span class="dashicons dashicons-edit" aria-hidden="true"></span><?php esc_html_e( 'Name and alt text', 'jaksar-paste-images' ); ?></h3>
					<p class="jsp-card__desc"><?php esc_html_e( 'A screenshot arrives as “image.png”. Give it a name that says something.', 'jaksar-paste-images' ); ?></p>

					<div class="jsp-field">
						<div class="jsp-field__label"><label for="name_pattern"><?php esc_html_e( 'File name', 'jaksar-paste-images' ); ?></label></div>
						<div class="jsp-field__control">
							<input type="text" name="name_pattern" id="name_pattern" class="regular-text" value="<?php echo esc_attr( (string) $s['name_pattern'] ); ?>">
							<p class="jsp-field__help">
								<?php
								/* translators: %s: the placeholders of the file name pattern */
								printf( esc_html__( 'Placeholders: %s. Accents are removed from the file name.', 'jaksar-paste-images' ), '<code>{title}</code> <code>{date}</code> <code>{time}</code>' );
								?>
							</p>
						</div>
					</div>

					<?php $this->switch_row( 'alt_from_title', __( 'Alt text', 'jaksar-paste-images' ), __( 'Fill it with the title of the post. Describe the image yourself when it matters.', 'jaksar-paste-images' ), $s ); ?>

					<div class="jsp-field">
						<div class="jsp-field__label"><label for="insert_size"><?php esc_html_e( 'Inserted size', 'jaksar-paste-images' ); ?></label></div>
						<div class="jsp-field__control">
							<select name="insert_size" id="insert_size">
								<option value="medium" <?php selected( $s['insert_size'], 'medium' ); ?>><?php esc_html_e( 'Medium', 'jaksar-paste-images' ); ?></option>
								<option value="large" <?php selected( $s['insert_size'], 'large' ); ?>><?php esc_html_e( 'Large', 'jaksar-paste-images' ); ?></option>
								<option value="full" <?php selected( $s['insert_size'], 'full' ); ?>><?php esc_html_e( 'Full size', 'jaksar-paste-images' ); ?></option>
							</select>
						</div>
					</div>
				</div>

				<?php $this->render_family_card(); ?>
			</div>

			<p class="submit">
				<button type="submit" class="button button-primary button-large"><?php esc_html_e( 'Save changes', 'jaksar-paste-images' ); ?></button>
			</p>
		</form>
		<?php
	}

	/**
	 * @param array<string,mixed> $settings
	 */
	private function switch_row( string $key, string $label, string $help, array $settings ): void {
		?>
		<div class="jsp-field">
			<div class="jsp-field__label"><?php echo esc_html( $label ); ?></div>
			<div class="jsp-field__control">
				<label>
					<input type="checkbox" name="<?php echo esc_attr( $key ); ?>" value="1" <?php checked( (int) $settings[ $key ], 1 ); ?>>
					<?php echo esc_html( $help ); ?>
				</label>
				<?php if ( 'dialog' === $key ) : ?>
					<p class="jsp-field__help" data-jsp-dialog-choice hidden>
						<?php esc_html_e( 'In this browser you chose to insert images straight away.', 'jaksar-paste-images' ); ?>
						<button type="button" class="button-link" data-jsp-dialog-reset><?php esc_html_e( 'Show the window again', 'jaksar-paste-images' ); ?></button>
					</p>
				<?php endif; ?>
			</div>
		</div>
		<?php
	}

	/**
	 * The other plugin of the family, on the settings screen of this one only.
	 */
	private function render_family_card(): void {
		?>
		<div class="jsp-card">
			<h3 class="jsp-card__title"><span class="dashicons dashicons-performance" aria-hidden="true"></span><?php esc_html_e( 'Smaller images for visitors', 'jaksar-paste-images' ); ?></h3>
			<?php if ( defined( 'JAKSAR_CONVERTER_VERSION' ) ) : ?>
				<p class="jsp-card__desc"><?php esc_html_e( 'JakSar WebP & AVIF Converter is active. It also converts the JPEG and PNG images you paste.', 'jaksar-paste-images' ); ?></p>
				<ul class="jsp-caps">
					<li class="is-ok"><span class="jsp-dot"></span>JakSar WebP &amp; AVIF Converter</li>
				</ul>
			<?php else : ?>
				<p class="jsp-card__desc"><?php esc_html_e( 'JakSar WebP & AVIF Converter is a separate free plugin that makes WebP and AVIF copies of your whole library. It is not needed for pasting.', 'jaksar-paste-images' ); ?></p>
				<?php if ( current_user_can( 'install_plugins' ) ) : ?>
					<a class="button" href="<?php echo esc_url( network_admin_url( 'plugin-install.php?s=jaksar-webp-avif-converter&tab=search&type=term' ) ); ?>"><?php esc_html_e( 'Look at the plugin', 'jaksar-paste-images' ); ?></a>
				<?php endif; ?>
			<?php endif; ?>
		</div>
		<?php
	}
}
