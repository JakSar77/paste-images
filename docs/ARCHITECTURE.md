# JakSar Paste Images — architecture and JavaScript contract

Developer document, not shipped in the plugin ZIP.

## What the plugin does

Ctrl+V with an image in the clipboard uploads it to the Media Library and puts it where the user is working.
It must never change the pasting of text: it acts only when the clipboard holds image files and nothing else of value.

Before the upload, in the browser: a file name and alt text made from the post title, a maximum width, an optional
change of format, and (in a preview window) crop, arrow, box and blur.

## Files

| File | Holds | Depends on |
|---|---|---|
| `jaksar-paste-images.php`, `includes/` | bootstrap, settings, enqueue, upload hooks, settings page | — |
| `assets/js/core.js` | `window.JaksarPaste`: paste listener, clipboard reading, naming, image processing, AJAX upload, toasts | nothing |
| `assets/js/dialog.js` | `JaksarPaste.dialog`: the preview and edit window | core |
| `assets/css/ui.css` | dialog and toasts | — |
| `assets/js/media.js` | media window, library grid, Add New, library list | core, dialog |
| `assets/js/classic.js` | TinyMCE, text tab, classic featured image box | core, dialog, jquery |
| `assets/js/block.js` | block, site and widgets editors, featured image panel | core, dialog, wp-data, wp-blocks, wp-block-editor, wp-dom-ready, wp-notices, wp-rich-text |
| `assets/admin.js` | settings page: "Try it" zone, reset of the dialog choice | core, dialog |

JavaScript rules: plain ES2017 in an IIFE with `'use strict'`. No build step, no `?.`, `??`, object spread,
`Promise.prototype.finally`, `.flat()` or `.at()`. Tabs for indentation, WordPress spacing `fn( a )`.
Text is set with `textContent`, never `innerHTML` with data in it. Comments are English and explain why.

## Data from PHP: `window.jaksarPasteData`

Set by `includes/class-assets.php`. Read it there for the exact keys:
`asyncUploadUrl, ajaxUrl, mediaNonce, libraryUrl, maxUpload, mimes[], webpOk, settings{media, classic, block,
featured, dialog, maxWidth, format, quality, namePattern, altFromTitle, insertSize}, strings{}`.

## `window.JaksarPaste` (core.js)

```
JaksarPaste.config                      // window.jaksarPasteData
JaksarPaste.settings                    // config.settings
JaksarPaste.t( key, a, b )              // config.strings[key] with %s, %1$s, %2$s replaced; the key itself if unknown

JaksarPaste.register( adapter )         // adapter = { name, priority, claim( event, target, win ) }
                                        // claim() runs synchronously inside the paste event. It returns null when the
                                        // screen is not its business, else a function run( files, clip ) that does the work
                                        // (may return a Promise). Lower priority is asked first.
JaksarPaste.hookWindow( win )           // idempotent capture-phase 'paste' listener on a window (top or iframe)
JaksarPaste.readClipboard( event )      // null, or { files: File[], html: string, alt: string }. Synchronous.
JaksarPaste.isTextField( target )       // true for input, textarea, contenteditable (also from a text node)

JaksarPaste.prepare( files, options )   // Promise< Item[] | null >  (null = the user cancelled)
   // options: { title: string (post title, '' if none), confirm: 'insert' | 'upload', alt: string }
   // Item: { file: File,          final bytes and final name
   //         title: string, alt: string, width: number, height: number,
   //         saved: number,       original bytes minus final bytes, never negative
   //         fields: { jaksar_paste: '1', jaksar_paste_title, jaksar_paste_alt, jaksar_paste_saved } }  // all strings
   // Shows the dialog when settings.dialog is on and the user has not chosen to skip it.
   // Rejects, after showing an error toast, when no file can be used.

JaksarPaste.process( file, edits )      // Promise<{ blob, type, width, height }> : resize and format by the settings.
                                        // edits may be null, or { canvas } from the dialog.

JaksarPaste.uploadAjax( item, postId )  // Promise< attachment data as wp_prepare_attachment_for_js() >
                                        // POST async-upload.php. postId 0 or missing: post_id is not sent.
                                        // Rejects with an Error whose message is ready to show.

JaksarPaste.toast( message, options )   // { update( message, options ), close() }
   // options: { type: 'busy' | 'success' | 'error', actions: [ { label, href, onClick } ], timeout: ms (0 = stays) }

JaksarPaste.guard( promise )            // warns before leaving the page until the promise settles; returns the promise
JaksarPaste.skipDialog( value )         // get, or set with a boolean; kept in localStorage 'jaksarPasteSkipDialog'
JaksarPaste.formatBytes( bytes )        // "412 KB"
JaksarPaste.escapeHtml( string )
```

### Adapter priorities

| priority | adapter | claims when |
|---|---|---|
| 10 | media window | a `.media-modal` is visible |
| 20 | classic text tab | target is `textarea.wp-editor-area` |
| 30 | block editor | block editor present, target in the canvas, on body or on block chrome, or in the featured image panel |
| 40 | library grid | `#wp-media-grid` |
| 50 | Add New | `media-new.php` |
| 60 | library list | `upload.php` list mode |
| 70 | classic featured image | target in or pointer over `#postimagediv` |

