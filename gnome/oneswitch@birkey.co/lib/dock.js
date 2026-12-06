// A dock that slides up when the pointer reaches the bottom edge of the screen
// and slides back down when it leaves. It reuses the shell's own Dash actor, so
// favourites, running apps, and click-to-focus come from GNOME instead of being
// reimplemented. Everything dash-to-dock adds on top (intellihide, window
// previews, struts, app indicators) is deliberately absent.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import { Dash } from 'resource:///org/gnome/shell/ui/dash.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const SLIDE_MS = 180;
// Grace period so crossing the dock on the way to something else doesn't hide it.
const HIDE_DELAY_MS = 250;
// One pointer watch drives both transitions. Driving them from Clutter's hover
// state instead does not work: hover is only recomputed when the pointer moves,
// so a dock that slides up underneath a stationary pointer never records a
// hover and can never see the leave that would hide it.
const POINTER_POLL_MS = 100;
// Leaves room for the dock inside the screen so the shell shrinks its icons
// instead of letting them overflow.
const SCREEN_MARGIN = 12;

export class Dock {
  constructor(settings) {
    this._settings = settings;
    this._container = null;
    this._dash = null;
    this._watchId = 0;
    this._monitorsChangedId = 0;
    this._showAppsClickedId = 0;
    this._overviewHiddenId = 0;
    this._iconSizeId = 0;
    // Tracked separately from the container's allocation: translation moves the
    // actor without reallocating it, so its allocation stays the hidden one.
    this._height = 0;
    this._shown = false;
    this._updating = false;
    this._positioned = false;
    this._animating = false;
    // The dash's height around its icons, measured in _updateGeometry.
    this._chrome = 0;
    // When the pointer first left the dock, in monotonic microseconds.
    this._outsideSince = 0;
  }

  enable() {
    this._dash = new Dash();

    this._container = new St.BoxLayout({
      name: 'oneswitch-dock',
      reactive: true,
    });
    this._container.add_child(this._dash);
    this._container.connect('notify::allocation', () => this._updateGeometry());

    // The shell's Show Apps button is a toggle with no handler of its own: the
    // overview's controls react to notify::checked. Outside the overview
    // nothing does, so a click would just flip the toggle and do nothing.
    this._showAppsClickedId = this._dash.showAppsButton.connect('clicked', () => {
      this._hide();
      Main.overview.showApps();
    });
    // The toggle stays checked after a click; the shell clears it when the
    // overview closes, so mirror that or it looks permanently pressed.
    this._overviewHiddenId = Main.overview.connect('hidden', () => {
      this._dash.showAppsButton.checked = false;
    });

    Main.layoutManager.addTopChrome(this._container, {
      affectsStruts: false,
      trackFullscreen: false,
    });

    // An unallocated actor never reports a size, so the container stays visible
    // and parked far below the screen, transparent until the first allocation
    // lands. Hiding it here would deadlock the geometry update.
    this._container.translation_y = 10000;
    this._container.opacity = 0;

    this._monitorsChangedId = Main.layoutManager.connect(
      'monitors-changed', () => this._updateGeometry());

    // Icon size is applied by re-running the geometry pass, which is where the dash
    // is told how much room it has (see _updateGeometry).
    this._iconSizeId = this._settings.connect(
      'changed::dock-icon-size', () => this._updateGeometry());

    this._startWatch();
  }

  disable() {
    this._stopWatch();

    if (this._monitorsChangedId) {
      Main.layoutManager.disconnect(this._monitorsChangedId);
      this._monitorsChangedId = 0;
    }
    if (this._iconSizeId) {
      this._settings.disconnect(this._iconSizeId);
      this._iconSizeId = 0;
    }
    if (this._showAppsClickedId) {
      this._dash.showAppsButton.disconnect(this._showAppsClickedId);
      this._showAppsClickedId = 0;
    }
    if (this._overviewHiddenId) {
      Main.overview.disconnect(this._overviewHiddenId);
      this._overviewHiddenId = 0;
    }

    if (this._container) {
      // removeChrome() only unparents and untracks; owning the destroy keeps
      // the signal handlers above from firing on a half-torn-down actor.
      Main.layoutManager.removeChrome(this._container);
      this._container.destroy();
      this._container = null;
    }

    this._dash = null;
    this._shown = false;
    this._outsideSince = 0;
    this._height = 0;
    this._positioned = false;
    this._animating = false;
    this._chrome = 0;
  }

