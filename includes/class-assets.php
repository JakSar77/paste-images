<?php
declare( strict_types=1 );

defined( 'ABSPATH' ) || exit;

/**
 * Loads the scripts where an image can be pasted, and hands them the settings and the translated strings.
 *
 * jaksar-paste-core holds the paste listener and everything shared. The adapters (media, classic, block) each know one
 * kind of screen. They load only for a user who may upload files.
 */
final class Jaksar_Paste_Assets {

	public static function register(): void {
		add_action( 'wp_enqueue_media', [ self::class, 'enqueue_media' ] );
		add_action( 'wp_enqueue_editor', [ self::class, 'enqueue_classic' ] );
		add_action( 'enqueue_block_editor_assets', [ self::class, 'enqueue_block' ] );
		add_action( 'admin_enqueue_scripts', [ self::class, 'enqueue_admin_screen' ] );
	}

	public static function enqueue_core(): void {
		if ( ! current_user_can( 'upload_files' ) || wp_script_is( 'jaksar-paste-core', 'enqueued' ) ) {
			return;
		}

		wp_enqueue_style( 'jaksar-paste-ui', JAKSAR_PASTE_URL . 'assets/css/ui.css', [], JAKSAR_PASTE_VERSION );

		wp_enqueue_script( 'jaksar-paste-core', JAKSAR_PASTE_URL . 'assets/js/core.js', [], JAKSAR_PASTE_VERSION, true );
		wp_add_inline_script( 'jaksar-paste-core', 'window.jaksarPasteData = ' . wp_json_encode( self::data() ) . ';', 'before' );

		wp_enqueue_script( 'jaksar-paste-dialog', JAKSAR_PASTE_URL . 'assets/js/dialog.js', [ 'jaksar-paste-core' ], JAKSAR_PASTE_VERSION, true );
	}

	/** The media window, wherever a screen loads it, and the Media Library grid. */
	public static function enqueue_media(): void {
		if ( Jaksar_Paste_Settings::all()['media'] ) {
			self::adapter( 'media', [ 'media-views', 'wp-plupload' ] );
		}
	}

	/** Every wp_editor(): the classic editor, custom fields, product descriptions. */
	public static function enqueue_classic(): void {
		if ( Jaksar_Paste_Settings::all()['classic'] ) {
			self::adapter( 'classic', [ 'jquery' ] );
		}
	}

	public static function enqueue_block(): void {
		$s = Jaksar_Paste_Settings::all();
		if ( $s['block'] || $s['featured'] ) {
			self::adapter( 'block', [ 'wp-data', 'wp-blocks', 'wp-block-editor', 'wp-dom-ready', 'wp-notices', 'wp-rich-text' ] );
		}
	}

	public static function enqueue_admin_screen( string $hook ): void {
		$s = Jaksar_Paste_Settings::all();

		// "Add New Media File" and the list mode of the library load no media window, so nothing above fires there.
		if ( 'media-new.php' === $hook && $s['media'] ) {
			self::adapter( 'media', [ 'plupload-handlers' ] );
		}
		if ( 'upload.php' === $hook && $s['media'] ) {
			self::adapter( 'media', [] );
		}

		// The featured image box of the classic editor, also on post types that have no text editor.
		if ( ( 'post.php' === $hook || 'post-new.php' === $hook ) && $s['featured'] && ! self::is_block_editor() ) {
			self::adapter( 'classic', [ 'jquery' ] );
		}
	}

	private static function is_block_editor(): bool {
		$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;

		return null !== $screen && $screen->is_block_editor();
	}

	/**
	 * @param string[] $dependencies
	 */
	private static function adapter( string $name, array $dependencies ): void {
		if ( ! current_user_can( 'upload_files' ) ) {
			return;
		}
		self::enqueue_core();
		wp_enqueue_script(
			'jaksar-paste-' . $name,
			JAKSAR_PASTE_URL . 'assets/js/' . $name . '.js',
			array_merge( [ 'jaksar-paste-core', 'jaksar-paste-dialog' ], $dependencies ),
			JAKSAR_PASTE_VERSION,
			true
		);
	}

	/**
	 * @return array<string,mixed>
	 */
	private static function data(): array {
		$s = Jaksar_Paste_Settings::all();

		return [
			'asyncUploadUrl' => admin_url( 'async-upload.php' ),
			'ajaxUrl'        => admin_url( 'admin-ajax.php' ),
			// The nonce of the uploader of core, async-upload.php checks it.
			'mediaNonce'     => wp_create_nonce( 'media-form' ),
			'libraryUrl'     => admin_url( 'upload.php' ),
			'maxUpload'      => (int) wp_max_upload_size(),
			'mimes'          => array_values( array_unique( preg_grep( '#^image/#', array_values( get_allowed_mime_types() ) ) ) ),
			'webpOk'         => wp_image_editor_supports( [ 'mime_type' => 'image/webp' ] ),
			'settings'       => [
				'media'        => (bool) $s['media'],
				'classic'      => (bool) $s['classic'],
				'block'        => (bool) $s['block'],
				'featured'     => (bool) $s['featured'],
				'dialog'       => (bool) $s['dialog'],
				'maxWidth'     => (int) $s['max_width'],
				'format'       => (string) $s['format'],
				'quality'      => (int) $s['quality'],
				'namePattern'  => (string) $s['name_pattern'],
				'altFromTitle' => (bool) $s['alt_from_title'],
				'insertSize'   => (string) $s['insert_size'],
			],
			'strings'        => self::strings(),
		];
	}