TinyMCE documents are not windows the core hooks: `classic.js` binds `editor.on( 'paste', …, true )` itself and uses
`readClipboard()`.

### The listener

For every hooked window, capture phase: ignore `event.defaultPrevented` and pastes while the dialog is open;
`readClipboard()`; ask the adapters in order; only when one returns a function call `preventDefault()` and
`stopImmediatePropagation()` and run it after the event. Otherwise leave the event alone.

A text field is left alone except: `textarea.wp-editor-area`, block editor rich text and the post title
(`.editor-post-title__input`). Each adapter applies this with `isTextField()`.

### readClipboard rules

* files from `clipboardData.files` and `.items`, without duplicates; all must be `image/(png|jpeg|gif|webp|avif|bmp)`;
* null when the clipboard has `rich-text` or `x-tinymce/html` (copy inside an editor);
* null when `text/html` is anything but a single `<img>` without text (Word, Docs, web selections stay text);
* null when there is no HTML but `text/rtf` and `text/plain` (a spreadsheet or office copy);
* `alt` is the alt attribute of that single `<img>`, else ''.

### Processing rules

* Unchanged image (no edits, not wider than maxWidth, no format change) uploads the original bytes.
* GIF, animated PNG (`acTL`) and animated WebP (`ANIM`) are never re-encoded; the dialog disables the tools.
* BMP is always re-encoded (WordPress refuses it): PNG, then the format rules apply.
* `maxWidth` 0 = keep. Only the width limits; height follows.
* `format`: `keep` = same type; `webp`, `jpeg` = that type (JPEG: an image with transparency stays PNG);
  `auto` = a PNG is tried as WebP (JPEG if the browser cannot write WebP and the image is opaque) and the result is
  used only when it is at least 10 % smaller than the PNG.
* WebP only when `config.webpOk`; `canvas.toBlob` silently returns PNG where WebP cannot be written, so trust
  `blob.type` and take the extension from it.
* No WebP above 16383 px on either side: Chrome would cut the image without an error.
* The result type must be in `config.mimes` and at most `config.maxUpload`.

### Naming

Pattern tokens `{title}` (post title), `{date}` (YYYY-MM-DD), `{time}` (HHMMSS). The base name is made ASCII:
NFD, accents removed, lower case, everything else to `-`, at most 60 characters. Empty result: `screenshot-{date}`.
A clipboard file that has a real name of its own (not `image.png`, `blob`, `unnamed`) keeps that name.
Several images in one paste get `-1`, `-2`, …. The attachment title is the readable form of the name (the post
title when the name came from it). A file name is asked for only once per page load (`-2`, `-3`, …): WordPress
can give two uploads of one name, running at the same time, the same file. Across tabs and users `class-uploads.php`
takes a MySQL lock (`GET_LOCK`) around the choice of the name and the move; SQLite has none. Alt is the `<img alt>` of the clipboard, else the post title when `altFromTitle`.

## Upload paths

| Screen | Path | Extra fields travel as |
|---|---|---|
| media window, grid, Add New | the screen's own plupload instance, `addFile()` (native tiles, progress, selection; 7.2 browser-side processing applies) | `multipart_params` set per file |
| classic editor, classic featured box, library list, Try nothing | `JaksarPaste.uploadAjax()` | POST fields |
| block editors | `getSettings().mediaUpload()` of `core/block-editor` | `additionalData` |

## The dialog

`JaksarPaste.dialog.isOpen()` and `JaksarPaste.dialog.open( drafts, options )`.

```
draft   = { image: HTMLImageElement (loaded), width, height, name: string (no extension), alt: string,
            editable: boolean, size: number (bytes in the clipboard) }
options = { confirm: 'insert' | 'upload' }
result  = Promise< null | [ { name, alt, canvas: HTMLCanvasElement | null (null = pixels unchanged) } ] >
```

A native `<dialog class="jsp-ui jsp-dialog">` with `showModal()`, appended to `document.body`, so it is above the
media window. Keys pressed inside it must not reach the page (the media window and the block editor listen).
Enter confirms (except on a button), Esc cancels, focus returns to where it was.

Tools: crop (drag a rectangle, applies on release), arrow, box, blur (pixelate a rectangle, strong enough that text
cannot be read back), undo, reset. Edits are applied to a canvas at full image resolution.
The "Insert straight away next time" checkbox calls `JaksarPaste.skipDialog( true )` on confirm.

## CSS classes (ui.css)

Everything under `.jsp-ui`. Dialog: `.jsp-dialog`, `.jsp-dialog__…`. Toasts: `.jsp-ui.jsp-toasts` container fixed
bottom right, above the media window (z-index 160000+), `.jsp-toast`, `.jsp-toast.is-busy|is-success|is-error`,
`.jsp-toast__text`, `.jsp-toast__action`, `.jsp-toast__close`. Colours of the family: accent `#2271b1`, `#4f8ff7`,
brand gradient `#1F2C5C → #2E7CF6 → #4F8FF7`, radius 14px.