  _updateGeometry() {
    if (!this._container || this._updating)
      return;

    const monitor = Main.layoutManager.primaryMonitor;
    if (!monitor)
      return;

    // Never pin the container to the size measured here: the dash clips its
    // icons to its allocation, so a stale width buries the icons that appear
    // later (and squeezes the Show Apps button on top of them).
    const [, width] = this._container.get_preferred_width(-1);
    const [, height] = this._container.get_preferred_height(width);
    if (width <= 0 || height <= 0)
      return;

    this._height = height;

    // The shell's own mechanism for an over-full dash: it drops the icon size
    // to the next smaller step (64 → 48 → 32 …) so everything fits. That is also
    // the only way to ask for a size at all — Dash has no icon-size setter. Its
    // _adjustIconSize() picks the largest of its six steps (16, 22, 24, 32, 48, 64)
    // that fits the width *and* the height it was granted, so the setting is
    // expressed as a height: `requested + this._chrome`.
    //
    // The overhead is what the dash is tall around its icons (padding, the Show
    // Apps button's slack) — a theme length, so it follows the scale factor, which
    // is why it is measured and not assumed. Measured here only while the dash is
    // still at its untouched 64, because that is the one moment the two numbers are
    // known to describe the same layout: once a size has been requested, a reading
    // can catch the dash between a change and the relayout that follows it, and
    // "natural - iconSize" then measures the gap instead of the padding (64 → 81
    // was measured that way).
    const natural = this._dash.get_preferred_height(-1)[1];
    if (!this._chrome && this._dash.iconSize === 64 && natural > 64)
      this._chrome = natural - 64;

    const requested = this._settings.get_int('dock-icon-size');
    this._dash.setMaxSize(monitor.width - 2 * SCREEN_MARGIN, requested + this._chrome);

    this._updating = true;
    const x = monitor.x + Math.round((monitor.width - width) / 2);
    const y = monitor.y + monitor.height - height;
    if (this._container.x !== x || this._container.y !== y)
      this._container.set_position(x, y);

    if (!this._positioned) {
      this._positioned = true;
      this._container.translation_y = height;
      this._container.opacity = 255;
    } else if (!this._shown && !this._animating) {
      // Monitor change or growth while hidden: keep the dock below the edge.
      this._container.translation_y = height;
    }
    this._updating = false;
  }

  _startWatch() {
    if (this._watchId || !this._container)
      return;

    this._watchId = GLib.timeout_add(
      GLib.PRIORITY_DEFAULT, POINTER_POLL_MS, () => this._onPointerWatch());
  }

  _stopWatch() {
    if (!this._watchId)
      return;

    GLib.source_remove(this._watchId);
    this._watchId = 0;
  }

  _onPointerWatch() {
    // Never react over the lock screen or another session mode.
    if (Main.sessionMode.currentMode !== 'user') {
      this._outsideSince = 0;
      return GLib.SOURCE_CONTINUE;
    }

    if (this._shown)
      this._updateHideCountdown();
    else if (this._pointerAtEdge() && !this._fullscreenFocused())
      this._show();

    return GLib.SOURCE_CONTINUE;
  }

  _updateHideCountdown() {
    if (this._pointerOverDock() || this._fullscreenFocused()) {
      this._outsideSince = 0;
      return;
    }

    const now = GLib.get_monotonic_time();
    if (!this._outsideSince)
      this._outsideSince = now;
    else if (now - this._outsideSince >= HIDE_DELAY_MS * 1000)
      this._hide();
  }

  _pointerAtEdge() {
    const monitor = Main.layoutManager.primaryMonitor;
    if (!monitor)
      return false;

    const [x, y] = global.get_pointer();
    const edge = Math.max(1, this._settings.get_uint('dock-edge-height'));
    return x >= monitor.x && x < monitor.x + monitor.width &&
           y >= monitor.y + monitor.height - edge;
  }

  _pointerOverDock() {
    const { x, width, height } = this._container;
    // translation only moves the actor, so the visible top edge is y + translation.
    const top = this._container.y + this._container.translation_y;
    const [px, py] = global.get_pointer();
    return px >= x && px < x + width && py >= top && py < top + height;
  }

  _fullscreenFocused() {
    const focused = global.display.focus_window;
    if (!focused || !focused.is_fullscreen())
      return false;

    // A fullscreen window on another display cannot be covered by this dock.
    return focused.get_monitor() === Main.layoutManager.primaryIndex;
  }

  _show() {
    if (this._shown || !this._container)
      return;

    this._shown = true;
    this._outsideSince = 0;

    this._container.show();
    this._container.translation_y = this._height;
    this._animating = true;
    this._container.ease_property('translation-y', 0, {
      duration: SLIDE_MS,
      mode: Clutter.AnimationMode.EASE_OUT_QUAD,
      onComplete: () => {
        this._animating = false;
      },
    });
  }

  _hide() {
    if (!this._shown || !this._container)
      return;

    this._shown = false;
    this._outsideSince = 0;
    this._animating = true;
    this._container.ease_property('translation-y', this._height, {
      duration: SLIDE_MS,
      mode: Clutter.AnimationMode.EASE_OUT_QUAD,
      // Hiding the actor once it is off-screen means the dock can never
      // swallow a click along the bottom strip while it is invisible.
      onComplete: () => {
        this._animating = false;
        if (!this._shown)
          this._container?.hide();
      },
    });
  }
}
