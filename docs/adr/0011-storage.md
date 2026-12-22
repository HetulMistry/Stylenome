# Filesystem storage

Put binary and export artifacts in bounded filesystem storage and references in PostgreSQL. Future providers can implement the same interface.

## Atomic writes

Every file that is replaced in place, such as `item.json`, accounts and sessions, is written to a temporary file, flushed to disk and renamed over the old one. A crash leaves the old file or the new one.

## Saved designs

The local library keeps one folder per design:

```text
library/<id>/item.json            name, status, share link and the two pointers below
library/<id>/results/<uuid>/      dna.json, screenshots, brand images, text, motion, brief
```

A scan writes to a new folder in `results` and changes nothing else. Saving `item.json` with `result` pointing at that folder is the only step that makes it current. The folder it replaces becomes `previous`, the "before" of a comparison, and older folders are deleted. A scan that is interrupted or cannot be saved therefore leaves the earlier design as it was, and its unfinished folder is removed at the next start.

If the text or the motion cannot be read again on a rescan, the earlier files are carried over. If the current result is damaged, the earlier one is shown. If there is none, the design is listed as failed, and its files stay until it is scanned again.

Designs from before this layout keep their files next to `item.json` and in `previous/`. They open as they are and move to the new layout on their next rescan.
