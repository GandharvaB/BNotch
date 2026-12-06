# Issue Draft: Rich QuickLook & Shell Previews for Non-Image Files in Files Tray (P3)

- **Area:** Files Tray (`AUD-16`)
- **Labels:** `enhancement`, `files-tray`, `v0.2`

## Summary
Files Tray generates `48x48` thumbnails for PNG/JPEG files and displays OS file-type icons elsewhere (`NSWorkspace::iconForFile`). Using QuickLook (`QLThumbnailGenerator` on macOS) and `IShellItemImageFactory` (on Windows) in bounded async worker tasks would show first-page previews for PDFs, videos, and Office documents while keeping network shares skipped for responsiveness.
