<?php
declare( strict_types=1 );

defined( 'ABSPATH' ) || exit;

final class Jaksar_Paste_Admin {

	public const PAGE_SLUG = 'jaksar-paste-images';

	private static string $hook_suffix = '';

	public static function register(): void {
		add_action( 'admin_menu', [ self::class, 'menu' ] );
		add_action( 'admin_enqueue_scripts', [ self::class, 'enqueue' ] );
		add_filter( 'plugin_action_links_' . JAKSAR_PASTE_BASENAME, [ self::class, 'action_links' ] );
	}

	public static function menu(): void {
		self::$hook_suffix = (string) add_submenu_page(
			'upload.php',
			__( 'JakSar Paste Images', 'jaksar-paste-images' ),
			__( 'JakSar Paste Images', 'jaksar-paste-images' ),
			'manage_options',
			self::PAGE_SLUG,
			[ self::class, 'render_page' ]
		);
	}

	/**
	 * @param array<int|string,string> $links
	 * @return array<int|string,string>
	 */
	public static function action_links( array $links ): array {
		$settings = '<a href="' . esc_url( self::url() ) . '">' . esc_html__( 'Settings', 'jaksar-paste-images' ) . '</a>';
		array_unshift( $links, $settings );
		return $links;
	}

	public static function url( string $tab = '' ): string {
		$args = [ 'page' => self::PAGE_SLUG ];
		if ( '' !== $tab ) {
			$args['tab'] = $tab;
		}
		return add_query_arg( $args, admin_url( 'upload.php' ) );
	}

	public static function enqueue( string $hook ): void {
		if ( $hook !== self::$hook_suffix ) {
			return;
		}

		wp_enqueue_style( 'jaksar-paste-admin', JAKSAR_PASTE_URL . 'assets/admin.css', [], JAKSAR_PASTE_VERSION );
		Jaksar_Paste_Assets::enqueue_core();
		wp_enqueue_script( 'jaksar-paste-admin', JAKSAR_PASTE_URL . 'assets/admin.js', [ 'jaksar-paste-core', 'jaksar-paste-dialog' ], JAKSAR_PASTE_VERSION, true );
	}

