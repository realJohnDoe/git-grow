# Prototype: who contributed, when and where

Throwaway design prototype for the "who, when, where" tickets. Not part of the app, and not meant to be merged.

- `phone.png`: the start, then one tap on David Lord, one tap on `docs`, one drag over 2017 to 2019, and `src/flask` with the Where list open.
- `phone-former-author.png`: an Author whose Heat is long gone; their Files stay visible in a dim colour.
- `desktop.png`: the same three views side by side at 1360 px.
- `Main.dc.html` (phone) and `Desktop.dc.html`: the source. They need the design canvas's runtime, so they do not open in a browser on their own. Read the `class Component` script for the filtering, wording, Heat colours, picking and timeline rules, and the markup above it for sizes and colours. `NAMES`, `PATHS` and `LOG` are flask's History File, packed.

Known differences from what the tickets ask for: Heat and time run in quarters instead of days, merged work is still credited to whoever merged it, and only flask is loaded.
