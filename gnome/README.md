# OneSwitch for GNOME

GNOME Shell extension (GNOME 47–51, Wayland) — a Spotlight-style window/tab switcher and launcher on a global hotkey.

## What it does

Press **Control+Tab** (configurable) to open a centered popup. Type to filter, navigate with the keyboard, and press Enter to go there.

### Window switcher & app launcher

- Lists every open window MRU-first with app icons.
- The previous window is preselected, so Control+Tab → Enter bounces between your two most recent windows — or between your two most recent *tabs*, when the last two things you were on were tabs of the same browser.
- Typing a query also surfaces installed-but-not-running apps; Enter launches them.
- Orderless token search: space-separated terms match in any order against window title and app name.

### Browser tabs

Chrome and Firefox tabs appear inline with page favicons. A browser window's own row is replaced by its tabs in recency order — the tab it is showing, then the tab it was showing before — and those rows take the window's place in the MRU order, so the two most recent contexts are the top two rows whether they are two windows, a window and a browser, or two tabs of one browser. The browser's remaining tabs follow the windows in strip order, because the bridge reports recency for two tabs only. Icons come from the browser and are cached on disk per host. `favIconUrl` is usually the icon's *URL*, not its bytes — Firefox records whatever URL the page declared — so the WebExtension fetches it (which is why it asks for access to all sites: an icon routinely lives on another origin, GitHub's on `github.githubassets.com`) and hands the native host a `data:` URL. The host then keeps only what the Shell can actually paint (`native-host/favicon-format.js`): the format is decided from the bytes, because the Shell feeds the extensionless cache file to a bare `GdkPixbufLoader`, and anything it does not recognise paints *nothing* — an empty row rather than a globe. So an icon request answered with an HTML error page is dropped, and `.ico` files are handled by the loader's own rule: each frame declares in its DIB whether it is compressed, a compressed (in practice PNG) frame is skipped by the loader, so an `.ico` with any uncompressed frame is cached whole, while one whose frames are all PNGs has its largest such frame extracted. Sites with no usable icon at all get a generic globe, so a row never loses its icon slot; a host the browser has nothing for is logged, and asked again later rather than written off.

The bounce works inside the browser too. Firefox's tab MRU is not exposed, so the WebExtension remembers the tab each window was showing before the current one and marks it in the snapshot; Control+Tab opened from inside that browser preselects it. The mark is dropped as soon as the browser loses focus, so a detour through another application still bounces back to that application rather than to an older tab, and a tab opened from the popup while another window had focus counts as arriving from that window, not from a tab.

Requires the WebExtension and native host bridge (see [Browser tabs setup](#browser-tabs-setup)).

### Command mode

Type `>` to enter command mode. Matching shell history entries appear as you type, followed by matching executables from `$PATH` (marked with a binary icon); Enter runs the selected one, Ctrl+J runs exactly what you typed. Output (stdout + stderr) is shown in the popup and copied to the clipboard. Esc kills a running command.

### Web search and typed addresses

A query that matches no window, tab or app leaves exactly one row, and Enter opens it in the default browser. What it opens depends on what you typed: something that looks like a domain goes to that domain — `github.com` visits GitHub, `whatever.ai` opens that site, `docs.rs/onesearch` opens that page — and anything else is a Google search for the phrase. Typing `https://` yourself changes nothing; the row reads *Open github.com* either way. There is no prefix to type and no second mode to remember — "nothing found" *is* the trip to the browser, so the keystrokes already spent on a miss are what reach the web.

A domain is judged by shape alone — a label, a dot, a 2+ letter TLD — so `localhost:3000` and a bare IP are still searches, and a filename that ends in a country code (`main.rs`) would visit `https://main.rs` rather than search for it.

The address row only appears when nothing matched, so a window or tab whose title already carries the domain still gives you that row first.

### Light & dark

The popup follows the system appearance — light on GNOME's light style, dark on the dark one — and re-paints the moment you flip *Settings → Appearance*, even while it is open. The shell chooses its own stylesheet from `org.gnome.desktop.interface`'s `color-scheme`, so the extension mirrors that setting (`lib/theme.js`) and swaps the `.oneswitch-light` overrides in `stylesheet.css`.

Every popup colour is set explicitly per palette rather than inherited — row titles, subtitles, command output and the search entry — because a label inside a light popup must not keep the shell's white foreground, and the entry must not keep the shell's dark bar. The entry's focus ring is re-declared `!important` for the light palette, since the shell's own ring rule is important too and tuned for a dark popup. The panel title label is the exception: it sits inside a panel button, so it inherits the panel's theme colour instead of hard-coding white, and its buttons use neutral grey hover overlays so they read the same on either panel.

Note that GNOME Shell itself stays dark for `color-scheme 'default'` (the user session mode resolves to the dark variant unless the preference is `prefer-light`), so a light popup is a deliberate choice to match the *GTK* appearance, not the shell chrome.

### Title bar management

Optionally hide window title bars on maximized/tiled windows (Unite-style):

- **GTK/Wayland (CSD) apps** — injects CSS into `~/.config/gtk-{3,4}.0/gtk.css`; GTK picks it up live via inotify.
- **XWayland (SSD) apps** — sets Motif WM hints via `xprop` and toggles `window.decorated`.
- **Modes** — *When maximized* (default), *When tiled or maximized*, *Always*.

When title bars are hidden, the focused window's title appears in the top panel, with optional close/minimize/maximize buttons.

### Keep awake

A *Keep awake* switch in the indicator menu stops the machine from suspending, blanking, or locking on idle — a caffeine toggle. It holds an `org.gnome.SessionManager` inhibitor (suspend + idle) for as long as it is on; the panel icon turns amber while it is held.

The inhibitor is released when you switch it off, when the extension is disabled, and automatically if GNOME Shell exits — so it can never get stuck on. The state is not remembered across shell restarts.

### Panel indicator

A right-panel grid icon opens a menu: *Open switcher*, *Keep awake*, *Preferences*.

### Preferences

Open via the indicator → *Preferences*, or:

```sh
gnome-extensions prefs oneswitch@birkey.co
```

- **Hotkey** — click *Record* and press any combo to replace Control+Tab.
- **Title bar** — master toggle, hide mode (maximized/tiled/always), show window title in panel, show window buttons in panel.

## Keys

| Key | Action |
|---|---|
| **Control+Tab** | Toggle the switcher (previous window preselected) |
| **Tab** / **Shift+Tab** | Move selection down / up |
| **↓ / ↑** or **Ctrl+N / Ctrl+P** | Move selection down / up |
| **Return** | Activate — switch to window, launch app, run command, or visit/search the web for a query that matched nothing |
| **Ctrl+J** | In `>` mode — run exactly what is typed |
| **Esc** | Dismiss (kills a running command first) |
| Click | Activate that row |

## Getting started (NixOS flake)

The extension, native host, and WebExtension are all built from the flake at the repo root. Here is a complete example of what a `~/.dotfiles/flake.nix` looks like with OneSwitch wired in:

```nix
{
  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

    oneswitch = {
      url = "github:oneness/OneSwitch";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs = { self, nixpkgs, oneswitch, ... }: {
    nixosConfigurations.myhostname = nixpkgs.lib.nixosSystem {
      system = "x86_64-linux";
      specialArgs = { inherit oneswitch; };
      modules = [
        ./configuration.nix
      ];
    };
  };
}
```

Then in `configuration.nix` (or any module it imports):

```nix
{ oneswitch, pkgs, ... }: {
  # Install and auto-enable the GNOME Shell extension
  programs.gnome-shell = {
    enable = true;
    extensions = [
      { package = oneswitch.packages.${pkgs.system}.extension; }
    ];
  };

  # Optional: native messaging host for browser tab support
  programs.firefox.nativeMessagingHosts.packages = [
    oneswitch.packages.${pkgs.system}.host
  ];
}
```

After `sudo nixos-rebuild switch`, log out and back in. The extension loads automatically — no manual `gnome-extensions enable` needed when installed this way.

### Upgrading

```sh
nix flake update oneswitch   # in your dotfiles/flake directory
make kpocket                 # or make kbook
```

Then log out and back in — GNOME Shell on Wayland only picks up extension code on session restart.

### Available flake packages

| Package | What it builds |
|---|---|
| `extension` | The GNOME Shell extension (installs into `share/gnome-shell/extensions/`) |
| `host` | Native messaging host binary + Firefox manifest |
| `webext` | Packed `.xpi` at `share/oneswitch/oneswitch@birkey.co.xpi` |

### Browser tabs (optional)

**Native host** is covered above via `programs.firefox.nativeMessagingHosts.packages`.

**WebExtension** — install the `.xpi` from the `webext` package, or load unpacked in developer mode (see [Browser tabs setup](#browser-tabs-setup)).

Once both are running a Unix socket appears at `$XDG_RUNTIME_DIR/oneswitch-browser-{chrome,firefox}.sock` and tabs show up in the switcher automatically.

## Browser tabs setup

**Chrome:** `chrome://extensions` → Developer mode → *Load unpacked* → `gnome/webext/`

**Firefox:** `about:debugging` → This Firefox → *Load Temporary Add-on* → `gnome/webext/manifest.json`

Firefox lists *Access your data for all websites* among its permissions. That is the favicon fetch: the bridge asks the browser for a tab's icon, the URL it gets back is normally on another host, so without the permission the icon cannot be read. Nothing is fetched but those icon URLs, and no credentials are sent.

The bridge version is in `webext/manifest.json`; bumping it is what makes a browser installed from the packaged `.xpi` pick up new bridge code on the next restart. A temporary add-on only lives until Firefox exits.

## Dev loop

```sh
gnome/scripts/reload    # copy extension + compile schema into ~/.local/share
                        # (uses the flake devShell for glib-compile-schemas)
```

Then, from `gnome/` inside the devShell:

```sh
nix develop    # devShell: gjs, glib-compile-schemas, gnome-shell, node, zip, eslint

npm test       # run pure-module unit tests (Node)

# check the installed extension enables in a throwaway Shell (Ctrl-C to stop)
dbus-run-session -- gnome-shell --headless --virtual-monitor 1280x800
```

Shell 49 and later have no nested mode — `--nested` is not an option, so `--headless` is
what a throwaway shell looks like now. It has no window, and it reads the same dconf as
your session, so with the extension enabled it loads the same installed copy: that proves
it enables without errors (`[OneSwitch] switcher module loaded`, no `Error: …`), not that
it looks right. For that, log out and back in — Wayland does not reload extension code in
a live session.

Logs: `journalctl --user -f -o cat | grep -i oneswitch` (or Alt+F2 → `lg` for Looking Glass).

## Extension UUID

`oneswitch@birkey.co`
