/**
 * The settings screen of JakSar Paste Images: the "Try it" tab, which shows what a paste would upload without uploading
 * it, and on the settings tab the way back to the preview window.
 */
( function () {
	'use strict';

	const paste = window.JaksarPaste;
	if ( ! paste ) {
		return;
	}

	// The choice lives in this browser only, so PHP cannot know whether to show the note.
	const choice = document.querySelector( '[data-jsp-dialog-choice]' );
	const reset = document.querySelector( '[data-jsp-dialog-reset]' );
	if ( choice && reset ) {
		choice.hidden = ! paste.skipDialog();
		reset.addEventListener( 'click', () => {
			paste.skipDialog( false );
			choice.hidden = true;
		} );
	}

	const zone = document.querySelector( '[data-jsp-zone]' );
	const output = document.querySelector( '[data-jsp-zone-result]' );
	if ( ! zone || ! output ) {
		return;
	}

	const FORMATS = {
		'image/png': 'PNG',
		'image/jpeg': 'JPEG',
		'image/gif': 'GIF',
		'image/webp': 'WebP',
		'image/avif': 'AVIF',
		'image/bmp': 'BMP',
	};

	let latest = 0;
	let preview = null;
	let previewUrl = '';

	function details( type, width, height, bytes ) {
		return ( FORMATS[ type ] || type ) + ', ' + width + ' × ' + height + ' px, ' + paste.formatBytes( bytes );
	}

	function say( lines ) {
		output.textContent = '';
		lines.filter( Boolean ).forEach( ( line, index ) => {
			if ( index ) {
				output.appendChild( document.createElement( 'br' ) );
			}
			output.appendChild( document.createTextNode( line ) );
		} );
	}

	function measure( file ) {
		return new Promise( ( resolve, reject ) => {
			const url = URL.createObjectURL( file );
			const image = new Image();
			image.onload = () => {
				URL.revokeObjectURL( url );
				resolve( { width: image.naturalWidth, height: image.naturalHeight } );
			};
			image.onerror = () => {
				URL.revokeObjectURL( url );
				reject( new Error( paste.t( 'badImage' ) ) );
			};
			image.src = url;
		} );
	}

	function show( blob ) {
		if ( ! preview ) {
			const icon = zone.querySelector( '.dashicons' );
			if ( icon ) {
				icon.remove();
			}
			preview = document.createElement( 'img' );
			preview.alt = paste.t( 'canvasLabel' );
			zone.insertBefore( preview, zone.firstChild );
		}
		if ( previewUrl ) {
			URL.revokeObjectURL( previewUrl );
		}
		previewUrl = URL.createObjectURL( blob );
		preview.src = previewUrl;
	}

	async function inspect( files ) {
		// A later paste wins, however long an earlier one takes.
		const turn = ++latest;
		const file = files[ 0 ];
		let before = '';

		try {
			const size = await measure( file );
			if ( turn !== latest ) {
				return;
			}
			before = paste.t( 'tryBefore', details( file.type, size.width, size.height, file.size ) );
			show( file );
			say( [ before, paste.t( 'preparing' ) ] );

			const after = await paste.process( file, null );
			if ( turn !== latest ) {
				return;
			}
			show( after.blob );
			say( [ before, paste.t( 'tryAfter', details( after.type, after.width, after.height, after.blob.size ) ) ] );
		} catch ( error ) {
			if ( turn === latest ) {
				say( [ before, error.message ] );
			}
		}
	}

	paste.register( {
		name: 'try',
		// Asked before any other, nothing may be uploaded from this screen.
		priority: 1,
		claim( event, target ) {
			return paste.isTextField( target ) ? null : inspect;
		},
	} );

	// A paste without an image never reaches the adapter, so it is answered here.
	document.addEventListener( 'paste', ( event ) => {
		if ( ! paste.isTextField( event.target ) && ! paste.readClipboard( event ) ) {
			latest++;
			say( [ paste.t( 'tryNoImage' ) ] );
		}
	} );
}() );
