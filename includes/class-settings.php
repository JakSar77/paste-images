<?php
declare( strict_types=1 );

defined( 'ABSPATH' ) || exit;

/**
 * One option per site, so on a multisite network every site has settings of its own.
 */
final class Jaksar_Paste_Settings {

	private const OPTION_KEY = 'jaksar_paste_settings';

	public const FORMATS = [ 'auto', 'keep', 'webp', 'jpeg' ];

	public const INSERT_SIZES = [ 'medium', 'large', 'full' ];

	/** The on/off settings. An unticked checkbox sends nothing, so they are listed to be read as off. */
	public const SWITCHES = [ 'media', 'classic', 'block', 'featured', 'dialog', 'alt_from_title' ];

	/**
	 * @return array<string,mixed>
	 */
	public static function defaults(): array {
		return [
			'media'          => 1,
			'classic'        => 1,
			'block'          => 1,
			'featured'       => 1,
			'dialog'         => 1,
			'max_width'      => 1920,
			'format'         => 'auto',
			'quality'        => 85,
			'name_pattern'   => '{title}',
			'alt_from_title' => 1,
			'insert_size'    => 'large',
		];
	}

	/**
	 * @return array<string,mixed>
	 */
	public static function all(): array {
		$stored = get_option( self::OPTION_KEY, [] );

		return array_merge( self::defaults(), is_array( $stored ) ? $stored : [] );
	}

	/**
	 * @param array<string,mixed> $input
	 */
	public static function save( array $input ): void {
		update_option( self::OPTION_KEY, self::sanitize( $input ) );
	}

	/**
	 * @param array<string,mixed> $input
	 * @return array<string,mixed>
	 */
	public static function sanitize( array $input ): array {
		$defaults = self::defaults();
		$out      = [];

		foreach ( self::SWITCHES as $key ) {
			$out[ $key ] = empty( $input[ $key ] ) ? 0 : 1;
		}

		// An emptied number field means the default, not 0.
		foreach ( [ 'max_width', 'quality' ] as $key ) {
			if ( '' === ( $input[ $key ] ?? '' ) ) {
				$input[ $key ] = $defaults[ $key ];
			}
		}

		// 0 keeps the width as it is.
		$width            = absint( $input['max_width'] );
		$out['max_width'] = 0 === $width ? 0 : min( 10000, max( 320, $width ) );

		$format        = sanitize_key( (string) ( $input['format'] ?? $defaults['format'] ) );
		$out['format'] = in_array( $format, self::FORMATS, true ) ? $format : $defaults['format'];

		$out['quality'] = min( 100, max( 40, absint( $input['quality'] ) ) );

		// Braces mark the placeholders, sanitize_text_field() keeps them.
		$pattern             = trim( sanitize_text_field( (string) ( $input['name_pattern'] ?? '' ) ) );
		$out['name_pattern'] = '' !== $pattern ? mb_substr( $pattern, 0, 100 ) : $defaults['name_pattern'];

		$size               = sanitize_key( (string) ( $input['insert_size'] ?? $defaults['insert_size'] ) );
		$out['insert_size'] = in_array( $size, self::INSERT_SIZES, true ) ? $size : $defaults['insert_size'];

		return $out;
	}
}