	public static function render_page(): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}

		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- Chooses which tab to show, changes nothing.
		$tab = isset( $_GET['tab'] ) ? sanitize_key( wp_unslash( $_GET['tab'] ) ) : 'settings';
		if ( ! in_array( $tab, [ 'settings', 'try' ], true ) ) {
			$tab = 'settings';
		}

		$saved = 'settings' === $tab && self::handle_save();

		echo '<div class="wrap jaksar-paste-wrap">';
		// Where core moves the notices to. Without it they land inside the header, after its title.
		echo '<hr class="wp-header-end">';
		if ( $saved ) {
			echo '<div class="notice notice-success is-dismissible inline"><p>' . esc_html__( 'Settings saved.', 'jaksar-paste-images' ) . '</p></div>';
		}
		self::render_hero();
		self::render_dashbar();
		self::render_tabs( $tab );

		if ( 'try' === $tab ) {
			require_once JAKSAR_PASTE_DIR . 'includes/admin/class-tab-try.php';
			( new Jaksar_Paste_Tab_Try() )->render();
		} else {
			require_once JAKSAR_PASTE_DIR . 'includes/admin/class-tab-settings.php';
			( new Jaksar_Paste_Tab_Settings() )->render();
		}

		echo '</div>';
	}

	private static function handle_save(): bool {
		if ( ! isset( $_POST['jaksar_paste_submit'] ) ) {
			return false;
		}
		check_admin_referer( 'jaksar_paste_settings' );

		// Only the fields of the form. Jaksar_Paste_Settings::sanitize() checks each of them against what it may be.
		$input = [];
		foreach ( array_keys( Jaksar_Paste_Settings::defaults() ) as $key ) {
			if ( isset( $_POST[ $key ] ) ) {
				$input[ $key ] = sanitize_text_field( wp_unslash( $_POST[ $key ] ) );
			}
		}
		Jaksar_Paste_Settings::save( $input );

		return true;
	}

	private static function render_hero(): void {
		?>
		<div class="jsp-hero">
			<div class="jsp-hero__logo">
				<img src="<?php echo esc_url( JAKSAR_PASTE_URL . 'assets/icon.svg' ); ?>" alt="" width="64" height="64">
			</div>
			<div class="jsp-hero__text">
				<div class="jsp-hero__titlebar">
					<h1 class="jsp-hero__title"><?php esc_html_e( 'JakSar Paste Images', 'jaksar-paste-images' ); ?></h1>
					<span class="jsp-hero__version">v<?php echo esc_html( JAKSAR_PASTE_VERSION ); ?></span>
				</div>
				<p class="jsp-hero__tagline">
					<?php esc_html_e( 'Press Ctrl+V and the screenshot is in your post. Rename, resize, crop and blur it before the upload. No cloud, no API keys.', 'jaksar-paste-images' ); ?>
				</p>
			</div>
			<div class="jsp-hero__cta">
				<a href="<?php echo esc_url( self::url( 'try' ) ); ?>" class="jsp-btn jsp-btn--hero">
					<span class="dashicons dashicons-clipboard" aria-hidden="true"></span>
					<span><?php esc_html_e( 'Try Ctrl+V', 'jaksar-paste-images' ); ?></span>
				</a>
			</div>
		</div>
		<?php
	}

	private static function render_dashbar(): void {
		$stats    = Jaksar_Paste_Uploads::stats();
		$settings = Jaksar_Paste_Settings::all();
		$width    = (int) $settings['max_width'];
		$formats  = [
			'auto' => __( 'Auto', 'jaksar-paste-images' ),
			'keep' => __( 'As is', 'jaksar-paste-images' ),
			'webp' => 'WebP',
			'jpeg' => 'JPEG',
		];

		$tiles = [
			[ 'is-pasted', 'format-image', __( 'Pasted images', 'jaksar-paste-images' ), number_format_i18n( $stats['images'] ) ],
			[ 'is-savings', 'database-view', __( 'Saved before upload', 'jaksar-paste-images' ), size_format( $stats['saved'] ) ?: '0 B' ],
			[ 'is-width', 'image-flip-horizontal', __( 'Max width', 'jaksar-paste-images' ), $width ? $width . ' px' : __( 'Off', 'jaksar-paste-images' ) ],
			[ 'is-format', 'images-alt2', __( 'Format', 'jaksar-paste-images' ), $formats[ $settings['format'] ] ?? $formats['auto'] ],
		];

		echo '<div class="jsp-dashbar">';
		foreach ( $tiles as [ $class, $icon, $label, $value ] ) {
			printf(
				'<div class="jsp-dashbar__cell %1$s"><span class="jsp-dashbar__icon dashicons dashicons-%2$s" aria-hidden="true"></span><span class="jsp-dashbar__body"><span class="jsp-dashbar__label">%3$s</span><span class="jsp-dashbar__value">%4$s</span></span></div>',
				esc_attr( $class ),
				esc_attr( $icon ),
				esc_html( $label ),
				esc_html( $value )
			);
		}
		echo '</div>';
	}

	private static function render_tabs( string $current ): void {
		$tabs = [
			'settings' => [ __( 'Settings', 'jaksar-paste-images' ), 'admin-settings' ],
			'try'      => [ __( 'Try it', 'jaksar-paste-images' ), 'clipboard' ],
		];
		echo '<h2 class="nav-tab-wrapper jsp-tabs">';
		foreach ( $tabs as $slug => [ $label, $icon ] ) {
			printf(
				'<a class="%1$s" href="%2$s"><span class="dashicons dashicons-%3$s" aria-hidden="true"></span>%4$s</a>',
				esc_attr( 'nav-tab' . ( $slug === $current ? ' nav-tab-active' : '' ) ),
				esc_url( self::url( $slug ) ),
				esc_attr( $icon ),
				esc_html( $label )
			);
		}
		echo '</h2>';
	}

	/**
	 * Prints a small "i" tooltip next to a setting label.
	 */
	public static function print_hint( string $text ): void {
		printf( '<span class="jsp-hint" tabindex="0" aria-label="%1$s" data-tip="%1$s">i</span>', esc_attr( $text ) );
	}
}
