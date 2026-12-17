/**
 * Pasting on the screens of the Media Library: the media window, the grid, the list and "Add New Media File".
 *
 * Where a screen has its own plupload instance, the pasted file goes into it, so the progress, the tiles, the selection
 * and the browser-side processing of WordPress 7.2 work as they do for a dropped file. Nothing of the screen is needed
 * until an image is pasted: wp.media and window.uploader may appear after this script, or never.
 */
( function () {
	'use strict';

	const Paste = window.JaksarPaste;

	if ( ! Paste || ! Paste.settings.media ) {
		return;
	}

	// Native File => the POST fields that describe it.
	const fieldsByFile = new WeakMap();
	// Drop zone element => its wp.Uploader.
	const uploadersByDropzone = new WeakMap();
	const hookedUploaders = new WeakSet();
	// Pastes from the claim until they are uploaded or cancelled, and the reload that waits for them.
	let directPastes = 0;
	let directReload = null;
	let directFailed = false;

	// A media window does not expose its uploader, so each one is noted as core creates it.
	function watchUploaders() {
		const Uploader = window.wp && window.wp.Uploader;

		if ( ! Uploader || Uploader.prototype.jaksarPasteWatched ) {
			return;
		}
		Uploader.prototype.jaksarPasteWatched = true;

		// An empty method that core calls once for each instance, when plupload has started.
		const init = Uploader.prototype.init;
		Uploader.prototype.init = function () {
			init.apply( this, arguments );
			if ( this.dropzone && this.dropzone[ 0 ] ) {
				uploadersByDropzone.set( this.dropzone[ 0 ], this );
			}
		};
	}

	function isPlupload( up ) {
		return !! ( up && up.settings && typeof up.addFile === 'function' && typeof up.bind === 'function' );
	}

	// The media window in front, or null. A closed one can stay in the page, hidden.
	function openModal( target ) {
		const open = Array.prototype.filter.call( document.querySelectorAll( '.media-modal' ), function ( modal ) {
			return modal.getClientRects().length > 0;
		} );
		if ( ! open.length ) {
			return null;
		}

		const element = target && ( target.nodeType === 1 ? target : target.parentNode );
		const own = element && element.closest ? element.closest( '.media-modal' ) : null;

		return open.indexOf( own ) === -1 ? open[ open.length - 1 ] : own;
	}

	function modalUploader( modal ) {
		watchUploaders();

		// A media window is the drop zone of its uploader. The walk ends before body, which is the drop zone of the grid.
		for ( let element = modal; element && element !== document.body; element = element.parentNode ) {
			const known = uploadersByDropzone.get( element );
			if ( known ) {
				return isPlupload( known.uploader ) ? known.uploader : null;
			}
		}

		// A window built before the uploaders were watched: core keeps the newest frame here.
		const frame = window.wp && window.wp.media && window.wp.media.frame;
		const latest = frame && frame.uploader && frame.uploader.uploader;
		const zone = latest && latest.dropzone && latest.dropzone[ 0 ];

		return zone && zone !== document.body && zone.contains( modal ) && isPlupload( latest.uploader ) ? latest.uploader : null;
	}

	function gridUploader() {
		const frames = window.wp && window.wp.media && window.wp.media.frames;
		const browse = frames && frames.browse;
		// Frame => upload window => wp.Uploader => plupload. All missing when the site is out of upload space.
		const up = browse && browse.uploader && browse.uploader.uploader && browse.uploader.uploader.uploader;

		return isPlupload( up ) ? up : null;
	}

	function addNewUploader() {
		// Who switched to the plain browser uploader may have done so because plupload fails for them.
		if ( document.querySelector( '.media-upload-form.html-uploader' ) ) {
			return null;
		}

		return isPlupload( window.uploader ) ? window.uploader : null;
	}

	// The title of the post being written, '' on screens that have none.
	function postTitle() {
		const field = document.querySelector( 'input#title[name="post_title"]' );
		if ( field ) {
			return field.value.trim();
		}

		const data = window.wp && window.wp.data;
		const editor = data && data.select( 'core/editor' );
		if ( ! editor || ! editor.getEditedPostAttribute ) {
			return '';
		}

		// The title of a template ("Single Posts") says nothing about the picture.
		const type = editor.getCurrentPostType() || '';

		return type.indexOf( 'wp_' ) === 0 ? '' : String( editor.getEditedPostAttribute( 'title' ) || '' ).trim();
	}

	function prepare( files, clip, title ) {
		return Paste.prepare( files, { title: title, confirm: 'upload', alt: clip.alt } ).catch( function () {
			// prepare() has already told the user why.
			return null;
		} );
	}

	function busyText( count ) {
		return count > 1 ? Paste.t( 'uploadingMany', count ) : Paste.t( 'uploading' );
	}

	// One plupload instance sends the same parameters with every file, so ours are swapped in and out file by file.
	function setFields( up, file ) {
		const params = up.settings.multipart_params || ( up.settings.multipart_params = {} );

		Object.keys( params ).forEach( function ( key ) {
			if ( key.indexOf( 'jaksar_paste' ) === 0 ) {
				delete params[ key ];
			}
		} );
		Object.assign( params, fieldsByFile.get( file.getNative() ) );
	}

	function hookUploader( up ) {
		if ( hookedUploaders.has( up ) ) {
			return;
		}
		hookedUploaders.add( up );

		// The browser-side upload of WordPress 7.2 reads the parameters once, as the file is added. Its handler has
		// priority 100, ours has to run first.
		up.bind( 'FilesAdded', function ( uploader, files ) {
			setFields( uploader, files[ 0 ] );
		}, null, 200 );
		// Plupload itself reads them as each upload starts, which may be much later.
		up.bind( 'BeforeUpload', setFields );
	}

	// The way back for someone who turned the preview window off. The screen itself shows the progress.
	function offerWindow( count ) {
		if ( ! Paste.settings.dialog || ! Paste.skipDialog() ) {
			return;
		}

		const toast = Paste.toast( busyText( count ), {
			type: 'busy',
			// Short, so that it does not stay over the buttons of the media window.
			timeout: 5000,
			actions: [ {
				label: Paste.t( 'showWindow' ),
				onClick: function () {
					Paste.skipDialog( false );
					toast.close();
				},
			} ],
		} );
	}

	// What an adapter returns for a screen with its own uploader.
	function intoUploader( up, title ) {
		return function ( files, clip ) {
			return prepare( files, clip, title ).then( function ( items ) {
				if ( ! items ) {
					return;
				}
				hookUploader( up );
				// One call per file: each then gets its own FilesAdded, and with it its own fields.
				items.forEach( function ( item ) {
					fieldsByFile.set( item.file, item.fields );
					up.addFile( item.file );
				} );
				offerWindow( items.length );
			} );
		};
	}

	function libraryAction() {
		return { label: Paste.t( 'viewLibrary' ), href: Paste.config.libraryUrl };
	}

	// Resolves with whether every file arrived.
	function send( items, postId ) {
		const toast = Paste.toast( busyText( items.length ), { type: 'busy', timeout: 0 } );
		let sent = 0;
		let failure = null;

		// One after the other, and a failed file does not stop the rest.
		const upload = items.reduce( function ( previous, item ) {
			return previous.then( function () {
				return Paste.uploadAjax( item, postId ).then( function () {
					sent++;
				}, function ( error ) {
					failure = error;
				} );
			} );
		}, Promise.resolve() );

		return Paste.guard( upload ).then( function () {
			if ( failure ) {
				directFailed = true;
				toast.update( failure.message, { type: 'error', timeout: 0, actions: sent ? [ libraryAction() ] : [] } );
				return false;
			}

			toast.update( Paste.t( 'uploaded' ), { type: 'success', timeout: 8000, actions: [ libraryAction() ] } );
			return true;
		} );
	}

	// What an adapter returns for a screen without an uploader: an AJAX upload, then refresh() if given.
	function directly( postId, refresh ) {
		return function ( files, clip ) {
			// Only when a reload loses nothing: no paste still in the window or on its way, no message about a failed one.
			const settle = function () {
				directPastes--;
				if ( ! directPastes && directReload && ! directFailed ) {
					directReload();
				}
			};
			directPastes++;

			return prepare( files, clip, '' ).then( function ( items ) {
				return items && send( items, postId ).then( function ( arrived ) {
					if ( arrived ) {
						directReload = refresh;
					}
				} );
			} ).then( settle, function ( error ) {
				settle();
				throw error;
			} );
		};
	}

	Paste.register( {
		name: 'media-modal',
		priority: 10,
		claim: function ( event, target ) {
			const modal = openModal( target );
			// Alt text, title, caption, search and "Insert from URL" keep their paste.
			if ( ! modal || Paste.isTextField( target ) ) {
				return null;
			}

			const up = modalUploader( modal );

			return up ? intoUploader( up, postTitle() ) : null;
		},
	} );

	Paste.register( {
		name: 'media-grid',
		priority: 40,
		claim: function ( event, target ) {
			// The details of a file open in a window over the grid: a paste there is not an upload.
			if ( ! document.getElementById( 'wp-media-grid' ) || openModal( target ) || Paste.isTextField( target ) ) {
				return null;
			}

			const up = gridUploader();

			return up ? intoUploader( up, '' ) : directly( 0, function () {
				window.location.reload();
			} );
		},
	} );

	Paste.register( {
		name: 'media-new',
		priority: 50,
		claim: function ( event, target ) {
			if ( ! document.body.classList.contains( 'media-new-php' ) || openModal( target ) || Paste.isTextField( target ) ) {
				return null;
			}

			const up = addNewUploader();
			if ( up ) {
				return intoUploader( up, '' );
			}

			// media-new.php?post_id=N attaches to that post. No reload: it would empty the list of uploaded files.
			const parent = document.getElementById( 'post_id' );

			return directly( parent ? Number( parent.value ) || 0 : 0, null );
		},
	} );

	Paste.register( {
		name: 'media-list',
		priority: 60,
		claim: function ( event, target ) {
			if (
				! document.body.classList.contains( 'upload-php' ) ||
				! document.getElementById( 'posts-filter' ) ||
				openModal( target ) ||
				Paste.isTextField( target )
			) {
				return null;
			}

			return directly( 0, function () {
				// Not reload(): a search or a filter in the address could hide the new file.
				window.location.assign( Paste.config.libraryUrl + '?mode=list' );
			} );
		},
	} );

	watchUploaders();
	document.addEventListener( 'DOMContentLoaded', watchUploaders );
	Paste.hookWindow( window );
}() );
