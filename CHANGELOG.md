# Changelog

All notable changes to this plugin are documented here. This file follows the
conventions of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the
project adheres loosely to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

The same changelog in WordPress.org readme format lives in `readme.txt`.

## [1.0.0]

First release.

### Added
- Ctrl+V uploads an image from the clipboard and puts it in place: classic editor (visual and text tab), block editor,
  featured image, Media Library (grid, list, Add New) and the media window.
- File name and alt text from the title of the post.
- Maximum width and automatic change of a large PNG screenshot to a smaller format, in the browser.
- Preview window with crop, arrow, box and blur.
- Settings page with a "Try it" tab, and counters of pasted images and saved bytes.
- A file name is used once on a page: the next image gets `-2`, `-3`, …, so that two uploads do not share one file.
- Czech translation, and a `.pot` template for other languages.
