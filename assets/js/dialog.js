/**
 * JakSar Paste Images: the window between a paste and the upload. Look, fix the name, mark something, press Enter.
 *
 * JaksarPaste.dialog.open( drafts, options ) resolves with one { name, alt, canvas } per draft, or with null when it
 * was cancelled. Every edit is a small record in image pixels that is applied to a canvas of the full image size; the
 * preview only scales that down. An image nobody edited gets no canvas, so its original bytes can be uploaded.
 */
( function () {
	'use strict';

	const paster = window.JaksarPaste;
	if ( ! paster ) {
		return;
	}

	// The preview needs no more pixels than a large screen shows.
	const PREVIEW_WIDTH = 1800;
	const PREVIEW_HEIGHT = 1400;
	// Screen pixels. A shorter drag is a click that slipped.
	const MIN_DRAG = 6;
	const INK = '#ef4444';
	const HALO = '#ffffff';
	const SVG_NS = 'http://www.w3.org/2000/svg';

	const ICONS = {
		crop: 'M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14',
		arrow: 'M5 19L19 5M9 5h10v10',
		box: 'M4 6h16v12H4z',
		blur: 'M3 3h6v6H3zM15 3h6v6h-6zM9 9h6v6H9zM3 15h6v6H3zM15 15h6v6h-6z',
		undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
		reset: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
		previous: 'M15 6l-6 6 6 6',
		next: 'M9 6l6 6-6 6',
		close: 'M6 6l12 12M18 6L6 18',
	};

	const TOOLS = { crop: 'toolCrop', arrow: 'toolArrow', box: 'toolBox', blur: 'toolBlur' };

	let session = null;
	// The key that is down inside the window, and the one that was down when the window closed.
	let held = '';
	let swallowed = '';

	const t = ( key, a, b ) => paster.t( key, a, b );

	/* ---- Elements ---------------------------------------------------- */

	function el( tag, className, text ) {
		const node = document.createElement( tag );
		if ( className ) {
			node.className = className;
		}
		if ( text !== undefined ) {
			node.textContent = text;
		}
		return node;
	}

	function icon( name ) {
		const svg = document.createElementNS( SVG_NS, 'svg' );
		svg.setAttribute( 'viewBox', '0 0 24 24' );
		svg.setAttribute( 'class', 'jsp-dialog__icon' + ( name === 'blur' ? ' is-solid' : '' ) );
		svg.setAttribute( 'aria-hidden', 'true' );
		svg.setAttribute( 'focusable', 'false' );
		const path = document.createElementNS( SVG_NS, 'path' );
		path.setAttribute( 'd', ICONS[ name ] );
		svg.appendChild( path );
		return svg;
	}

	function button( className, label, iconName ) {
		const node = el( 'button', 'jsp-dialog__btn ' + className );
		node.type = 'button';
		if ( iconName ) {
			node.appendChild( icon( iconName ) );
		}
		if ( label ) {
			node.appendChild( el( 'span', 'jsp-dialog__btn-label', label ) );
		}
		return node;
	}

	function iconButton( iconName, label, className ) {
		const node = button( 'jsp-dialog__icon-btn ' + ( className || '' ), '', iconName );
		node.setAttribute( 'aria-label', label );
		node.title = label;
		return node;
	}

	function field( id, label, help ) {
		const wrap = el( 'div', 'jsp-dialog__field' );
		const caption = el( 'label', 'jsp-dialog__label', label );
		const input = el( 'input', 'jsp-dialog__input' );
		caption.htmlFor = id;
		input.id = id;
		input.type = 'text';
		input.autocomplete = 'off';
		input.setAttribute( 'enterkeyhint', 'done' );
		wrap.append( caption, input );
		if ( help ) {
			const note = el( 'p', 'jsp-dialog__help', help );
			note.id = id + '-help';
			input.setAttribute( 'aria-describedby', note.id );
			wrap.appendChild( note );
		}
		return { wrap, input };
	}

	function build( confirmLabel ) {
		const ui = { tools: {} };
		ui.dialog = el( 'dialog', 'jsp-ui jsp-dialog' );
		ui.dialog.setAttribute( 'aria-labelledby', 'jsp-dialog-title' );

		const header = el( 'div', 'jsp-dialog__header' );
		const title = el( 'h2', 'jsp-dialog__title', t( 'dialogTitle' ) );
		title.id = 'jsp-dialog-title';
		ui.nav = el( 'div', 'jsp-dialog__nav' );
		ui.previous = iconButton( 'previous', t( 'previous' ) );
		ui.count = el( 'span', 'jsp-dialog__count' );
		ui.count.setAttribute( 'aria-live', 'polite' );
		ui.next = iconButton( 'next', t( 'next' ) );
		ui.nav.append( ui.previous, ui.count, ui.next );
		ui.close = iconButton( 'close', t( 'close' ), 'jsp-dialog__close' );
		header.append( title, ui.nav, ui.close );

		const body = el( 'div', 'jsp-dialog__body' );
		ui.toolbar = el( 'div', 'jsp-dialog__toolbar' );
		ui.toolbar.setAttribute( 'role', 'group' );
		ui.toolbar.setAttribute( 'aria-label', t( 'tools' ) );
		Object.keys( TOOLS ).forEach( ( name ) => {
			const tool = button( 'jsp-dialog__tool', t( TOOLS[ name ] ), name );
			tool.title = t( TOOLS[ name ] );
			tool.addEventListener( 'click', () => {
				session.tool = session.tool === name ? '' : name;
				update();
			} );
			ui.tools[ name ] = tool;
			ui.toolbar.appendChild( tool );
		} );
		const history = el( 'div', 'jsp-dialog__history' );
		ui.undo = button( 'jsp-dialog__tool', t( 'undo' ), 'undo' );
		ui.undo.title = t( 'undo' );
		ui.reset = button( 'jsp-dialog__tool', t( 'reset' ), 'reset' );
		ui.reset.title = t( 'reset' );
		history.append( ui.undo, ui.reset );
		ui.toolbar.appendChild( history );

		ui.note = el( 'p', 'jsp-dialog__note', t( 'noEdit' ) );

		const stage = el( 'div', 'jsp-dialog__stage' );
		ui.canvas = el( 'canvas', 'jsp-dialog__canvas' );
		ui.canvas.setAttribute( 'role', 'img' );
		ui.canvas.setAttribute( 'aria-label', t( 'canvasLabel' ) );
		stage.appendChild( ui.canvas );

		ui.info = el( 'p', 'jsp-dialog__info' );

		const fields = el( 'div', 'jsp-dialog__fields' );
		const name = field( 'jsp-dialog-name', t( 'name' ) );
		const alt = field( 'jsp-dialog-alt', t( 'alt' ), t( 'altHelp' ) );
		ui.name = name.input;
		ui.name.spellcheck = false;
		ui.alt = alt.input;
		fields.append( name.wrap, alt.wrap );

		body.append( ui.toolbar, ui.note, stage, ui.info, fields );

		const footer = el( 'div', 'jsp-dialog__footer' );
		const skip = el( 'label', 'jsp-dialog__skip' );
		ui.skip = el( 'input', 'jsp-dialog__checkbox' );
		ui.skip.type = 'checkbox';
		skip.append( ui.skip, el( 'span', '', t( 'skipNext' ) ) );
		const actions = el( 'div', 'jsp-dialog__actions' );
		ui.cancel = button( 'jsp-dialog__cancel', t( 'cancel' ) );
		ui.confirm = button( 'jsp-dialog__confirm', confirmLabel );
		actions.append( ui.cancel, ui.confirm );
		footer.append( skip, el( 'span', 'jsp-dialog__hint', t( 'keyHint' ) ), actions );

		ui.dialog.append( header, body, footer );
		wire( ui );

		return ui;
	}

	function wire( ui ) {
		const dialog = ui.dialog;
		const stop = ( event ) => event.stopPropagation();

		ui.close.addEventListener( 'click', () => close( null ) );
		ui.cancel.addEventListener( 'click', () => close( null ) );
		ui.confirm.addEventListener( 'click', accept );
		ui.previous.addEventListener( 'click', () => show( session.index - 1 ) );
		ui.next.addEventListener( 'click', () => show( session.index + 1 ) );
		ui.undo.addEventListener( 'click', undo );
		ui.reset.addEventListener( 'click', reset );
		ui.name.addEventListener( 'input', () => {
			current().name = ui.name.value;
		} );
		ui.alt.addEventListener( 'input', () => {
			current().alt = ui.alt.value;
		} );

		// A mouse click on a tool or an arrow leaves the focus where it was, so that Enter still confirms.
		[ ui.toolbar, ui.nav ].forEach( ( group ) => {
			group.addEventListener( 'mousedown', ( event ) => event.preventDefault() );
		} );

		ui.canvas.addEventListener( 'pointerdown', startDrag );
		ui.canvas.addEventListener( 'pointermove', moveDrag );
		ui.canvas.addEventListener( 'pointerup', finishDrag );
		ui.canvas.addEventListener( 'pointercancel', abortDrag );
		ui.canvas.addEventListener( 'lostpointercapture', abortDrag );
		ui.canvas.addEventListener( 'contextmenu', ( event ) => {
			// A long press on a touch screen must not open a menu in the middle of a drag.
			if ( session && session.drag ) {
				event.preventDefault();
			}
		} );

		// Esc is handled with the other keys; this is for the other ways a browser closes a dialog.
		dialog.addEventListener( 'cancel', ( event ) => {
			event.preventDefault();
			close( null );
		} );
		dialog.addEventListener( 'close', () => {
			if ( session && session.ui.dialog === dialog ) {
				close( null );
			}
		} );

		// The page has document wide handlers for focus, clicks and dropped files. None of them is meant for this window.
		[ 'click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'focusin', 'focusout', 'input', 'change' ].forEach( ( type ) => {
			dialog.addEventListener( type, stop );
		} );
		[ 'touchstart', 'touchend' ].forEach( ( type ) => {
			dialog.addEventListener( type, stop, { passive: true } );
		} );
		[ 'dragenter', 'dragover', 'dragleave', 'drop' ].forEach( ( type ) => {
			dialog.addEventListener( type, ( event ) => {
				event.stopPropagation();
				// A file dropped here would otherwise replace the page with that file.
				if ( event.dataTransfer && Array.from( event.dataTransfer.types ).indexOf( 'Files' ) !== -1 ) {
					event.preventDefault();
				}
			} );
		} );
	}

	/* ---- Image operations -------------------------------------------- */

	function makeCanvas( width, height ) {
		const canvas = document.createElement( 'canvas' );
		canvas.width = width;
		canvas.height = height;
		return canvas;
	}

	// The pixels of a full size canvas are read back by the blur, a canvas in main memory does that without a copy.
	function contextOf( canvas ) {
		return canvas.getContext( '2d', { willReadFrequently: true } );
	}

	/**
	 * A canvas over the size limit of the browser accepts every call and stays empty. Returns null then, so that a blank
	 * picture is never uploaded. Call it on an empty canvas only.
	 */
	function usable( canvas ) {
		const context = contextOf( canvas );
		if ( ! context ) {
			return null;
		}
		const x = canvas.width - 1;
		const y = canvas.height - 1;
		context.fillRect( x, y, 1, 1 );
		if ( ! context.getImageData( x, y, 1, 1 ).data[ 3 ] ) {
			return null;
		}
		context.clearRect( x, y, 1, 1 );
		return canvas;
	}

	function compose( draft, ops ) {
		try {
			let canvas = usable( makeCanvas( draft.width, draft.height ) );
			if ( ! canvas ) {
				return null;
			}
			contextOf( canvas ).drawImage( draft.image, 0, 0, draft.width, draft.height );
			ops.forEach( ( op ) => {
				canvas = applyOperation( canvas, op );
			} );
			return canvas;
		} catch ( error ) {
			return null;
		}
	}

	/** Draws into the canvas and returns it; a crop returns a new, smaller one. */
	function applyOperation( canvas, op ) {
		if ( op.type === 'crop' ) {
			const cropped = makeCanvas( op.w, op.h );
			contextOf( cropped ).drawImage( canvas, op.x, op.y, op.w, op.h, 0, 0, op.w, op.h );
			return cropped;
		}
		const context = contextOf( canvas );
		if ( op.type === 'arrow' ) {
			drawArrow( context, op );
		} else if ( op.type === 'box' ) {
			drawBox( context, op, op );
		} else {
			pixelate( context, op, op.block );
		}
		return canvas;
	}

	function drawArrow( context, shape ) {
		const dx = shape.x1 - shape.x0;
		const dy = shape.y1 - shape.y0;
		const length = Math.sqrt( dx * dx + dy * dy );
		if ( ! length ) {
			return;
		}
		const head = Math.min( shape.line * 4.5, length * 0.6 );
		const neck = length - head;
		const halo = haloWidth( shape.line );
		const shaft = () => {
			context.beginPath();
			context.moveTo( 0, 0 );
			context.lineTo( neck + 1, 0 );
		};
		const tip = () => {
			context.beginPath();
			context.moveTo( length, 0 );
			context.lineTo( neck, head * 0.55 );
			context.lineTo( neck, -head * 0.55 );
			context.closePath();
		};

		context.save();
		context.translate( shape.x0, shape.y0 );
		context.rotate( Math.atan2( dy, dx ) );
		context.lineCap = 'round';
		context.lineJoin = 'round';

		// The white edge keeps the arrow visible on red and on dark pictures.
		context.strokeStyle = HALO;
		context.lineWidth = shape.line + halo * 2;
		shaft();
		context.stroke();
		context.lineWidth = halo * 2;
		tip();
		context.stroke();

		context.strokeStyle = INK;
		context.fillStyle = INK;
		context.lineWidth = shape.line;
		shaft();
		context.stroke();
		tip();
		context.fill();
		context.restore();
	}

	function drawBox( context, rect, style ) {
		context.save();
		context.lineJoin = 'round';
		context.strokeStyle = HALO;
		context.lineWidth = style.line + haloWidth( style.line ) * 2;
		context.strokeRect( rect.x, rect.y, rect.w, rect.h );
		context.strokeStyle = INK;
		context.lineWidth = style.line;
		context.strokeRect( rect.x, rect.y, rect.w, rect.h );
		context.restore();
	}

	/**
	 * Replaces the area with flat blocks. The blocks are large compared to text, and each gets a little noise so that
	 * their colours cannot be matched against rendered characters to read the text back.
	 */
	function pixelate( context, rect, block ) {
		const image = context.getImageData( rect.x, rect.y, rect.w, rect.h );
		const data = image.data;
		const columns = Math.max( 1, Math.round( rect.w / block ) );
		const rows = Math.max( 1, Math.round( rect.h / block ) );

		for ( let row = 0; row < rows; row++ ) {
			const top = Math.floor( row * rect.h / rows );
			const bottom = Math.floor( ( row + 1 ) * rect.h / rows );
			for ( let column = 0; column < columns; column++ ) {
				const left = Math.floor( column * rect.w / columns );
				const right = Math.floor( ( column + 1 ) * rect.w / columns );
				let red = 0;
				let green = 0;
				let blue = 0;
				let alpha = 0;
				for ( let y = top; y < bottom; y++ ) {
					for ( let i = ( y * rect.w + left ) * 4, end = ( y * rect.w + right ) * 4; i < end; i += 4 ) {
						red += data[ i ] * data[ i + 3 ];
						green += data[ i + 1 ] * data[ i + 3 ];
						blue += data[ i + 2 ] * data[ i + 3 ];
						alpha += data[ i + 3 ];
					}
				}
				const noise = Math.random() * 16 - 8;
				const color = [
					alpha ? red / alpha + noise : 0,
					alpha ? green / alpha + noise : 0,
					alpha ? blue / alpha + noise : 0,
					alpha / ( ( bottom - top ) * ( right - left ) ),
				];
				for ( let y = top; y < bottom; y++ ) {
					for ( let i = ( y * rect.w + left ) * 4, end = ( y * rect.w + right ) * 4; i < end; i += 4 ) {
						data[ i ] = color[ 0 ];
						data[ i + 1 ] = color[ 1 ];
						data[ i + 2 ] = color[ 2 ];
						data[ i + 3 ] = color[ 3 ];
					}
				}
			}
		}
		context.putImageData( image, rect.x, rect.y );
	}

	function haloWidth( line ) {
		return Math.max( 1, Math.round( line / 3 ) );
	}

	function lineWidth( size ) {
		return Math.max( 3, Math.round( Math.sqrt( size.width * size.height ) / 200 ) );
	}

	function blockSize( rect, size ) {
		const base = Math.max( 16, Math.round( Math.sqrt( size.width * size.height ) / 60 ) );
		// A tall selection is probably large text, which needs larger blocks.
		return Math.min( base * 2, Math.max( base, Math.round( Math.min( rect.w, rect.h ) / 3 ) ) );
	}

	/** The dragged rectangle in whole image pixels. */
	function rectOf( drag, size ) {
		const x = Math.floor( Math.min( drag.x0, drag.x1 ) );
		const y = Math.floor( Math.min( drag.y0, drag.y1 ) );
		return {
			x,
			y,
			w: Math.min( size.width, Math.ceil( Math.max( drag.x0, drag.x1 ) ) ) - x,
			h: Math.min( size.height, Math.ceil( Math.max( drag.y0, drag.y1 ) ) ) - y,
		};
	}

	/* ---- Preview ----------------------------------------------------- */

	function current() {
		return session.items[ session.index ];
	}

	function render() {
		const item = current();
		const source = item.canvas || item.draft.image;
		const width = item.canvas ? item.canvas.width : item.draft.width;
		const height = item.canvas ? item.canvas.height : item.draft.height;
		const canvas = session.ui.canvas;
		const fit = Math.min( 1, PREVIEW_WIDTH / width, PREVIEW_HEIGHT / height );
		const w = Math.max( 1, Math.round( width * fit ) );
		const h = Math.max( 1, Math.round( height * fit ) );

		if ( canvas.width !== w || canvas.height !== h ) {
			canvas.width = w;
			canvas.height = h;
		}
		session.size = { width, height };

		const context = canvas.getContext( '2d' );
		context.setTransform( 1, 0, 0, 1, 0, 0 );
		context.clearRect( 0, 0, w, h );
		context.setTransform( w / width, 0, 0, h / height, 0, 0 );
		context.imageSmoothingQuality = 'high';
		context.drawImage( source, 0, 0, width, height );

		if ( session.drag ) {
			drawPending( context, session.drag, session.size );
		}
	}

	/** The shape under the pointer, not yet applied. Drawn in image coordinates over the scaled preview. */
	function drawPending( context, drag, size ) {
		if ( drag.tool === 'arrow' ) {
			drawArrow( context, drag );
			return;
		}
		const rect = rectOf( drag, size );
		if ( rect.w < 1 || rect.h < 1 ) {
			return;
		}
		if ( drag.tool === 'box' ) {
			drawBox( context, rect, drag );
			return;
		}

		const canvas = context.canvas;
		const scale = canvas.width / size.width;

		if ( drag.tool === 'blur' ) {
			const block = blockSize( rect, size );
			const small = makeCanvas( Math.max( 1, Math.round( rect.w / block ) ), Math.max( 1, Math.round( rect.h / block ) ) );
			const smallContext = small.getContext( '2d' );
			smallContext.imageSmoothingQuality = 'high';
			smallContext.drawImage(
				canvas,
				rect.x * scale, rect.y * scale, Math.max( 1, rect.w * scale ), Math.max( 1, rect.h * scale ),
				0, 0, small.width, small.height
			);
			context.imageSmoothingEnabled = false;
			context.drawImage( small, rect.x, rect.y, rect.w, rect.h );
			context.imageSmoothingEnabled = true;
		} else {
			context.fillStyle = 'rgba(15, 23, 42, .6)';
			context.beginPath();
			context.rect( 0, 0, size.width, size.height );
			context.rect( rect.x, rect.y, rect.w, rect.h );
			context.fill( 'evenodd' );
		}

		context.save();
		context.lineWidth = 2 / scale;
		context.strokeStyle = '#0f172a';
		context.strokeRect( rect.x, rect.y, rect.w, rect.h );
		context.setLineDash( [ 6 / scale, 4 / scale ] );
		context.strokeStyle = '#ffffff';
		context.strokeRect( rect.x, rect.y, rect.w, rect.h );
		context.restore();
	}

	function dimensions( width, height ) {
		return width + ' × ' + height + ' px';
	}

	/** Pixel size of the image, and the size it gets from the width limit of the settings. */
	function updateInfo() {
		const item = current();
		const size = session.size;
		if ( session.drag && session.drag.tool === 'crop' ) {
			const rect = rectOf( session.drag, size );
			session.ui.info.textContent = dimensions( rect.w, rect.h );
			return;
		}
		let text = dimensions( size.width, size.height );
		const max = Number( paster.settings && paster.settings.maxWidth ) || 0;
		if ( item.draft.editable && max > 0 && size.width > max ) {
			text += ' → ' + dimensions( max, Math.max( 1, Math.round( size.height * max / size.width ) ) );
		}
		if ( ! item.ops.length && item.draft.size > 0 ) {
			text += ' · ' + paster.formatBytes( item.draft.size );
		}
		session.ui.info.textContent = text;
	}

	function update() {
		const ui = session.ui;
		const item = current();
		const count = session.items.length;

		ui.nav.hidden = count < 2;
		ui.count.textContent = t( 'dialogCount', session.index + 1, count );
		ui.previous.disabled = session.index === 0;
		ui.next.disabled = session.index === count - 1;

		ui.toolbar.hidden = ! item.editable;
		ui.note.hidden = !! item.draft.editable;
		Object.keys( ui.tools ).forEach( ( name ) => {
			ui.tools[ name ].setAttribute( 'aria-pressed', String( session.tool === name ) );
		} );
		ui.undo.disabled = ! item.ops.length;
		ui.reset.disabled = ! item.ops.length;
		ui.canvas.classList.toggle( 'is-drawing', item.editable && !! session.tool );

		updateInfo();

		// A button that has just been disabled would drop the focus to the page.
		const active = document.activeElement;
		if ( active && active.disabled && ui.dialog.contains( active ) ) {
			if ( active === ui.previous ) {
				ui.next.focus();
			} else if ( active === ui.next ) {
				ui.previous.focus();
			} else {
				ui.confirm.focus();
			}
		}
	}

	function show( index ) {
		if ( index < 0 || index >= session.items.length ) {
			return;
		}
		session.drag = null;
		session.index = index;
		session.ui.name.value = current().name;
		session.ui.alt.value = current().alt;
		render();
		update();
	}

	/* ---- Editing ----------------------------------------------------- */

	function pointAt( event ) {
		const box = session.ui.canvas.getBoundingClientRect();
		const size = session.size;
		return {
			x: Math.min( size.width, Math.max( 0, ( event.clientX - box.left ) / box.width * size.width ) ),
			y: Math.min( size.height, Math.max( 0, ( event.clientY - box.top ) / box.height * size.height ) ),
		};
	}

	function startDrag( event ) {
		if ( ! session || session.drag || ! session.tool || ! current().editable || event.button !== 0 || ! event.isPrimary ) {
			return;
		}
		event.preventDefault();
		const point = pointAt( event );
		session.drag = {
			id: event.pointerId,
			tool: session.tool,
			x0: point.x,
			y0: point.y,
			x1: point.x,
			y1: point.y,
			line: lineWidth( session.size ),
			startX: event.clientX,
			startY: event.clientY,
		};
		try {
			session.ui.canvas.setPointerCapture( event.pointerId );
		} catch ( error ) {
			// The pointer is already gone; pointerup or pointercancel ends the drag.
		}
	}

	function follow( event ) {
		if ( ! session || ! session.drag || session.drag.id !== event.pointerId ) {
			return false;
		}
		const point = pointAt( event );
		session.drag.x1 = point.x;
		session.drag.y1 = point.y;
		return true;
	}

	function moveDrag( event ) {
		if ( follow( event ) && ! session.frame ) {
			session.frame = window.requestAnimationFrame( () => {
				session.frame = 0;
				render();
				updateInfo();
			} );
		}
	}

	function finishDrag( event ) {
		if ( ! follow( event ) ) {
			return;
		}
		const drag = session.drag;
		session.drag = null;
		const drawn = Math.hypot( event.clientX - drag.startX, event.clientY - drag.startY ) >= MIN_DRAG;
		if ( drawn ) {
			addOperation( drag );
		}
		render();
		update();
		// After drawing, Ctrl+Z has to undo the drawing and not the typing in a text field, and Enter has to confirm
		// and not press the tool button again.
		if ( drawn || session.ui.toolbar.contains( document.activeElement ) ) {
			session.ui.confirm.focus( { preventScroll: true } );
		}
	}

	function abortDrag( event ) {
		if ( session && session.drag && session.drag.id === event.pointerId ) {
			session.drag = null;
			render();
			updateInfo();
		}
	}

	function addOperation( drag ) {
		const item = current();
		const size = session.size;
		let op;

		if ( drag.tool === 'arrow' ) {
			op = { type: 'arrow', x0: drag.x0, y0: drag.y0, x1: drag.x1, y1: drag.y1, line: drag.line };
		} else {
			const rect = rectOf( drag, size );
			const smallest = drag.tool === 'crop' ? 8 : 2;
			if ( rect.w < smallest || rect.h < smallest ) {
				return;
			}
			if ( drag.tool === 'crop' && rect.w === size.width && rect.h === size.height ) {
				return;
			}
			op = { type: drag.tool, x: rect.x, y: rect.y, w: rect.w, h: rect.h, line: drag.line, block: blockSize( rect, size ) };
		}

		let canvas = item.canvas || compose( item.draft, [] );
		if ( canvas ) {
			try {
				canvas = applyOperation( canvas, op );
			} catch ( error ) {
				canvas = null;
			}
		}
		if ( ! canvas ) {
			// Too large for this browser to edit: the tools go away, unless there are edits that must stay undoable.
			item.editable = item.ops.length > 0;
			return;
		}
		item.canvas = canvas;
		item.ops.push( op );
		if ( op.type === 'crop' ) {
			// One crop is what people want; a second one by accident is not.
			session.tool = '';
		}
	}

	/** An edited image always has its canvas, so that confirming can never fall back to the unedited original. */
	function replay( ops ) {
		const item = current();
		const canvas = ops.length ? compose( item.draft, ops ) : null;
		if ( ops.length && ! canvas ) {
			return;
		}
		item.ops = ops;
		item.canvas = canvas;
		session.drag = null;
		render();
		update();
	}

	function undo() {
		if ( current().ops.length ) {
			replay( current().ops.slice( 0, -1 ) );
		}
	}

	function reset() {
		replay( [] );
	}

	/* ---- Keyboard and clipboard -------------------------------------- */

	function keyDown( event ) {
		if ( event.isComposing || event.keyCode === 229 ) {
			return;
		}
		const target = event.target;

		if ( event.key === 'Escape' ) {
			event.preventDefault();
			if ( session.drag ) {
				session.drag = null;
				render();
				updateInfo();
			} else if ( ! event.repeat ) {
				close( null );
			}
			return;
		}

		if ( event.key === 'Enter' ) {
			if ( event.repeat ) {
				event.preventDefault();
			} else if ( target.tagName !== 'BUTTON' || ! session.ui.dialog.contains( target ) ) {
				event.preventDefault();
				accept();
			}
			return;
		}

		if ( ( event.ctrlKey || event.metaKey ) && ! event.altKey ) {
			const key = event.key.toLowerCase();
			const typing = target === session.ui.name || target === session.ui.alt;
			if ( key === 's' || ( key === 'v' && event.repeat ) ) {
				// No "save page" window of the browser, and no second paste from the keys that are still down.
				event.preventDefault();
			} else if ( key === 'z' && ! event.shiftKey && ! typing ) {
				event.preventDefault();
				undo();
			}
		}
	}

	/**
	 * Listens on the window in the capture phase, ahead of the editor and the media window: while the dialog is open
	 * they must not see Esc, Delete, Backspace or the arrows. Typing and moving the focus still work, as those are
	 * default actions.
	 */
	function onKey( event ) {
		if ( session ) {
			event.stopImmediatePropagation();
			if ( event.type === 'keydown' ) {
				held = event.key;
				keyDown( event );
			} else if ( event.type === 'keyup' && event.key === held ) {
				held = '';
			}
			return;
		}

		// The key that closed the window is still down: its repeats and its release belong to the window too.
		if ( swallowed && event.key === swallowed ) {
			if ( event.type === 'keydown' && ! event.repeat ) {
				swallowed = '';
				return;
			}
			if ( event.type === 'keyup' ) {
				swallowed = '';
			}
			event.preventDefault();
			event.stopImmediatePropagation();
		}
	}

	function onClipboard( event ) {
		if ( session ) {
			event.stopImmediatePropagation();
			// A second Ctrl+V of the image would replace the selected name or alt text with nothing.
			if ( 'paste' === event.type && ! ( event.clipboardData && event.clipboardData.getData( 'text/plain' ) ) ) {
				event.preventDefault();
			}
		}
	}

	[ 'keydown', 'keypress', 'keyup' ].forEach( ( type ) => window.addEventListener( type, onKey, true ) );
	[ 'paste', 'copy', 'cut' ].forEach( ( type ) => window.addEventListener( type, onClipboard, true ) );

	/* ---- Opening and closing ----------------------------------------- */

	/** Where the focus is, followed into frames of the same origin (block editor canvas, TinyMCE). */
	function rememberFocus() {
		const path = [];
		let node = document.activeElement;
		while ( node ) {
			path.push( node );
			let inner = null;
			if ( node.tagName === 'IFRAME' ) {
				try {
					inner = node.contentDocument && node.contentDocument.activeElement;
				} catch ( error ) {
					inner = null;
				}
			}
			node = inner;
		}

		const target = path[ path.length - 1 ];
		let range = null;
		if ( target && target.isContentEditable ) {
			const selection = target.ownerDocument.getSelection();
			if ( selection && selection.rangeCount ) {
				range = selection.getRangeAt( 0 ).cloneRange();
			}
		}
		return { path, range };
	}

	function restoreFocus( saved ) {
		saved.path.forEach( ( node ) => {
			if ( node.isConnected && typeof node.focus === 'function' ) {
				// Chrome can leave a text field that already has the focus again without a caret when a modal window
				// closes over it: typing then does nothing. Focusing it anew brings the caret and the selection back.
				if ( node === node.ownerDocument.activeElement && /^(INPUT|TEXTAREA)$/.test( node.nodeName ) ) {
					node.blur();
				}
				node.focus( { preventScroll: true } );
			}
		} );
		if ( saved.range && saved.range.startContainer.isConnected ) {
			const selection = saved.range.startContainer.ownerDocument.getSelection();
			if ( selection ) {
				selection.removeAllRanges();
				selection.addRange( saved.range );
			}
		}
	}

	function close( result ) {
		const done = session;
		if ( ! done ) {
			return;
		}
		session = null;
		swallowed = held;
		held = '';
		window.cancelAnimationFrame( done.frame );
		if ( done.ui.dialog.open ) {
			done.ui.dialog.close();
		}
		done.ui.dialog.remove();
		restoreFocus( done.focus );
		done.resolve( result );
	}

	function accept() {
		if ( ! session ) {
			return;
		}
		const result = session.items.map( ( item ) => ( {
			// The extension is added after processing, a typed one would end up doubled.
			name: item.name.trim().replace( /\.(png|jpe?g|gif|webp|avif|bmp)$/i, '' ) || item.draft.name,
			alt: item.alt.trim(),
			canvas: item.canvas,
		} ) );
		if ( session.ui.skip.checked ) {
			paster.skipDialog( true );
		}
		close( result );
	}

	function untouched( draft ) {
		return { name: draft.name, alt: draft.alt || '', canvas: null };
	}

	function open( drafts, options ) {
		if ( session ) {
			// Two pastes in quick succession: the second one waits for the first.
			return session.promise.then( () => open( drafts, options ) );
		}
		const list = Array.from( drafts || [] );
		// A browser without <dialog> still uploads, just without the preview.
		if ( ! list.length || typeof window.HTMLDialogElement !== 'function' ) {
			return Promise.resolve( list.map( untouched ) );
		}

		const focus = rememberFocus();
		const ui = build( t( options && options.confirm === 'upload' ? 'upload' : 'insert' ) );
		let resolve;
		const promise = new Promise( ( done ) => {
			resolve = done;
		} );

		session = {
			ui,
			focus,
			promise,
			resolve,
			items: list.map( ( draft ) => ( {
				draft,
				name: draft.name || '',
				alt: draft.alt || '',
				editable: !! draft.editable,
				ops: [],
				canvas: null,
			} ) ),
			index: 0,
			tool: '',
			drag: null,
			size: null,
			frame: 0,
		};

		document.body.appendChild( ui.dialog );
		show( 0 );
		ui.dialog.showModal();

		// On a touch screen a focused text field would cover half of the window with the keyboard.
		if ( window.matchMedia( '(pointer: coarse)' ).matches ) {
			ui.confirm.focus();
		} else {
			ui.name.focus();
			ui.name.select();
		}

		return promise;
	}

	paster.dialog = {
		isOpen: () => session !== null,
		open,
	};
}() );