	/**
	 * @return array<string,string>
	 */
	private static function strings(): array {
		return [
			// The preview window.
			'dialogTitle'   => __( 'Paste image', 'jaksar-paste-images' ),
			/* translators: 1: number of the image shown, 2: number of pasted images */
			'dialogCount'   => __( 'Image %1$s of %2$s', 'jaksar-paste-images' ),
			'name'          => __( 'File name', 'jaksar-paste-images' ),
			'alt'           => __( 'Alt text', 'jaksar-paste-images' ),
			'altHelp'       => __( 'Describe the image for people who cannot see it.', 'jaksar-paste-images' ),
			'insert'        => __( 'Insert', 'jaksar-paste-images' ),
			'upload'        => __( 'Upload', 'jaksar-paste-images' ),
			'cancel'        => __( 'Cancel', 'jaksar-paste-images' ),
			'toolCrop'      => __( 'Crop', 'jaksar-paste-images' ),
			'toolArrow'     => __( 'Arrow', 'jaksar-paste-images' ),
			'toolBox'       => __( 'Box', 'jaksar-paste-images' ),
			'toolBlur'      => __( 'Blur', 'jaksar-paste-images' ),
			'undo'          => __( 'Undo', 'jaksar-paste-images' ),
			'reset'         => __( 'Reset', 'jaksar-paste-images' ),
			'tools'         => __( 'Edit the image', 'jaksar-paste-images' ),
			'canvasLabel'   => __( 'Preview of the pasted image', 'jaksar-paste-images' ),
			'skipNext'      => __( 'Insert straight away next time', 'jaksar-paste-images' ),
			'keyHint'       => __( 'Enter confirms, Esc cancels', 'jaksar-paste-images' ),
			'noEdit'        => __( 'Animated images are uploaded as they are.', 'jaksar-paste-images' ),
			'previous'      => __( 'Previous', 'jaksar-paste-images' ),
			'next'          => __( 'Next', 'jaksar-paste-images' ),

			// Messages.
			'preparing'     => __( 'Preparing the image…', 'jaksar-paste-images' ),
			'uploading'     => __( 'Uploading the image…', 'jaksar-paste-images' ),
			/* translators: %s: number of images */
			'uploadingMany' => __( 'Uploading %s images…', 'jaksar-paste-images' ),
			'inserted'      => __( 'Image inserted.', 'jaksar-paste-images' ),
			'uploaded'      => __( 'Image uploaded to the Media Library.', 'jaksar-paste-images' ),
			'featuredSet'   => __( 'Featured image set.', 'jaksar-paste-images' ),
			/* translators: %s: reason given by the server */
			'failed'        => __( 'Upload failed: %s', 'jaksar-paste-images' ),
			/* translators: %s: largest file the server accepts, for example "8 MB" */
			'tooBig'        => __( 'The image is larger than this server accepts (%s).', 'jaksar-paste-images' ),
			'badType'       => __( 'This type of image cannot be uploaded here.', 'jaksar-paste-images' ),
			'badImage'      => __( 'The image in the clipboard could not be read.', 'jaksar-paste-images' ),
			'expired'       => __( 'Your session has expired. Reload the page and paste again.', 'jaksar-paste-images' ),
			'noUpload'      => __( 'You cannot upload files here.', 'jaksar-paste-images' ),
			'noPlace'       => __( 'The image is in the Media Library, but it cannot be inserted here.', 'jaksar-paste-images' ),
			'showWindow'    => __( 'Show the window next time', 'jaksar-paste-images' ),
			'viewLibrary'   => __( 'View in the library', 'jaksar-paste-images' ),
			'close'         => __( 'Close', 'jaksar-paste-images' ),

			// The "Try it" screen.
			/* translators: %s: format, size in pixels and file size of the image in the clipboard */
			'tryBefore'     => __( 'In the clipboard: %s', 'jaksar-paste-images' ),
			/* translators: %s: format, size in pixels and file size of the image that would be uploaded */
			'tryAfter'      => __( 'Would be uploaded: %s', 'jaksar-paste-images' ),
			'tryNoImage'    => __( 'There is no image in the clipboard.', 'jaksar-paste-images' ),
		];
	}
}
