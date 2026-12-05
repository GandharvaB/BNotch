# MediaRemote Adapter Bundle Directory

Run `./scripts/setup-mediaremote-adapter.sh` on macOS to fetch the pinned
`ungive/mediaremote-adapter` release (`v0.8.0`, BSD-3-Clause) and place
`mediaremote-adapter.pl` + `MediaRemoteAdapter.framework` here.

If those files are not present at runtime, BNotch automatically falls back to
bounded AppleScript polling for Apple Music and Spotify when either app is
running.
