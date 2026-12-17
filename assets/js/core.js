/**
 * JakSar Paste Images: what every screen shares. It listens for paste, decides whether the clipboard is an image,
 * prepares the file in the browser and uploads it. The adapters (media, classic, block) only know where an image goes.
 * The contract they rely on is described in docs/ARCHITECTURE.md of the plugin's repository.
 */
( function () {
	'use strict';

	if ( window.JaksarPaste ) {
		return;
	}

	const config = window.jaksarPasteData || {};
	const settings = config.settings || {};
	const strings = config.strings || {};

	const IMAGE_TYPE = /^image\/(png|jpeg|gif|webp|avif|bmp)$/;
	const EXTENSIONS = {
		'image/png': 'png',
		'image/jpeg': 'jpg',
		'image/gif': 'gif',
		'image/webp': 'webp',
		'image/avif': 'avif',
	};
	// Browsers give these names to any clipboard image, so they say nothing about it.
	const GENERIC_NAME = /^(image|blob|unnamed)?$/i;
	// Letters that Unicode does not split into a base letter and an accent.
	const LETTERS = { 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'ø': 'o', 'đ': 'd', 'ħ': 'h', 'ł': 'l', 'þ': 'th' };
	const SKIP_KEY = 'jaksarPasteSkipDialog';
	// Errors stay until they are closed, they are easy to miss otherwise.
	const TIMEOUTS = { busy: 0, success: 6000, error: 0 };
	// Chrome writes a larger WebP without saying that it has cut it to this.
	const WEBP_MAX = 16383;

	const adapters = [];
	// Every file name asked for since the page was loaded. Uploads run side by side, and WordPress can give two files of
	// the same name one place on the disk, where the second overwrites the first.
	const taken = new Set();
	let queue = Promise.resolve();
	let pending = 0;
	let stack = null;
	let skipFallback = false;

	function noop() {}

	/* ---- Strings and small helpers ------------------------------------------------------------------------------- */

	function t( key, a, b ) {
		if ( ! Object.prototype.hasOwnProperty.call( strings, key ) ) {
			return key;
		}
		const values = [ a, b ];
		let next = 0;

		// One pass, so a "%s" inside a value is not replaced again.
		return String( strings[ key ] ).replace( /%(?:(\d+)\$)?s/g, ( match, number ) => {
			const value = values[ number ? number - 1 : next++ ];
			return undefined === value ? match : String( value );
		} );
	}

	function formatBytes( bytes ) {
		const units = [ 'B', 'KB', 'MB', 'GB' ];
		let value = Math.max( 0, Number( bytes ) || 0 );
		let unit = 0;
		while ( value >= 1024 && unit < units.length - 1 ) {
			value /= 1024;
			unit++;
		}

		return value.toLocaleString( undefined, { maximumFractionDigits: unit > 1 ? 1 : 0 } ) + ' ' + units[ unit ];
	}

	function escapeHtml( string ) {
		const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' };

		return String( undefined === string || null === string ? '' : string ).replace( /[&<>"']/g, ( sign ) => entities[ sign ] );
	}

	// Server messages may carry entities or markup. A parsed document runs no scripts and loads nothing.
	function plainText( html ) {
		return new DOMParser().parseFromString( String( html ), 'text/html' ).body.textContent.trim();
	}

	/* ---- The paste listener -------------------------------------------------------------------------------------- */

	function register( adapter ) {
		adapters.push( adapter );
		adapters.sort( ( a, b ) => a.priority - b.priority );
	}

	function hookWindow( win ) {
		try {
			// The DOM ignores a second registration of the same function, so this may be called any number of times,
			// and it registers again after a frame has loaded a new document.
			win.addEventListener( 'paste', onPaste, true );
		} catch ( error ) {
			// A frame of another origin is out of reach.
		}
	}

	function onPaste( event ) {
		if ( event.defaultPrevented || ( api.dialog && api.dialog.isOpen() ) ) {
			return;
		}

		const clip = readClipboard( event );
		if ( ! clip ) {
			return;
		}

		const run = claim( event, event.currentTarget );
		if ( ! run ) {
			return;
		}

		event.preventDefault();
		event.stopImmediatePropagation();
		setTimeout( async () => {
			try {
				await run( clip.files, clip );
			} catch ( error ) {
				report( error );
			}
		}, 0 );
	}

	function claim( event, win ) {
		let target = event.target;
		if ( target && 1 !== target.nodeType ) {
			target = target.parentElement || win.document.body;
		}

		for ( let i = 0; i < adapters.length; i++ ) {
			try {
				const run = adapters[ i ].claim( event, target, win );
				if ( 'function' === typeof run ) {
					return run;
				}
			} catch ( error ) {
				// A broken adapter must not take the paste of the whole screen with it.
				window.console.error( error );
			}
		}

		return null;
	}

	/**
	 * Has to be called inside the paste event, the browser empties the clipboard data right after it.
	 */
	function readClipboard( event ) {
		const data = event && event.clipboardData;
		if ( ! data ) {
			return null;
		}

		// Copied inside an editor, which knows better what to paste.
		const types = Array.from( data.types || [] );
		if ( -1 !== types.indexOf( 'rich-text' ) || -1 !== types.indexOf( 'x-tinymce/html' ) ) {
			return null;
		}

		// Some browsers fill only one of the two lists, others both with the same file.
		const files = [];
		const add = ( file ) => {
			const known = file && files.some( ( other ) => other.name === file.name && other.type === file.type && other.size === file.size );
			if ( file && ! known ) {
				files.push( file );
			}
		};
		Array.prototype.forEach.call( data.files || [], add );
		Array.prototype.forEach.call( data.items || [], ( item ) => {
			if ( 'file' === item.kind ) {
				add( item.getAsFile() );
			}
		} );

		if ( ! files.length || ! files.every( ( file ) => IMAGE_TYPE.test( file.type ) ) ) {
			return null;
		}

		const html = data.getData( 'text/html' ) || '';
		let alt = '';
		if ( html.trim() ) {
			const image = singleImage( html );
			if ( ! image ) {
				return null;
			}
			alt = ( image.getAttribute( 'alt' ) || '' ).trim();
		} else if ( -1 !== types.indexOf( 'text/rtf' ) && data.getData( 'text/plain' ) ) {
			// A spreadsheet or an office program also puts a picture of the copied text there.
			return null;
		}

		return { files, html, alt };
	}

	// "Copy image" sends one <img>. Word, Docs and web selections send text as well, and must stay text.
	function singleImage( html ) {
		const body = new DOMParser().parseFromString( html, 'text/html' ).body;
		Array.from( body.querySelectorAll( 'style, script, meta, title, link' ) ).forEach( ( node ) => node.remove() );

		const images = body.querySelectorAll( 'img' );
		if ( 1 !== images.length || body.querySelector( 'table, video, audio, iframe' ) || body.textContent.trim() ) {
			return null;
		}

		return images[ 0 ];
	}

	function isTextField( target ) {
		const node = target && 1 !== target.nodeType ? target.parentNode : target;
		if ( ! node || 1 !== node.nodeType ) {
			return false;
		}

		return true === node.isContentEditable || /^(input|textarea)$/i.test( node.nodeName );
	}

	/* ---- Reading an image ---------------------------------------------------------------------------------------- */

	// Through <img>, so that the EXIF orientation is applied before anything is drawn.
	function loadImage( url ) {
		return new Promise( ( resolve, reject ) => {
			const image = new Image();
			image.onload = () => resolve( image );
			image.onerror = () => reject( new Error( t( 'badImage' ) ) );
			image.src = url;
		} );
	}

	// The object URL goes to "urls", whoever passes the list revokes them when the image is not needed any more.
	async function examine( file, urls ) {
		const url = URL.createObjectURL( file );
		urls.push( url );
		const image = await loadImage( url );

		return { file, image, animated: await isAnimated( file ) };
	}

	// A canvas holds one frame only, so anything that moves is never re-encoded. Every GIF counts as moving.
	async function isAnimated( file ) {
		if ( 'image/gif' === file.type ) {
			return true;
		}
		if ( 'image/png' !== file.type && 'image/webp' !== file.type && 'image/avif' !== file.type ) {
			return false;
		}

		const view = new DataView( await new Response( file ).arrayBuffer() );
		const tag = ( at ) => String.fromCharCode( view.getUint8( at ), view.getUint8( at + 1 ), view.getUint8( at + 2 ), view.getUint8( at + 3 ) );

		if ( 'image/avif' === file.type ) {
			// An image sequence names the brand "avis" in its first box.
			const end = view.byteLength > 12 ? Math.min( view.getUint32( 0 ), view.byteLength ) : 0;
			for ( let at = 8; at + 4 <= end; at += 4 ) {
				if ( 'avis' === tag( at ) ) {
					return true;
				}
			}
			return false;
		}

		// PNG chunk: length, type, data, checksum. RIFF chunk: type, length (little endian), data padded to even.
		const png = 'image/png' === file.type;
		let at = png ? 8 : 12;
		while ( at + 8 <= view.byteLength ) {
			const name = tag( png ? at + 4 : at );
			const size = view.getUint32( png ? at : at + 4, ! png );
			if ( name === ( png ? 'acTL' : 'ANIM' ) ) {
				return true;
			}
			if ( png && 'IDAT' === name ) {
				return false;
			}
			at += png ? size + 12 : size + 8 + ( size % 2 );
		}

		return false;
	}

	/* ---- Processing ---------------------------------------------------------------------------------------------- */

	function allowed( type ) {
		return ! Array.isArray( config.mimes ) || ! config.mimes.length || -1 !== config.mimes.indexOf( type );
	}

	function paint( source, width, height ) {
		const canvas = document.createElement( 'canvas' );
		canvas.width = width;
		canvas.height = height;
		const context = canvas.getContext( '2d' );
		if ( ! context ) {
			throw new Error( t( 'badImage' ) );
		}
		context.imageSmoothingQuality = 'high';
		context.drawImage( source, 0, 0, width, height );

		return canvas;
	}

	// Halves first: one big step down makes the small text of a screenshot ragged.
	function resize( source, sourceWidth, sourceHeight, width, height ) {
		let current = source;
		let stepWidth = sourceWidth;
		let stepHeight = sourceHeight;
		while ( stepWidth > width * 2 ) {
			stepWidth = Math.ceil( stepWidth / 2 );
			stepHeight = Math.ceil( stepHeight / 2 );
			current = paint( current, stepWidth, stepHeight );
		}

		return paint( current, width, height );
	}

	function hasAlpha( canvas ) {
		try {
			const data = canvas.getContext( '2d' ).getImageData( 0, 0, canvas.width, canvas.height ).data;
			for ( let i = 3; i < data.length; i += 4 ) {
				if ( data[ i ] < 255 ) {
					return true;
				}
			}
			return false;
		} catch ( error ) {
			// Too large to be read. Assume transparency, which never loses it.
			return true;
		}
	}

	function encode( canvas, type ) {
		return new Promise( ( resolve, reject ) => {
			canvas.toBlob(
				( blob ) => ( blob ? resolve( blob ) : reject( new Error( t( 'badImage' ) ) ) ),
				type,
				( Number( settings.quality ) || 85 ) / 100
			);
		} );
	}

	function checked( blob, width, height ) {
		if ( ! allowed( blob.type ) ) {
			throw new Error( t( 'badType' ) );
		}
		const max = Number( config.maxUpload ) || 0;
		if ( max > 0 && blob.size > max ) {
			throw new Error( t( 'tooBig', formatBytes( max ) ) );
		}

		return { blob, type: blob.type, width, height };
	}

	/**
	 * The final bytes of one image by the settings. "edited" is the canvas of the dialog, or nothing.
	 */
	async function render( entry, edited ) {
		const file = entry.file;
		if ( entry.animated ) {
			return checked( file, entry.image.naturalWidth, entry.image.naturalHeight );
		}

		const source = edited || entry.image;
		const sourceWidth = edited ? edited.width : entry.image.naturalWidth;
		const sourceHeight = edited ? edited.height : entry.image.naturalHeight;
		const limit = Number( settings.maxWidth ) || 0;
		const width = limit > 0 && sourceWidth > limit ? limit : sourceWidth;
		const height = width === sourceWidth ? sourceHeight : Math.max( 1, Math.round( sourceHeight * width / sourceWidth ) );
		// WordPress refuses BMP.
		const type = 'image/bmp' === file.type ? 'image/png' : file.type;
		const untouched = ! edited && width === sourceWidth;

		let canvas = null;
		let opaque = null;
		const pixels = () => {
			if ( ! canvas ) {
				canvas = edited && width === sourceWidth ? edited : resize( source, sourceWidth, sourceHeight, width, height );
			}
			return canvas;
		};
		const isOpaque = () => {
			if ( null === opaque ) {
				opaque = 'image/jpeg' === file.type || ! hasAlpha( pixels() );
			}
			return opaque;
		};
		// The image in one type, or null where the browser cannot write it (it then writes PNG without saying so).
		// The original bytes where nothing about the image changes.
		const as = async ( wanted ) => {
			if ( untouched && wanted === file.type ) {
				return file;
			}
			if ( 'image/webp' === wanted && Math.max( width, height ) > WEBP_MAX ) {
				return null;
			}
			const blob = await encode( pixels(), wanted );
			return blob.type === wanted ? blob : null;
		};
		const webp = async () => ( config.webpOk && allowed( 'image/webp' ) ? as( 'image/webp' ) : null );
		// The type of the source where it can be written and uploaded, else the nearest one that can.
		const keep = async () => ( allowed( type ) && await as( type ) ) ||
			await webp() ||
			as( allowed( 'image/jpeg' ) && isOpaque() ? 'image/jpeg' : 'image/png' );

		let blob = null;
		if ( 'webp' === settings.format ) {
			blob = await webp() || await keep();
		} else if ( 'jpeg' === settings.format ) {
			blob = ( allowed( 'image/jpeg' ) && isOpaque() && await as( 'image/jpeg' ) ) || await keep();
		} else {
			blob = await keep();
			if ( 'auto' === settings.format && 'image/png' === type ) {
				const other = await webp() || ( allowed( 'image/jpeg' ) && isOpaque() ? await as( 'image/jpeg' ) : null );
				if ( other && other.size <= blob.size * 0.9 ) {
					blob = other;
				}
			}
		}

		return checked( blob, width, height );
	}

	async function processImage( file, edits ) {
		const urls = [];
		try {
			return await render( await examine( file, urls ), edits && edits.canvas );
		} finally {
			urls.forEach( ( url ) => URL.revokeObjectURL( url ) );
		}
	}

	/* ---- Naming -------------------------------------------------------------------------------------------------- */

	function slugify( text ) {
		return String( text || '' )
			.normalize( 'NFD' )
			.replace( /[̀-ͯ]/g, '' )
			.toLowerCase()
			.replace( /[ßæœøđħłþ]/g, ( letter ) => LETTERS[ letter ] )
			.replace( /[^a-z0-9]+/g, '-' )
			.replace( /^-+/, '' )
			.slice( 0, 60 )
			.replace( /-+$/, '' );
	}

	// "my-screen_shot" reads as "My screen shot", the dashes of a date stay.
	function readable( name ) {
		const text = String( name )
			.replace( /[-_]+/g, ( dash, at, whole ) => ( /\d/.test( whole.charAt( at - 1 ) ) && /\d/.test( whole.charAt( at + dash.length ) ) ? dash : ' ' ) )
			.replace( /\s+/g, ' ' )
			.trim();

		return text.charAt( 0 ).toUpperCase() + text.slice( 1 );
	}

	function nameFor( file, title, now ) {
		const own = String( file.name || '' ).replace( /\.[a-z0-9]{2,5}$/i, '' );
		if ( ! GENERIC_NAME.test( own ) && slugify( own ) ) {
			return { name: slugify( own ), title: readable( own ), generated: false };
		}

		const two = ( number ) => String( number ).padStart( 2, '0' );
		const date = now.getFullYear() + '-' + two( now.getMonth() + 1 ) + '-' + two( now.getDate() );
		const values = { title, date, time: two( now.getHours() ) + two( now.getMinutes() ) + two( now.getSeconds() ) };
		const pattern = String( settings.namePattern || '{title}' );
		const name = slugify( pattern.replace( /\{(title|date|time)\}/g, ( match, key ) => values[ key ] ) ) || 'screenshot-' + date;
		const fromTitle = -1 !== pattern.indexOf( '{title}' ) && '' !== slugify( title );

		return { name, title: fromTitle ? title : readable( name ), generated: true };
	}

	function unique( name, used ) {
		let candidate = name;
		for ( let i = 2; used.has( candidate ); i++ ) {
			candidate = name + '-' + i;
		}
		used.add( candidate );

		return candidate;
	}

	// Gives every image of one paste its name, title and alt text.
	function describe( entries, title, alt ) {
		const now = new Date();
		const used = new Set( taken );
		let number = 0;

		entries.forEach( ( entry ) => {
			const named = nameFor( entry.file, title, now );
			if ( named.generated && entries.length > 1 ) {
				number++;
				named.name += '-' + number;
			}
			entry.name = unique( named.name, used );
			entry.title = named.title;
			// The alt of the clipboard belongs to one image.
			entry.alt = ( 1 === entries.length && alt ) || ( settings.altFromTitle ? title : '' );
		} );
	}

	function makeItem( entry, choice, result ) {
		const typed = String( choice.name || '' ).trim().replace( /\.(png|jpe?g|gif|webp|avif|bmp)$/i, '' );
		const renamed = '' !== typed && typed !== entry.name;
		// A name in another alphabet leaves nothing for the file, it is still the title.
		const name = unique( ( renamed && slugify( typed ) ) || entry.name, taken );
		const title = renamed ? readable( typed ) : entry.title;
		const alt = String( choice.alt || '' ).trim();
		const saved = Math.max( 0, entry.file.size - result.blob.size );

		return {
			file: new File( [ result.blob ], name + '.' + ( EXTENSIONS[ result.type ] || 'png' ), { type: result.type } ),
			title,
			alt,
			width: result.width,
			height: result.height,
			saved,
			fields: {
				jaksar_paste: '1',
				jaksar_paste_title: title,
				jaksar_paste_alt: alt,
				jaksar_paste_saved: String( saved ),
			},
		};
	}

	/* ---- Preparing a paste --------------------------------------------------------------------------------------- */

	// Only a slow preparation is worth a message. Returns the function that takes it away.
	function delayedNotice() {
		let shown = null;
		const timer = setTimeout( () => {
			shown = toast( t( 'preparing' ), { type: 'busy' } );
		}, 400 );

		return () => {
			clearTimeout( timer );
			if ( shown ) {
				shown.close();
			}
		};
	}

	function report( error ) {
		if ( error && error.jaksarShown ) {
			return;
		}
		toast( error && error.message ? error.message : t( 'badImage' ), { type: 'error' } );
		if ( error && 'object' === typeof error ) {
			error.jaksarShown = true;
		}
	}

	async function prepareNow( files, options ) {
		const urls = [];
		const failures = [];
		let done = delayedNotice();

		try {
			const examined = await Promise.all( files.map( async ( file ) => {
				try {
					return await examine( file, urls );
				} catch ( error ) {
					failures.push( error );
					return null;
				}
			} ) );
			const entries = examined.filter( Boolean );
			if ( ! entries.length ) {
				throw failures[ 0 ] || new Error( t( 'badImage' ) );
			}
			describe( entries, String( options.title || '' ).trim(), String( options.alt || '' ).trim() );

			let choices = entries.map( ( entry ) => ( { name: entry.name, alt: entry.alt, canvas: null } ) );
			if ( settings.dialog && api.dialog && ! skipDialog() ) {
				done();
				const drafts = entries.map( ( entry ) => ( {
					image: entry.image,
					width: entry.image.naturalWidth,
					height: entry.image.naturalHeight,
					name: entry.name,
					alt: entry.alt,
					editable: ! entry.animated,
					size: entry.file.size,
				} ) );
				choices = await api.dialog.open( drafts, { confirm: options.confirm || 'insert' } );
				if ( ! choices || ! choices.length ) {
					return null;
				}
				done = delayedNotice();
			}

			// One after another, large canvases need a lot of memory.
			const items = [];
			for ( let i = 0; i < entries.length; i++ ) {
				if ( ! choices[ i ] ) {
					continue;
				}
				try {
					const result = await render( entries[ i ], choices[ i ].canvas );
					items.push( makeItem( entries[ i ], choices[ i ], result ) );
				} catch ( error ) {
					failures.push( error );
				}
			}
			if ( ! items.length ) {
				throw failures[ 0 ] || new Error( t( 'badImage' ) );
			}
			failures.forEach( report );

			return items;
		} catch ( error ) {
			report( error );
			throw error;
		} finally {
			done();
			urls.forEach( ( url ) => URL.revokeObjectURL( url ) );
		}
	}

	function prepare( files, options ) {
		// Copied now: the caller may hand over a list that the browser empties later.
		const list = Array.from( files || [] );
		// One paste after another, so that a second one cannot open the window over the first.
		const result = queue.then( () => prepareNow( list, options || {} ) );
		queue = result.then( noop, noop );

		return result;
	}

	/* ---- Upload -------------------------------------------------------------------------------------------------- */

	function failure( reason ) {
		return new Error( t( 'failed', reason ) );
	}

	function serverError( response ) {
		return response.status >= 500 && response.status < 600;
	}

	async function send( url, fields, file ) {
		const data = new FormData();
		Object.keys( fields ).forEach( ( key ) => data.append( key, fields[ key ] ) );
		if ( file ) {
			data.append( 'async-upload', file, file.name );
		}

		try {
			const response = await fetch( url, { method: 'POST', body: data, credentials: 'same-origin' } );
			return { response, text: ( await response.text() ).trim() };
		} catch ( error ) {
			throw failure( error.message );
		}
	}

	// Core answers with JSON in a text/plain body.
	function read( sent ) {
		const response = sent.response;
		// An old nonce is answered with -1, a lost login with 0 or with the login page.
		const refused = ( 400 === response.status || 403 === response.status ) && ( '-1' === sent.text || '0' === sent.text );
		if ( refused || ( response.redirected && -1 !== response.url.indexOf( 'wp-login.php' ) ) ) {
			throw new Error( t( 'expired' ) );
		}

		let body = null;
		try {
			body = JSON.parse( sent.text );
		} catch ( error ) {
			body = null;
		}
		if ( body && body.success && body.data ) {
			return body.data;
		}

		throw failure( body && body.data && body.data.message ? plainText( body.data.message ) : 'HTTP ' + response.status );
	}

	// The file arrived but PHP died while it made the smaller sizes. Core asks the server to carry on, and so do we.
	async function finishImage( id ) {
		const fields = { action: 'media-create-image-subsizes', _wpnonce: config.mediaNonce, attachment_id: id };
		let sent = null;
		for ( let attempt = 0; attempt < 5; attempt++ ) {
			sent = await send( config.ajaxUrl, fields );
			if ( ! serverError( sent.response ) ) {
				return read( sent );
			}
		}

		// It cannot be done on this server: remove the half made attachment, as core does.
		await send( config.ajaxUrl, Object.assign( { _wp_upload_failed_cleanup: 'true' }, fields ) ).catch( noop );

		return read( sent );
	}

	async function uploadAjax( item, postId ) {
		const fields = Object.assign( { action: 'upload-attachment', _wpnonce: config.mediaNonce }, item.fields );
		// Without a post the field must be absent: core checks the permission for any post_id it receives.
		if ( Number( postId ) > 0 ) {
			fields.post_id = String( postId );
		}

		const sent = await send( config.asyncUploadUrl, fields, item.file );
		const id = sent.response.headers.get( 'X-WP-Upload-Attachment-ID' );

		return id && serverError( sent.response ) ? finishImage( id ) : read( sent );
	}

	/* ---- Toasts -------------------------------------------------------------------------------------------------- */

	function toastStack() {
		if ( ! stack || ! stack.isConnected ) {
			stack = document.createElement( 'div' );
			stack.className = 'jsp-ui jsp-toasts';
			// The media window hides everything else from screen readers, but not live regions.
			stack.setAttribute( 'aria-live', 'polite' );
			document.body.appendChild( stack );
		}

		return stack;
	}

	function toastAction( action, close ) {
		const node = document.createElement( action.href ? 'a' : 'button' );
		node.className = 'jsp-toast__action';
		node.textContent = action.label;
		if ( action.href ) {
			node.href = action.href;
		} else {
			node.type = 'button';
		}
		node.addEventListener( 'click', ( event ) => {
			// Closed first, so that onClick can bring the toast back with update().
			if ( ! action.href ) {
				close();
			}
			if ( action.onClick ) {
				action.onClick( event );
			}
		} );

		return node;
	}

	function toast( message, options ) {
		const element = document.createElement( 'div' );
		const text = document.createElement( 'span' );
		const closer = document.createElement( 'button' );
		let type = 'success';
		let delay = 0;
		let timer = 0;

		const close = () => {
			clearTimeout( timer );
			element.remove();
		};
		const wait = () => {
			clearTimeout( timer );
			if ( delay > 0 ) {
				timer = setTimeout( close, delay );
			}
		};
		const update = ( next, changes ) => {
			text.textContent = next;
			if ( changes ) {
				type = changes.type || type;
				delay = 'number' === typeof changes.timeout ? changes.timeout : TIMEOUTS[ type ] || 0;
				Array.from( element.querySelectorAll( '.jsp-toast__action' ) ).forEach( ( node ) => node.remove() );
				( changes.actions || [] ).forEach( ( action ) => element.insertBefore( toastAction( action, close ), closer ) );
			}
			element.className = 'jsp-toast is-' + type;
			if ( 'error' === type ) {
				element.setAttribute( 'role', 'alert' );
			} else {
				element.removeAttribute( 'role' );
			}
			if ( ! element.isConnected ) {
				toastStack().appendChild( element );
			}
			wait();
		};

		text.className = 'jsp-toast__text';
		closer.type = 'button';
		closer.className = 'jsp-toast__close';
		closer.textContent = '×';
		closer.setAttribute( 'aria-label', t( 'close' ) );
		closer.addEventListener( 'click', close );
		element.appendChild( text );
		element.appendChild( closer );
		// Nothing disappears while it is being read or reached for.
		element.addEventListener( 'mouseenter', () => clearTimeout( timer ) );
		element.addEventListener( 'focusin', () => clearTimeout( timer ) );
		element.addEventListener( 'mouseleave', wait );
		element.addEventListener( 'focusout', wait );

		update( message, options || {} );

		return { update, close };
	}

	/* ---- Leaving the page, the dialog choice --------------------------------------------------------------------- */

	function warnBeforeLeaving( event ) {
		event.preventDefault();
		event.returnValue = '';
	}

	function guard( promise ) {
		pending++;
		window.addEventListener( 'beforeunload', warnBeforeLeaving );

		const settle = () => {
			pending--;
			if ( ! pending ) {
				window.removeEventListener( 'beforeunload', warnBeforeLeaving );
			}
		};
		Promise.resolve( promise ).then( settle, settle );

		return promise;
	}

	function skipDialog( value ) {
		// Storage can be switched off in the browser, the choice then lasts until the page is left.
		if ( 'boolean' === typeof value ) {
			skipFallback = value;
			try {
				if ( value ) {
					window.localStorage.setItem( SKIP_KEY, '1' );
				} else {
					window.localStorage.removeItem( SKIP_KEY );
				}
			} catch ( error ) {
				return value;
			}
			return value;
		}

		try {
			return '1' === window.localStorage.getItem( SKIP_KEY );
		} catch ( error ) {
			return skipFallback;
		}
	}

	const api = window.JaksarPaste = {
		config,
		settings,
		t,
		register,
		hookWindow,
		readClipboard,
		isTextField,
		prepare,
		process: processImage,
		uploadAjax,
		toast,
		guard,
		skipDialog,
		formatBytes,
		escapeHtml,
	};

	hookWindow( window );
}() );
