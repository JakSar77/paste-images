/**
 * Pasting in the classic editor: TinyMCE, the Text tab and the featured image box.
 *
 * The upload takes a while and the user goes on writing, so the place of a paste is remembered when it happens. In
 * TinyMCE it is marked with a "bogus" element, which TinyMCE leaves out of saved content, autosave and undo steps. A
 * textarea gets no marker, it would be saved with the text; there the position is moved along with every edit.
 */
( function ( $ ) {
	'use strict';

	const Paste = window.JaksarPaste;

	if ( ! Paste ) {
		return;
	}

	// Positions in textareas of the pastes that are not finished yet, the oldest first.
	const textMarks = [];
	let markCount = 0;

	function postTitle() {
		const field = document.querySelector( 'input#title[name="post_title"]' );
		if ( field ) {
			return field.value.trim();
		}

		// A wp_editor() in a meta box of the block editor.
		const data = window.wp && window.wp.data;
		const editor = data && data.select( 'core/editor' );

		if ( ! editor || ! editor.getEditedPostAttribute ) {
			return '';
		}

		// The title of a template says nothing about the picture.
		const type = editor.getCurrentPostType() || '';

		return type.indexOf( 'wp_' ) === 0 ? '' : String( editor.getEditedPostAttribute( 'title' ) || '' ).trim();
	}

	function postId() {
		const field = document.getElementById( 'post_ID' );

		return field ? Number( field.value ) || 0 : 0;
	}

	// The way back for someone who turned the preview window off.
	function successActions() {
		if ( ! Paste.settings.dialog || ! Paste.skipDialog() ) {
			return [];
		}

		return [ {
			label: Paste.t( 'showWindow' ),
			onClick: function () {
				Paste.skipDialog( false );
			},
		} ];
	}

	async function upload( items, target ) {
		const toast = Paste.toast(
			items.length > 1 ? Paste.t( 'uploadingMany', items.length ) : Paste.t( 'uploading' ),
			{ type: 'busy', timeout: 0 }
		);
		const parent = postId();
		const uploaded = [];
		let failure = null;

		// One after the other, which keeps their order. A failed file does not stop the rest.
		for ( const item of items ) {
			try {
				uploaded.push( { attachment: await Paste.uploadAjax( item, parent ), item: item } );
			} catch ( error ) {
				failure = error;
			}
		}

		if ( ! uploaded.length ) {
			toast.update( failure.message, { type: 'error', timeout: 0 } );
			return;
		}

		let placed = false;
		try {
			placed = target.insert( uploaded );
		} catch ( error ) {
			window.console.error( error );
		}

		if ( placed ) {
			toast.update( Paste.t( target.message ), { type: 'success', actions: successActions() } );
		} else {
			toast.update( Paste.t( 'noPlace' ), {
				type: 'error',
				timeout: 0,
				actions: [ { label: Paste.t( 'viewLibrary' ), href: Paste.config.libraryUrl } ],
			} );
		}

		if ( failure ) {
			Paste.toast( failure.message, { type: 'error', timeout: 0 } );
		}
	}

	// A target has noted its place already. insert() fills it, release() forgets it and leaves no trace.
	async function run( files, clip, target ) {
		let items = null;
		try {
			items = await Paste.prepare( files, { title: postTitle(), confirm: 'insert', alt: clip.alt } );
		} catch ( error ) {
			// prepare() has already told the user why.
		}
		if ( items && items.length ) {
			await Paste.guard( upload( items, target ) );
		}
		target.release();
	}

	// The attributes WordPress gives an inserted image, in its order.
	function imageAttributes( uploaded ) {
		const attachment = uploaded.attachment;
		const sizes = attachment.sizes || {};
		// An image smaller than the chosen size has no such copy.
		const size = sizes[ Paste.settings.insertSize ] ? Paste.settings.insertSize : 'full';
		const picture = sizes[ size ] || attachment;
		const attributes = {
			class: 'alignnone size-' + size + ' wp-image-' + attachment.id,
			src: picture.url,
			alt: attachment.alt || uploaded.item.alt || '',
		};

		if ( picture.width && picture.height ) {
			attributes.width = picture.width;
			attributes.height = picture.height;
		}

		return attributes;
	}

	function imageMarkup( uploaded ) {
		return uploaded.map( function ( one ) {
			const attributes = imageAttributes( one );
			const pairs = Object.keys( attributes ).map( function ( name ) {
				return name + '="' + Paste.escapeHtml( String( attributes[ name ] ) ) + '"';
			} );

			return '<img ' + pairs.join( ' ' ) + ' />';
		} ).join( '\n\n' );
	}

	/* The Text tab. */

	function sameStart( a, b, limit ) {
		let length = 0;
		while ( length < limit && a[ length ] === b[ length ] ) {
			length++;
		}

		return length;
	}

	function sameEnd( a, b, limit ) {
		let length = 0;
		while ( length < limit && a[ a.length - 1 - length ] === b[ b.length - 1 - length ] ) {
			length++;
		}

		return length;
	}

	// Moves a mark by what has changed in the textarea since it was last looked at.
	function followEdits( mark ) {
		const before = mark.value;
		const now = mark.textarea.value;
		if ( before === now ) {
			return;
		}

		const max = Math.min( before.length, now.length );
		let head = sameStart( before, now, max );
		let tail = sameEnd( before, now, max - head );

		// With repeated letters there are several ways to read a change. Typing ends at the caret, which picks the right one.
		const caretTail = sameEnd( before, now, Math.min( max, now.length - mark.textarea.selectionEnd ) );
		const caretHead = sameStart( before, now, max - caretTail );
		if ( caretHead + caretTail >= head + tail ) {
			head = caretHead;
			tail = caretTail;
		}

		const oldEnd = before.length - tail;
		// Text typed right at the mark goes behind it, as it would behind an image pasted at once.
		const move = function ( position ) {
			if ( position <= head ) {
				return position;
			}

			return position >= oldEnd ? position + now.length - before.length : now.length - tail;
		};

		mark.start = move( mark.start );
		mark.end = move( mark.end );
		mark.value = now;
	}

	// own is the mark being filled, or null.
	function insertText( textarea, start, end, text, own ) {
		const waiting = textMarks.filter( function ( mark ) {
			return mark.textarea === textarea;
		} );
		waiting.forEach( followEdits );

		const caretStayed = textarea.selectionStart === start && textarea.selectionEnd === end;
		textarea.setRangeText( text, start, end, 'preserve' );
		if ( caretStayed ) {
			textarea.setSelectionRange( start + text.length, start + text.length );
		}

		waiting.forEach( function ( mark, index ) {
			if ( mark === own ) {
				return;
			}
			// A later paste at the same caret belongs behind this one.
			const behind = index > waiting.indexOf( own ) && mark.start === start;
			const move = function ( position ) {
				if ( behind ) {
					return start + text.length;
				}
				if ( position <= start ) {
					return position;
				}

				return position >= end ? position + text.length - ( end - start ) : start + text.length;
			};
			mark.start = move( mark.start );
			mark.end = move( mark.end );
			mark.value = textarea.value;
		} );

		// For autosave, the height of the editor and whoever else watches the field.
		textarea.dispatchEvent( new Event( 'input', { bubbles: true } ) );
		textarea.dispatchEvent( new Event( 'change', { bubbles: true } ) );
	}

	function textTarget( textarea, start, end, value ) {
		const mark = { textarea: textarea, start: start, end: end, value: value };
		const selected = value.slice( start, end );
		const follow = function () {
			followEdits( mark );
		};

		textarea.addEventListener( 'input', follow );
		textMarks.push( mark );

		return {
			message: 'inserted',
			insert: function ( uploaded ) {
				if ( ! textarea.isConnected ) {
					return false;
				}

				// The user has switched to the Visual tab meanwhile: the textarea is not what gets saved now.
				const editor = window.tinymce && textarea.id ? window.tinymce.get( textarea.id ) : null;
				if ( editor && ! editor.isHidden() ) {
					editor.undoManager.add();
					editor.undoManager.transact( function () {
						writeIntoEditor( editor, uploaded, null );
					} );
					editor.nodeChanged();
					return true;
				}

				followEdits( mark );
				// A selection is replaced, as by any paste, unless it has been written over meanwhile.
				const unchanged = textarea.value.slice( mark.start, mark.end ) === selected;
				insertText( textarea, mark.start, unchanged ? mark.end : mark.start, imageMarkup( uploaded ), mark );
				return true;
			},
			release: function () {
				textarea.removeEventListener( 'input', follow );
				const index = textMarks.indexOf( mark );
				if ( index !== -1 ) {
					textMarks.splice( index, 1 );
				}
			},
		};
	}

	/* TinyMCE. */

	// Captions and embeds, and the paragraph TinyMCE makes for a caret beside an embed, which is never saved.
	const LOCKED = '.mceTemp, dl.wp-caption, [contenteditable="false"], [data-mce-caret]';

	// Puts node where the range starts, or right behind what cannot take an image there.
	function insertAtStart( editor, range, node ) {
		const doc = editor.getDoc();
		const body = editor.getBody();
		let container = range.startContainer;
		let offset = range.startOffset;

		if ( ! body.contains( container ) ) {
			container = body;
			offset = body.childNodes.length;
		}

		// A selected embed: TinyMCE either selects the element as a whole, or a copy of it that it keeps off screen.
		const only = container.childNodes[ offset ];
		if ( range.endContainer === container && range.endOffset === offset + 1 && only && only.nodeType === 1 && only.matches( LOCKED ) ) {
			container = only;
			offset = 0;
		} else if ( editor.dom.getParent( container, '.mce-offscreen-selection' ) ) {
			container = body.querySelector( '[contenteditable="false"][data-mce-selected]' ) || body;
			offset = container === body ? body.childNodes.length : 0;
		}

		// A list or a table takes only items of its own, a caption or an embed no second image.
		let outer = null;
		if ( container !== body && /^(UL|OL|DL|TABLE|TBODY|THEAD|TFOOT|TR)$/.test( container.nodeName ) ) {
			outer = container.closest( 'ul, ol, dl, table' );
		}
		for ( let element = container; element !== body; element = element.parentNode ) {
			if ( element.nodeType === 1 && element.matches( LOCKED ) ) {
				outer = element;
			}
		}

		if ( outer || container === body ) {
			const paragraph = doc.createElement( 'p' );
			paragraph.appendChild( node );
			if ( outer ) {
				outer.parentNode.insertBefore( paragraph, outer.nextSibling );
			} else {
				body.insertBefore( paragraph, body.childNodes[ offset ] || null );
			}

			return { paragraph: paragraph, moved: !! outer };
		}

		const at = doc.createRange();
		at.setStart( container, offset );
		at.insertNode( node );

		return { paragraph: null, moved: false };
	}

	function caretBehind( doc, node ) {
		const range = doc.createRange();
		range.setStartAfter( node );
		range.collapse( true );

		return range;
	}

	// Whether the caret of the focused editor stands right behind the mark.
	function caretFollows( editor, spot ) {
		const range = editor.selection.getRng();
		const at = range.startContainer;
		const offset = range.startOffset;

		return editor.getDoc().hasFocus() && range.collapsed &&
			( ( at === spot.parentNode && at.childNodes[ offset - 1 ] === spot ) ||
			( at === spot.nextSibling && 3 === at.nodeType && ! at.data.slice( 0, offset ).replace( /\uFEFF/g, '' ) ) );
	}

	// WebKit sends a caret behind the mark to the end of the paragraph when the mark goes, so it is set again there.
	function removeMark( editor, spot, follow ) {
		const parent = spot.parentNode;
		const index = Array.prototype.indexOf.call( parent.childNodes, spot );
		spot.remove();

		if ( follow ) {
			const range = editor.getDoc().createRange();
			range.setStart( parent, index );
			range.collapse( true );
			editor.selection.setRng( range );
		}
	}

	// Puts the images in place of the mark. Without one (deleted, or lost when the tabs were switched) at the caret.
	// Only the DOM is changed, so the caret and the focus stay where the user has them by now.
	function writeIntoEditor( editor, uploaded, mark ) {
		const doc = editor.getDoc();
		let spot = mark;

		if ( ! spot ) {
			const caret = editor.selection.getRng().cloneRange();
			caret.collapse( false );
			spot = doc.createElement( 'span' );
			insertAtStart( editor, caret, spot );
			editor.selection.setRng( caretBehind( doc, spot ) );
		}
		const follow = caretFollows( editor, spot );

		uploaded.forEach( function ( one, index ) {
			const attributes = imageAttributes( one );
			const image = doc.createElement( 'img' );
			Object.keys( attributes ).forEach( function ( name ) {
				image.setAttribute( name, attributes[ name ] );
			} );
			image.setAttribute( 'data-mce-src', attributes.src );

			if ( index ) {
				spot.parentNode.insertBefore( doc.createTextNode( ' ' ), spot );
			}
			spot.parentNode.insertBefore( image, spot );
		} );
		removeMark( editor, spot, follow );
	}

	// What a range holds, without the note TinyMCE leaves on a selected element.
	function contentsOf( range ) {
		const box = range.startContainer.ownerDocument.createElement( 'div' );
		box.appendChild( range.cloneContents() );

		return box.innerHTML.replace( / data-mce-selected="[^"]*"/g, '' );
	}

	function editorTarget( editor ) {
		const doc = editor.getDoc();
		const id = 'jaksar-paste-' + ( ++markCount );

		// An empty canvas looks like a small box, the caret can stand in front of it or behind it, and nothing can be typed
		// into it. It must not be a void element such as <img>: TinyMCE 4 drops the content behind a bogus one.
		const mark = doc.createElement( 'canvas' );
		mark.id = id;
		mark.width = 16;
		mark.height = 16;
		mark.setAttribute( 'data-mce-bogus', 'all' );
		mark.setAttribute( 'style', 'width:1em;height:1em;vertical-align:text-bottom;border:1px dashed #2271b1;border-radius:3px;background:#e5f0fa;' );

		// A live range: it keeps pointing at the same content while nodes are added and removed.
		const origin = editor.selection.getRng().cloneRange();
		const place = insertAtStart( editor, origin, mark );
		const paragraph = place.paragraph;

		// Chromium takes a caret behind a canvas at the end of a block back in front of it, and what is typed meanwhile
		// would end up before the image. An invisible character behind the canvas holds the caret there. TinyMCE does not
		// save it, and it is deleted alone: what the user types goes into the same text node.
		const pad = doc.createTextNode( '\uFEFF' );
		mark.parentNode.insertBefore( pad, mark.nextSibling );
		const unpad = function () {
			const at = pad.data.indexOf( '\uFEFF' );
			if ( at > -1 ) {
				pad.deleteData( at, 1 );
			}
		};

		// A selection stays selected, and is replaced when the image arrives, if nothing has happened to it.
		let replaced = null;
		let selected = '';
		if ( ! origin.collapsed && ! place.moved ) {
			replaced = origin.cloneRange();
			replaced.setStartAfter( pad );
			selected = contentsOf( replaced );
			editor.selection.setRng( replaced.cloneRange() );
		} else {
			editor.selection.setRng( caretBehind( doc, mark ) );
		}

		const find = function () {
			return editor.getBody().querySelector( '#' + id );
		};

		return {
			message: 'inserted',
			insert: function ( uploaded ) {
				if ( editor.removed ) {
					return false;
				}

				// The Text tab is in front now. WordPress has put its caret where the one of the editor was.
				if ( editor.isHidden() ) {
					const textarea = document.getElementById( editor.id );
					if ( ! textarea ) {
						return false;
					}
					insertText( textarea, textarea.selectionEnd, textarea.selectionEnd, imageMarkup( uploaded ), null );
					return true;
				}

				// What was typed meanwhile is an undo step of its own.
				editor.undoManager.add();
				editor.undoManager.transact( function () {
					const spot = find();
					if ( spot && replaced && contentsOf( replaced ) === selected ) {
						const last = editor.dom.getParent( replaced.endContainer, 'p, h1, h2, h3, h4, h5, h6, li, pre' );
						replaced.deleteContents();
						// Selecting everything ends in a block that would stay behind empty.
						if ( last && ! last.contains( spot ) && editor.dom.isEmpty( last ) ) {
							last.remove();
						}
					}
					writeIntoEditor( editor, uploaded, spot );
					unpad();
				} );
				editor.nodeChanged();
				return true;
			},
			release: function () {
				const spot = editor.removed ? null : find();
				if ( ! spot ) {
					return;
				}

				const caretInside = paragraph && paragraph.contains( editor.selection.getRng().startContainer );
				removeMark( editor, spot, caretFollows( editor, spot ) );
				unpad();

				// A paragraph made for the mark only goes with it.
				if ( paragraph && ! paragraph.textContent.replace( /\uFEFF/g, '' ) && ! paragraph.querySelector( 'img, canvas' ) ) {
					paragraph.remove();
					if ( caretInside && ! editor.isHidden() ) {
						editor.selection.setRng( origin );
					}
				}
			},
		};
	}

	function onEditorPaste( editor, event ) {
		if ( event.isDefaultPrevented() || editor.readonly || ( Paste.dialog && Paste.dialog.isOpen() ) ) {
			return;
		}

		const clip = Paste.readClipboard( event );
		if ( ! clip ) {
			return;
		}

		// The paste plugin of TinyMCE runs next. It sees that the paste is taken and brings the caret back from its paste
		// bin, so the event must reach it: no stopImmediatePropagation().
		event.preventDefault();

		window.setTimeout( function () {
			if ( ! editor.removed ) {
				run( clip.files, clip, editorTarget( editor ) );
			}
		}, 0 );
	}

	function bind( editor ) {
		if ( ! editor || editor.jaksarPasteBound ) {
			return;
		}
		editor.jaksarPasteBound = true;

		// true: ahead of the paste plugin.
		editor.on( 'paste', function ( event ) {
			onEditorPaste( editor, event );
		}, true );
	}

	/* The featured image box. */

	// The number of the last paste onto the box, and of the last one whose image was set.
	let featuredPastes = 0;
	let featuredSet = 0;

	// Uploads can end in any order, an older paste must not take the place of a newer one.
	function featuredTarget() {
		const number = ++featuredPastes;

		return {
			message: 'featuredSet',
			insert: function ( uploaded ) {
				if ( number > featuredSet ) {
					featuredSet = number;
					// Redraws the box, as choosing in the media window does.
					window.wp.media.featuredImage.set( uploaded[ 0 ].attachment.id );
				}
				return true;
			},
			release: function () {},
		};
	}

	if ( Paste.settings.featured ) {
		Paste.register( {
			name: 'classic-featured',
			priority: 70,
			claim: function ( event, target ) {
				const box = document.getElementById( 'postimagediv' );
				const media = window.wp && window.wp.media;

				if ( ! box || ! media || ! media.featuredImage || ! media.view.settings.post || Paste.isTextField( target ) ) {
					return null;
				}
				// A click on the box does not focus it, so the pointer counts too.
				if ( ! box.contains( target ) && ! box.matches( ':hover' ) ) {
					return null;
				}

				return function ( files, clip ) {
					return run( files.slice( 0, 1 ), clip, featuredTarget() );
				};
			},
		} );
	}

	if ( Paste.settings.classic ) {
		Paste.register( {
			name: 'classic-text',
			priority: 20,
			claim: function ( event, target ) {
				if ( ! target || ! target.matches || ! target.matches( 'textarea.wp-editor-area' ) || target.readOnly || target.disabled ) {
					return null;
				}

				// The caret of this moment, not of the one when the upload is done.
				const start = target.selectionStart;
				const end = target.selectionEnd;
				const value = target.value;

				return function ( files, clip ) {
					return run( files, clip, textTarget( target, start, end, value ) );
				};
			},
		} );

		// TinyMCE may load before this script or after it, and editors can be created at any time.
		let watching = false;
		const watch = function () {
			const tinymce = window.tinymce;
			if ( ! tinymce ) {
				return;
			}
			Array.prototype.forEach.call( tinymce.editors, bind );

			if ( ! watching ) {
				watching = true;
				tinymce.on( 'AddEditor', function ( event ) {
					bind( event.editor );
				} );
			}
		};

		$( document ).on( 'tinymce-editor-setup', function ( event, editor ) {
			bind( editor );
		} );
		watch();
		$( watch );
	}
}( window.jQuery ) );
