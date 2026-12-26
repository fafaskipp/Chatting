# fonts/

- `kaigo-emoji.woff2` — a small subset (only the emoji this app uses) of
  **Noto Color Emoji** by Google, renamed "KaigoEmoji".
  License: SIL Open Font License 1.1 — see `LICENSE-OFL.txt`.
  Source: https://github.com/googlefonts/noto-emoji
- `kaigo-emoji-ranges.js` — the list of characters in that font.

- `biz-udpgothic-*.woff2` — **BIZ UDPGothic** by Morisawa (easy-to-read universal
  design font), used on the nurse and care manager pages.
  License: SIL Open Font License 1.1 — see `LICENSE-BIZ-UDPGothic-OFL.txt`.
  Source: https://github.com/googlefonts/morisawa-biz-ud-gothic (npm `@fontsource/biz-udpgothic`)

The emoji files are made by `tools/build-emoji-font.py`. Run it again after adding a new
emoji to the screens (`python3 tools/build-emoji-font.py`).

`../emoji.js` uses this font only on devices that cannot draw color emoji
(for example Raspberry Pi OS without `fonts-noto-color-emoji`).
