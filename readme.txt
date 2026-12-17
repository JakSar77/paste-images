=== JakSar Paste Images ===
Contributors: jaksar77
Donate link: https://jakubsarm.eu/
Tags: paste, clipboard, screenshot, image upload, classic editor
Requires at least: 5.8
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 1.0.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Press Ctrl+V and a screenshot or copied image is in your post, page or Media Library. Rename, resize, crop and blur it before the upload.

== Description ==

**JakSar Paste Images** saves you the round trip of saving an image to disk and uploading it. Copy a screenshot or an image, press **Ctrl+V** (⌘V on a Mac) where you are writing, and it is uploaded to your Media Library and put in place.

WordPress itself does this only in the block editor, and only when the cursor is in a block. This plugin also does it in the places where nothing happens without it, and gives the image a proper name first.

= Where Ctrl+V works =

* **Classic editor**, visual and text tab, including the editors of custom fields and product descriptions that use the WordPress editor
* **Block editor**, also with no block selected, and on the featured image panel
* **Media Library**: the grid, the list and *Add New Media File*
* **The window where you choose an image**: featured image, gallery, Add Media and custom fields that open it
* **Featured image box** of the classic editor

= Before the upload =

Everything happens in your browser, so only the finished image reaches your server.

* **A readable file name** from the title of the post instead of `image.png`, and an alt text
* **Maximum width** (1920 px unless you change it), so a 4K screenshot does not land in your article at full size
* **Smaller files**: a PNG screenshot becomes WebP when that is clearly smaller and both the browser and the server can handle WebP
* **Preview window** with crop, arrow, box and blur, for hiding a name or an e-mail address. Press Enter to insert, or switch the window off and paste straight in

= What it leaves alone =

Pasting text works as before. The plugin acts only when the clipboard holds an image: text copied from Word, Google Docs or a web page is pasted by the editor the way it always was.

= Private =

No cloud, no API keys, no accounts, no tracking. The plugin sends nothing anywhere: images go to your own Media Library through the uploader of WordPress.

Source code: https://github.com/JakSar77/paste-images

== Installation ==

1. Go to **Plugins → Add Plugin** in WordPress admin.
2. Search for *JakSar Paste Images* and click *Install Now*, or click *Upload Plugin* and upload the `jaksar-paste-images.zip` file.
3. Click *Activate*.
4. Copy a screenshot and press Ctrl+V in a post. There is nothing to set up.

The settings are under **Media → JakSar Paste Images**, with a *Try it* tab that shows what would be uploaded without uploading it.

== Frequently Asked Questions ==

= The block editor can already paste images. What is this for? =

The block editor pastes an image when the cursor is in a block, and keeps the name the clipboard gave it, usually `image.png`, at full size. This plugin adds the name, the alt text, the size limit and the preview window, works with no block selected, and brings Ctrl+V to the classic editor, the Media Library and the image window, where WordPress has no paste at all.

= Does it change how I paste text? =

No. It acts only when the clipboard holds an image and nothing else of value.

= Who can paste images? =

Users who are allowed to upload files. Others see no difference.

= Can I switch the preview window off? =

Yes, in the settings for everybody, or with *Insert straight away next time* in the window for your own browser.

= What happens to animated images? =

Animated GIF, PNG and WebP files are uploaded as they are. Note that some programs put only a still picture of an animation in the clipboard.

= Are photo metadata kept? =

An image that is resized, edited or converted is written anew and loses its metadata, such as the GPS position. An image that needs no change is uploaded byte for byte.

= Why was my screenshot saved as JPEG and not WebP? =

With the format on *Automatic*, a large opaque PNG is saved as JPEG, if that is clearly smaller, where the browser or the server cannot handle WebP (Safari, for example, cannot write it). Choose *Keep the format* to keep PNG.

= Does it work with JakSar WebP & AVIF Converter? =

Yes. Pasted images are ordinary uploads, so the converter treats them like any other. It converts JPEG, PNG and GIF; an image already saved as WebP is left as it is.

= What happens when I delete the plugin? =

Its settings and its note on each pasted image are removed. The images stay in your Media Library.

== Screenshots ==

1. The preview window: crop, arrow, box and blur, the file name and the alt text, before the image is uploaded
2. A pasted image in the block editor, named after the post, with the alt text filled in
3. Settings: where Ctrl+V works, maximum width, format and quality, file name and alt text

== Changelog ==

= 1.0.0 =
* First release.

== Upgrade Notice ==

= 1.0.0 =
First release.
