/**
 * Pasting in the block editor, the site editor and the widgets editor, and into the featured image panel.
 *
 * The image is uploaded by the editor's own mediaUpload, so it is attached to the post and processed like any other,
 * and it is inserted as soon as the server has it, at the place where the paste was made. Anything that is not an image
 * alone never gets here (see core.js): text, copied blocks and documents stay with the editor.
 */
( function () {
	'use strict';

	const Paste = window.JaksarPaste;
	const wp = window.wp;

	if ( ! Paste || ! wp || ! wp.data || ! wp.blocks || ! ( Paste.settings.block || Paste.settings.featured ) ) {
		return;
	}

	const settings = Paste.settings;
	const IMAGE = 'core/image';
	// Selected as a whole, these get the image inside and not next to them.
	const TAKES_INSIDE = [ 'core/gallery', 'core/post-content', 'core/widget-area' ];
	// The parts of the page where a paste is meant for the content.
	const EDITOR = '.interface-interface-skeleton, .block-editor, .block-editor-block-list__layout, .editor-styles-wrapper, ' +
		'.components-popover, .control-section-sidebar, #editor, #site-editor, #widgets-editor';
	// The places inside them that have a use of their own for a paste.
	const ELSEWHERE = '.media-modal, .components-modal__screen-overlay, .edit-post-meta-boxes-area, ' +
		'.edit-post-meta-boxes-main, .edit-post-layout__metaboxes, .editor-post-publish-panel, .mce-content-body, .mce-tinymce';
	const CANVAS = 'iframe[name="editor-canvas"], .block-editor-block-list__layout';
	// The featured image panel, before and since WordPress 7.
	const FEATURED = '.editor-post-featured-image, .editor-post-summary [data-field-id="featured_media"]';
	const SUMMARY = '.editor-post-card-panel, .editor-post-panel__row, .editor-post-summary, .edit-post-post-status';

	// Counts pastes and insertions, to tell which of two came first.
	let clock = 0;
	// Where a paste was made => { time, last block put there }.
	const placed = new Map();
	// Images are inserted in the order of the pastes, however long each upload takes.
	let line = Promise.resolve();

	function blockEditor() {
		return wp.data.select( 'core/block-editor' );
	}

	function blockActions() {
		return wp.data.dispatch( 'core/block-editor' );
	}

	// Which post is being edited, '' in the widgets editors.
	function currentPost() {
		const editor = wp.data.select( 'core/editor' );
		const id = editor && editor.getCurrentPostId && editor.getCurrentPostId();

		return id ? editor.getCurrentPostType() + ':' + id : '';
	}

	function plain( html ) {
		return new DOMParser().parseFromString( String( html ), 'text/html' ).body.textContent.trim();
	}

	function postTitle() {
		const editor = wp.data.select( 'core/editor' );

		// The name of a template or of a pattern says nothing about a picture.
		if ( ! currentPost() || /^wp_/.test( editor.getCurrentPostType() ) ) {
			return '';
		}

		return plain( editor.getEditedPostAttribute( 'title' ) || '' );
	}

	/* ---- Is the paste ours? -------------------------------------------------------------------------------------- */

	function isShown( selector ) {
		return Array.prototype.some.call( document.querySelectorAll( selector ), ( node ) => node.getClientRects().length > 0 );
	}

	// The texts of the editor that an image can be pasted into. Any other field keeps its paste.
	function isBlockText( target ) {
		if ( target.closest( '.editor-post-title__input' ) ) {
			return true;
		}
		const field = target.closest( 'input, textarea, select, [contenteditable]:not([contenteditable="false"])' );

		return !! field && ! field.matches( 'input, textarea, select' ) &&
			!! field.closest( '.editor-styles-wrapper, .block-editor-block-list__layout, .block-editor-writing-flow' );
	}

	function isEditorChrome( target ) {
		// With nothing focused the browser sends the paste to wherever the selection was left, for example an empty
		// container that the editor adds to body. Such a paste is a paste on body.
		return document.activeElement === document.body || target === document.body ||
			target === document.documentElement || !! target.closest( EDITOR );
	}

	function isForFeatured( target, typing ) {
		if ( ! currentPost() ) {
			return false;
		}
		if ( target.closest( FEATURED ) ) {
			return true;
		}
		// With the caret in a text, where the pointer rests does not matter.
		if ( typing ) {
			return false;
		}

		return Array.prototype.some.call( document.querySelectorAll( FEATURED ), ( control ) => {
			const panel = control.closest( '.components-panel__body' );
			// The image can share a panel with other settings of the post, then only the image itself counts.
			const area = panel && ! panel.querySelector( SUMMARY ) ? panel : control;

			return area.matches( ':hover' ) || area.contains( document.activeElement );
		} );
	}

	function isCodeEditor() {
		// The preference is remembered for screens without a post too, where it means nothing.
		if ( ! currentPost() ) {
			return false;
		}
		const editor = wp.data.select( 'core/editor' );
		const screen = editor.getEditorMode ? editor : wp.data.select( 'core/edit-post' );

		return !! ( screen && screen.getEditorMode && 'text' === screen.getEditorMode() );
	}

	// The site editor while it only shows the site, next to its navigation.
	function isPreview() {
		return !! blockEditor().getSettings().isPreviewMode ||
			null !== document.querySelector( '.edit-site-layout:not(.is-full-canvas) .edit-site-sidebar-navigation-screen' );
	}

	function claim( event, target, win ) {
		const selectors = blockEditor();
		const inCanvas = win !== window;

		if ( ! selectors || ! target || ( inCanvas && ! ( win.frameElement && 'editor-canvas' === win.frameElement.name ) ) ) {
			return null;
		}
		if ( isShown( '.media-modal, .components-modal__screen-overlay' ) || target.closest( ELSEWHERE ) ) {
			return null;
		}

		const typing = isBlockText( target );
		if ( ( ! typing && Paste.isTextField( target ) ) || ! selectors.getSettings().mediaUpload ) {
			return null;
		}

		if ( settings.featured && isForFeatured( target, typing ) ) {
			const post = currentPost();

			return ( files, clip ) => setFeatured( post, files, clip );
		}

		// With the featured image switched off, a paste into its panel is still not one for the content.
		if ( ! settings.block || target.closest( FEATURED ) || ! ( inCanvas || isEditorChrome( target ) ) || ! isShown( CANVAS ) || isCodeEditor() || isPreview() ) {
			return null;
		}

		const spot = takeSpot( target );

		return ( files, clip ) => paste( files, clip, ( images ) => place( spot, images ), 'inserted' );
	}

	/* ---- The place of the paste ---------------------------------------------------------------------------------- */

	function textOf( point ) {
		const attributes = point && point.clientId && point.attributeKey ? blockEditor().getBlockAttributes( point.clientId ) : null;

		return attributes && undefined !== attributes[ point.attributeKey ] ? String( attributes[ point.attributeKey ] ) : null;
	}

	function selectedBlock() {
		const selectors = blockEditor();
		const multi = selectors.getMultiSelectedBlockClientIds();

		return selectors.getSelectedBlockClientId() || multi[ multi.length - 1 ] || null;
	}

	// Whether the caret stands in a text that has nothing to do with the paste, the title for example.
	function typingElsewhere( anchor ) {
		let active = document.activeElement;
		if ( active && 'IFRAME' === active.nodeName && active.contentDocument ) {
			active = active.contentDocument.activeElement;
		}

		return !! active && Paste.isTextField( active ) && ! ( anchor && active.closest( '[data-block="' + anchor + '"]' ) );
	}

	// Taken inside the paste event: the window, the upload and the user can all move the selection afterwards.
	function takeSpot( target ) {
		const selectors = blockEditor();
		// The title is not a block, a picture pasted there goes to the top of the content.
		const inTitle = !! target.closest( '.editor-post-title__input' );
		const anchor = inTitle ? null : selectedBlock();
		const start = selectors.getSelectionStart();
		const spot = {
			time: ++clock,
			post: currentPost(),
			key: inTitle ? 'title' : anchor || 'end',
			inTitle,
			anchor,
			start,
			end: selectors.getSelectionEnd(),
			text: anchor ? textOf( start ) : null,
			previous: null,
			next: null,
			parents: [],
		};

		if ( anchor ) {
			const order = selectors.getBlockOrder( selectors.getBlockRootClientId( anchor ) || '' );
			const index = order.indexOf( anchor );
			spot.previous = order[ index - 1 ];
			spot.next = order[ index + 1 ];
			// Nearest first.
			spot.parents = selectors.getBlockParents( anchor ).slice().reverse();
		}

		return spot;
	}

	/* ---- Inserting ----------------------------------------------------------------------------------------------- */

	function exists( clientId ) {
		return !! clientId && !! blockEditor().getBlock( clientId );
	}

	function canInsert( blocks, root ) {
		return blocks.every( ( block ) => blockEditor().canInsertBlockType( block.name, root ) );
	}

	// The store drops what it refuses without a word, so it is asked first and checked afterwards.
	function insertAt( blocks, root, index, select ) {
		if ( ! canInsert( blocks, root ) ) {
			return false;
		}
		blockActions().insertBlocks( blocks, index, root, select );

		return exists( blocks[ 0 ].clientId );
	}

	function insideOf( blocks, clientId, select ) {
		return insertAt( blocks, clientId, blockEditor().getBlockOrder( clientId ).length, select );
	}

	// Next to a block, else inside it, else after the nearest parent that allows an image next to itself.
	function beside( blocks, clientId, offset, select ) {
		const selectors = blockEditor();
		const nextTo = ( id, step ) => {
			const root = selectors.getBlockRootClientId( id ) || '';

			return insertAt( blocks, root, selectors.getBlockOrder( root ).indexOf( id ) + step, select );
		};

		return nextTo( clientId, offset ) ||
			insideOf( blocks, clientId, select ) ||
			selectors.getBlockParents( clientId ).slice().reverse().some( ( parent ) => nextTo( parent, 1 ) );
	}

	function allBlocks( root ) {
		return blockEditor().getBlockOrder( root ).reduce( ( list, id ) => list.concat( id, allBlocks( id ) ), [] );
	}

	function blocksNamed( ids, name ) {
		return ids.filter( ( id ) => blockEditor().getBlockName( id ) === name );
	}

	// The end of the document. Where that is locked: the content of the post, a widget area, anything that takes it.
	function append( blocks, select ) {
		if ( insideOf( blocks, '', select ) ) {
			return true;
		}
		const all = allBlocks( '' );
		const widgets = wp.data.select( 'core/edit-widgets' );
		const areas = blocksNamed( all, 'core/widget-area' );
		if ( widgets && widgets.getIsWidgetAreaOpen ) {
			areas.sort( ( a, b ) => Number( widgets.getIsWidgetAreaOpen( b ) ) - Number( widgets.getIsWidgetAreaOpen( a ) ) );
		}

		return blocksNamed( all, 'core/post-content' ).concat( areas, all ).some( ( id ) => insideOf( blocks, id, select ) );
	}

	function atTop( blocks, select ) {
		return blocksNamed( allBlocks( '' ), 'core/post-content' ).concat( '' )
			.some( ( root ) => insertAt( blocks, root, 0, select ) );
	}

	// An image block that waits for its picture gets the first one.
	function fillPlaceholder( blocks, images, anchor, select ) {
		const selectors = blockEditor();
		const block = selectors.getBlock( anchor );
		const attributes = block.attributes;

		if ( block.name !== IMAGE || attributes.id || attributes.url || attributes.blob ||
			( selectors.getBlockEditingMode && 'disabled' === selectors.getBlockEditingMode( anchor ) ) ) {
			return false;
		}

		if ( blocks.length > 1 ) {
			// Replaced together with the others, so that one undo takes them all back.
			const all = [ wp.blocks.createBlock( IMAGE, Object.assign( {}, attributes, images[ 0 ].attributes ) ) ].concat( blocks.slice( 1 ) );
			const root = selectors.getBlockRootClientId( anchor ) || '';
			if ( canInsert( all, root ) ) {
				blockActions().replaceBlocks( anchor, all, all.length - 1, select ? 0 : null );
				if ( exists( all[ 0 ].clientId ) ) {
					blocks.splice( 0, blocks.length, ...all );
					return true;
				}
			}
		}

		blockActions().updateBlockAttributes( anchor, images[ 0 ].attributes );
		blocks[ 0 ] = block;
		if ( blocks.length > 1 ) {
			const rest = blocks.slice( 1 );
			if ( ! beside( rest, anchor, 1, select ) ) {
				append( rest, select );
			}
		}

		return true;
	}

	function replaceEmpty( blocks, anchor, select ) {
		const selectors = blockEditor();
		const root = selectors.getBlockRootClientId( anchor ) || '';

		if ( ! wp.blocks.isUnmodifiedDefaultBlock( selectors.getBlock( anchor ) ) || ! canInsert( blocks, root ) ||
			( selectors.canRemoveBlock && ! selectors.canRemoveBlock( anchor, root ) ) ) {
			return false;
		}
		blockActions().replaceBlocks( anchor, blocks, blocks.length - 1, select ? 0 : null );

		return exists( blocks[ 0 ].clientId );
	}

	// The blocks whose text the editor can split in two.
	function splits( name ) {
		return 'core/paragraph' === name || 'core/heading' === name || wp.blocks.hasBlockSupport( name, 'splitting', false );
	}

	// What the editor does with a pasted image when the caret is in a text: the text is split and the image goes between.
	// The action of the editor for this is missing or takes no blocks before WordPress 6.4, and always moves the focus.
	function split( blocks, spot, select ) {
		const selectors = blockEditor();
		const rich = wp.richText;
		const start = spot.start;
		const end = spot.end;

		if ( null === spot.text || start.clientId !== spot.anchor || end.clientId !== spot.anchor ||
			start.attributeKey !== end.attributeKey || undefined === start.offset || undefined === end.offset ) {
			return false;
		}

		const block = selectors.getBlock( spot.anchor );
		const root = selectors.getBlockRootClientId( spot.anchor ) || '';
		const metadata = block.attributes.metadata;

		if ( ! splits( block.name ) || ( metadata && metadata.bindings ) || block.innerBlocks.length || ! canInsert( blocks, root ) ||
			( selectors.canRemoveBlock && ! selectors.canRemoveBlock( spot.anchor, root ) ) ) {
			return false;
		}

		const value = rich.create( { html: spot.text } );
		const from = start.offset;
		const to = end.offset;
		// A caret at either end leaves the text whole, the image goes next to it.
		if ( from === to && ( from <= 0 || from >= value.text.length ) ) {
			return false;
		}

		const part = ( first, last, keepAnchor ) => {
			const attributes = Object.assign( {}, block.attributes );
			attributes[ start.attributeKey ] = rich.toHTMLString( { value: rich.slice( value, first, last ) } );
			// An HTML anchor is an id, only one of the two parts can have it.
			if ( ! keepAnchor ) {
				delete attributes.anchor;
			}

			return wp.blocks.createBlock( block.name, attributes );
		};
		const head = from > 0 ? [ part( 0, from, true ) ] : [];
		const tail = to < value.text.length ? [ part( to, value.text.length, ! head.length ) ] : [];
		blockActions().replaceBlocks( spot.anchor, head.concat( blocks, tail ), head.length + blocks.length - 1, select ? 0 : null );

		return exists( blocks[ 0 ].clientId );
	}

	// "untouched": the user has not moved on since the paste. "select": the focus may go to the image.
	function atAnchor( blocks, images, spot, untouched, select ) {
		const anchor = spot.anchor;

		if ( fillPlaceholder( blocks, images, anchor, select ) || replaceEmpty( blocks, anchor, select ) ) {
			return true;
		}
		if ( -1 !== TAKES_INSIDE.indexOf( blockEditor().getBlockName( anchor ) ) && insideOf( blocks, anchor, select ) ) {
			return true;
		}
		if ( untouched && split( blocks, spot, select ) ) {
			return true;
		}
		// A caret at the start of a text keeps that text below the image, also a text that is empty so far.
		const before = null !== spot.text && spot.start.clientId === anchor && 0 === spot.start.offset && 0 === spot.end.offset &&
			splits( blockEditor().getBlockName( anchor ) );

		return beside( blocks, anchor, before ? 0 : 1, select );
	}

	// The block of the paste is gone (deleted, or turned into another one): its neighbours show where it was.
	function nearby( blocks, spot, select ) {
		if ( exists( spot.previous ) ) {
			return beside( blocks, spot.previous, 1, select );
		}
		if ( exists( spot.next ) ) {
			return beside( blocks, spot.next, 0, select );
		}

		return spot.parents.some( ( id ) => exists( id ) && insideOf( blocks, id, select ) );
	}

	// Puts the images where the paste was made, or as near to that as the document still allows.
	function place( spot, images ) {
		// Another page was opened in the editor while the image was on its way.
		if ( spot.post !== currentPost() || ! wp.blocks.getBlockType( IMAGE ) ) {
			return false;
		}

		const blocks = images.map( ( image ) => wp.blocks.createBlock( IMAGE, image.attributes ) );
		// An earlier paste of the same place has been put there since this one was made: this one goes after it.
		const earlier = placed.get( spot.key );
		const follow = earlier && earlier.time > spot.time && exists( earlier.last ) ? earlier.last : null;
		const anchor = follow || spot.anchor;
		// The user may have gone on working during the upload. Then the caret is left where it is now.
		const current = selectedBlock();
		const untouched = ( current ? current === anchor : ! typingElsewhere( anchor ) ) &&
			( !! follow || null === spot.text || spot.text === textOf( spot.start ) );
		// The block can stay selected while the user writes in a field of the sidebar, which keeps the focus then.
		const select = untouched && ! typingElsewhere( anchor );

		let done;
		if ( follow ) {
			done = beside( blocks, follow, 1, select );
		} else if ( spot.inTitle ) {
			done = atTop( blocks, select );
		} else if ( exists( anchor ) ) {
			done = atAnchor( blocks, images, spot, untouched, select );
		} else {
			done = nearby( blocks, spot, select );
		}
		done = done || append( blocks, select );

		if ( done ) {
			placed.set( spot.key, { time: ++clock, last: blocks[ blocks.length - 1 ].clientId } );
			images.forEach( ( image, i ) => {
				const clientId = blocks[ i ].clientId;
				image.undo = () => {
					const attributes = blockEditor().getBlockAttributes( clientId );
					if ( ! attributes || attributes.id !== image.attributes.id ) {
						return;
					}
					// A placeholder that the user made stays, the others go.
					if ( clientId === spot.anchor ) {
						blockActions().updateBlockAttributes( clientId, { id: undefined, url: undefined, alt: '' } );
					} else {
						blockActions().removeBlock( clientId, false );
					}
				};
				image.clientId = clientId;
			} );
		}

		return done;
	}

	function setFeatured( post, files, clip ) {
		// A post has one featured image: the first one.
		return paste( files.slice( 0, 1 ), clip, ( images ) => {
			if ( post !== currentPost() ) {
				return false;
			}
			const editor = wp.data.select( 'core/editor' );
			const actions = wp.data.dispatch( 'core/editor' );
			const previous = editor.getEditedPostAttribute( 'featured_media' ) || 0;
			const id = images[ 0 ].attributes.id;

			actions.editPost( { featured_media: id } );
			images[ 0 ].undo = () => {
				if ( editor.getEditedPostAttribute( 'featured_media' ) === id ) {
					actions.editPost( { featured_media: previous } );
				}
			};

			return true;
		}, 'featuredSet' );
	}

	/* ---- Uploading ----------------------------------------------------------------------------------------------- */

	function attributesOf( media, item ) {
		const sizes = media.media_details && media.media_details.sizes;
		const wanted = sizes && sizes[ settings.insertSize ] && sizes[ settings.insertSize ].source_url;

		return {
			id: media.id,
			url: wanted || media.url,
			alt: item.alt || media.alt || '',
			sizeSlug: wanted ? settings.insertSize : 'full',
			linkDestination: 'none',
		};
	}

	// The browser-side processing of WordPress 7 makes the smaller sizes after the upload, the wanted one is used then.
	function refresh( image, attributes ) {
		const old = image.attributes;
		const block = image.clientId && blockEditor().getBlockAttributes( image.clientId );
		image.attributes = attributes;

		// A block that the user has changed in the meantime is left as it is.
		if ( block && block.id === old.id && block.url === old.url && block.sizeSlug === old.sizeSlug && attributes.url !== old.url ) {
			const actions = blockActions();
			// Part of the insertion, so it gets no undo step of its own.
			if ( actions.__unstableMarkNextChangeAsNotPersistent ) {
				actions.__unstableMarkNextChangeAsNotPersistent();
			}
			actions.updateBlockAttributes( image.clientId, { url: attributes.url, sizeSlug: attributes.sizeSlug } );
		}
	}

	// Resolves as soon as the image is on the server. WordPress 7 may go on working on it, and may still give up.
	function upload( mediaUpload, item ) {
		return new Promise( ( resolve, reject ) => {
			let image = null;
			// The editor first reports a temporary blob: address without an id.
			const uploaded = ( list ) => {
				const media = list && list[ 0 ];
				return media && media.id && media.url && 0 !== String( media.url ).indexOf( 'blob:' ) ? media : null;
			};
			const first = ( media ) => {
				image = { attributes: attributesOf( media, item ), clientId: null, undo: null, failed: false };
				resolve( image );
			};

			mediaUpload( {
				allowedTypes: [ 'image' ],
				filesList: [ item.file ],
				additionalData: Object.assign( {}, item.fields ),
				onFileChange( list ) {
					const media = uploaded( list );
					if ( media && ! image ) {
						first( media );
					}
				},
				// Called by the browser-side processing only, when everything is done.
				onSuccess( list ) {
					const media = uploaded( list );
					if ( media && image ) {
						refresh( image, attributesOf( media, item ) );
					} else if ( media ) {
						first( media );
					}
				},
				onError( reason ) {
					const message = plain( reason && reason.message ? reason.message : reason );
					if ( ! image ) {
						reject( new Error( message ) );
						return;
					}
					// The image was handed over already. Take it back, as the image block of the editor does.
					image.failed = true;
					if ( image.undo ) {
						image.undo();
					}
					Paste.toast( Paste.t( 'failed', message ), { type: 'error' } );
				},
			} );
		} );
	}

	// Upload one file after another (the library keeps the order of the clipboard), then let "finish" use them all.
	function deliver( items, mediaUpload, turn, finish, success ) {
		const toast = Paste.toast(
			items.length > 1 ? Paste.t( 'uploadingMany', items.length ) : Paste.t( 'uploading' ),
			{ type: 'busy' }
		);
		const images = [];
		let error = '';

		return items.reduce( ( chain, item ) => chain.then( () => upload( mediaUpload, item ).then(
			( image ) => {
				images.push( image );
			},
			( reason ) => {
				error = error || reason.message;
			}
		) ), Promise.resolve() ).then( turn ).then( () => {
			const ready = images.filter( ( image ) => ! image.failed );
			const done = ready.length > 0 && finish( ready );

			if ( done ) {
				// The way back for someone who turned the preview window off.
				const skipped = settings.dialog && Paste.skipDialog();
				toast.update( Paste.t( success ), {
					type: 'success',
					actions: skipped ? [ { label: Paste.t( 'showWindow' ), onClick: () => Paste.skipDialog( false ) } ] : [],
				} );
			} else if ( ready.length ) {
				toast.update( Paste.t( 'noPlace' ), {
					type: 'error',
					actions: [ { label: Paste.t( 'viewLibrary' ), href: Paste.config.libraryUrl } ],
				} );
			} else {
				toast.close();
			}
			if ( error ) {
				Paste.toast( Paste.t( 'failed', error ), { type: 'error' } );
			}
		} ).catch( ( reason ) => {
			toast.close();
			throw reason;
		} );
	}

	function paste( files, clip, finish, success ) {
		const mediaUpload = blockEditor().getSettings().mediaUpload;
		const earlier = line;
		// An upload that never answers must not hold back the later pastes for good.
		const turn = () => Promise.race( [ earlier, new Promise( ( resolve ) => setTimeout( resolve, 60000 ) ) ] );

		const work = Paste.prepare( files, { title: postTitle(), confirm: 'insert', alt: clip.alt } ).then(
			( items ) => items && Paste.guard( deliver( items, mediaUpload, turn, finish, success ) ),
			// prepare() has already said what is wrong.
			() => {}
		);
		line = Promise.all( [ earlier, work ] ).then( () => {}, () => {} );

		return work;
	}

	/* ---- Start --------------------------------------------------------------------------------------------------- */

	// The canvas is a frame with paste events of its own. It appears after this script has run, and the editor loads or
	// makes it anew (code editor, device preview, navigation in the site editor).
	function hookCanvas( node ) {
		if ( node && 'IFRAME' === node.nodeName && 'editor-canvas' === node.name && node.contentWindow ) {
			Paste.hookWindow( node.contentWindow );
		}
	}

	document.addEventListener( 'load', ( event ) => hookCanvas( event.target ), true );
	Array.prototype.forEach.call( document.querySelectorAll( 'iframe[name="editor-canvas"]' ), hookCanvas );
	Paste.hookWindow( window );

	Paste.register( { name: 'block', priority: 30, claim } );
}() );
