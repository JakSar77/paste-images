<?php
declare( strict_types=1 );

defined( 'ABSPATH' ) || exit;

/**
 * The server side of a paste is the normal upload of WordPress (REST or async-upload), so the capability check, the
 * nonce, the file type check and the place of the file are those of core. This class only adds what core does not take
 * along with the file: the title, the alt text, and a note of how many bytes the browser saved before the upload.
 *
 * The browser marks its uploads with jaksar_paste=1. All hooks below run inside the upload handler of core.
 */
final class Jaksar_Paste_Uploads {

	public const META_SAVED = '_jaksar_paste_saved';

	/** Only the pasted file of this request is described, not copies another plugin makes while it is saved. */
	private static bool $described = false;

	/** Name of the database lock held while a pasted file gets its place, '' when none is held. */
	private static string $lock = '';

	public static function register(): void {
		add_filter( 'wp_handle_upload_prefilter', [ self::class, 'lock' ] );
		// First in line, so that the lock is gone before another plugin starts to work on the file.
		add_filter( 'wp_handle_upload', [ self::class, 'unlock' ], 1 );
		add_filter( 'wp_insert_attachment_data', [ self::class, 'title' ], 10, 2 );
		add_action( 'add_attachment', [ self::class, 'describe' ] );
	}

	/**
	 * WordPress picks a free file name first and moves the file there afterwards. Two pastes arriving together, from two
	 * tabs or two users, could pick the same name and one file would overwrite the other, so they take turns. SQLite
	 * has no such lock and goes on without it. A request that dies lets the lock go with its connection.
	 *
	 * @param array<string,mixed> $file
	 * @return array<string,mixed>
	 */
	public static function lock( array $file ): array {
		global $wpdb;

		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- Runs inside the upload handler of core, which verifies the nonce.
		if ( ! empty( $_POST['jaksar_paste'] ) ) {
			self::$lock = 'jaksar_paste_' . md5( wp_get_upload_dir()['basedir'] );
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery -- A lock, not data.
			$wpdb->get_var( $wpdb->prepare( 'SELECT GET_LOCK( %s, 30 )', self::$lock ) );
		}

		return $file;
	}

	/**
	 * @param array<string,mixed> $upload
	 * @return array<string,mixed>
	 */
	public static function unlock( array $upload ): array {
		global $wpdb;

		if ( '' !== self::$lock ) {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery -- A lock, not data.
			$wpdb->get_var( $wpdb->prepare( 'SELECT RELEASE_LOCK( %s )', self::$lock ) );
			self::$lock = '';
		}

		return $upload;
	}

	/**
	 * @param array<string,mixed> $data    The row about to be written, still slashed.
	 * @param array<string,mixed> $postarr What was passed to wp_insert_post().
	 * @return array<string,mixed>
	 */
	public static function title( array $data, array $postarr ): array {
		// phpcs:disable WordPress.Security.NonceVerification.Missing -- Runs inside the upload handler of core, which has verified the nonce and the capability.
		if ( self::$described || ! empty( $postarr['ID'] ) || empty( $_POST['jaksar_paste'] ) || empty( $_POST['jaksar_paste_title'] ) ) {
			return $data;
		}

		$title = sanitize_text_field( wp_unslash( $_POST['jaksar_paste_title'] ) );
		// phpcs:enable
		if ( '' !== $title ) {
			$data['post_title'] = wp_slash( $title );
		}

		return $data;
	}

	public static function describe( int $attachment_id ): void {
		// phpcs:disable WordPress.Security.NonceVerification.Missing -- add_attachment runs inside the upload handler of core, which has verified the nonce and the capability.
		if ( self::$described || empty( $_POST['jaksar_paste'] ) || ! current_user_can( 'upload_files' ) ) {
			return;
		}
		if ( 0 !== strpos( (string) get_post_mime_type( $attachment_id ), 'image/' ) ) {
			return;
		}
		self::$described = true;

		$saved = isset( $_POST['jaksar_paste_saved'] ) ? absint( wp_unslash( $_POST['jaksar_paste_saved'] ) ) : 0;
		update_post_meta( $attachment_id, self::META_SAVED, $saved );

		$alt = isset( $_POST['jaksar_paste_alt'] ) ? sanitize_text_field( wp_unslash( $_POST['jaksar_paste_alt'] ) ) : '';
		if ( '' !== $alt ) {
			update_post_meta( $attachment_id, '_wp_attachment_image_alt', wp_slash( $alt ) );
		}
		// phpcs:enable
	}

	/**
	 * @return array{images:int,saved:int}
	 */
	public static function stats(): array {
		global $wpdb;

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery -- A sum over post meta, core has no function for that. Read on the settings page only.
		$row = $wpdb->get_row(
			$wpdb->prepare(
				"SELECT COUNT(*) AS images, COALESCE( SUM( CAST( meta_value AS UNSIGNED ) ), 0 ) AS saved FROM {$wpdb->postmeta} WHERE meta_key = %s",
				self::META_SAVED
			),
			ARRAY_A
		);

		return [
			'images' => (int) ( $row['images'] ?? 0 ),
			'saved'  => (int) ( $row['saved'] ?? 0 ),
		];
	}
}
