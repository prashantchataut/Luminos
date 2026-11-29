package dev.luminos.client.ui;

import dev.luminos.client.Config;
import dev.luminos.client.Gfx;
import dev.luminos.client.ui.HudLayout.Widget;
import net.minecraft.client.Minecraft;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.function.Consumer;

import static dev.luminos.client.ui.LuminosDrawPrimitives.*;
import static dev.luminos.client.ui.UiTheme.*;

/**
 * The in-game HUD editor in the virtual 1920x1080 space: a floating toolbar, every widget in preview mode (so empty ones can still be
 * placed), drag with magnetic alignment guides (5 px), scroll-wheel scaling 0.50x-2.50x and a right-click context card.
 */
public final class HudStudio {
	private static final int MAGNET = 5, GRID = 10;
	private static final int CYAN = 0xFF38BDF8;

	private record Btn(String key, int x, int y, int w, int h, Runnable run) { boolean hit(float vx, float vy) { return vx >= x && vx < x + w && vy >= y && vy < y + h; } }
	private record Guide(boolean vertical, int at, int color) {}

	private final Runnable close, addHuds;
	private final Consumer<String> configure;
	private final List<Btn> btns = new ArrayList<>();
	private final List<Guide> guides = new ArrayList<>();
	private LuminosUiScaler.Space space = LuminosUiScaler.compute(LuminosUiScaler.VW, LuminosUiScaler.VH);
	private float vmx = -1, vmy = -1;
	private Widget selected, dragging, menuFor;
	private int grabX, grabY, menuX, menuY;
	private Minecraft mc;
	private String toast = "";

	public HudStudio(Runnable close, Consumer<String> configure, Runnable addHuds) { this.close = close; this.configure = configure; this.addHuds = addHuds; }

	public boolean snap() { return Config.flag("v5.hud.snap", true); }
	public boolean centerGuides() { return Config.flag("v5.hud.center", true); }
	public LuminosUiScaler.Space space() { return space; }
	public Widget selected() { return selected; }
	public boolean menuOpen() { return menuFor != null; }
	public int[] rect(String key) { for (Btn b : btns) if (b.key.equals(key)) return new int[] { b.x, b.y, b.w, b.h }; return null; }
	public List<Guide> guides() { return guides; }
	public boolean guideAt(boolean vertical, int at) { for (Guide gd : guides) if (gd.vertical == vertical && gd.at == at) return true; return false; }

	public Widget widget(String id) { for (Widget w : HudLayout.studioWidgets()) if (w.id.equals(id)) return w; return null; }

	public int[] bounds(Minecraft mc, Widget w) { return new int[] { w.x(mc), w.y(mc), w.width(mc), w.height(mc) }; }

	// ------------------------------------------------------------------ render
	public void render(Gfx g, Minecraft mc, int mouseX, int mouseY) {
		this.mc = mc;
		space = LuminosUiScaler.beginVirtualSpace(g);
		vmx = mouseX < 0 ? -1 : space.toVirtualX(mouseX);
		vmy = mouseY < 0 ? -1 : space.toVirtualY(mouseY);
		btns.clear();
		int ac = accent();
		g.fill(-4000, -4000, 6000, 6000, 0x52000000);   // light dim: the world stays readable behind the widgets
		if (snap()) for (int x = 0; x < 1920; x += 40) g.fill(x, 0, x + 1, 1080, 0x0AFFFFFF);
		if (snap()) for (int y = 0; y < 1080; y += 40) g.fill(0, y, 1920, y + 1, 0x0AFFFFFF);
		if (centerGuides() && dragging == null) { g.fill(959, 0, 960, 1080, UiTheme.withAlpha(ac, 34)); g.fill(0, 539, 1920, 540, UiTheme.withAlpha(ac, 34)); }

		Widget hover = dragging != null ? dragging : widgetAt(vmx, vmy);
		for (Guide gd : guides) {
			if (gd.vertical) g.fill(gd.at - 1, 0, gd.at + 1, 1080, gd.color); else g.fill(0, gd.at - 1, 1920, gd.at + 1, gd.color);
			if (gd.vertical) drawGlowStrip(g, gd.at, true, gd.color); else drawGlowStrip(g, gd.at, false, gd.color);
		}
		for (Widget w : HudLayout.studioWidgets()) if (w != hover) drawWidget(g, w, false);
		if (hover != null) drawWidget(g, hover, true);   // the widget being dragged / hovered is always on top, tab included
		if (hover != null && menuFor == null) {   // live scale tooltip next to the widget under the pointer
			int[] b = bounds(mc, hover);
			String t = String.format(Locale.ROOT, "Scale: %.2fx   (scroll)", hover.scale());
			int tw = textWidth(g, t, 12) + 24, tx = Math.max(8, Math.min(1920 - tw - 8, b[0])), ty = b[1] - 38 < 80 ? b[1] + b[3] + 8 : b[1] - 38;
			drawShadow(g, tx, ty, tw, 30, 8, 8, 3, 150);
			drawRoundedRect(g, tx, ty, tw, 30, 8, 0xF212141A);
			drawRoundedBorder(g, tx, ty, tw, 30, 8, UiTheme.withAlpha(ac, 120));
			textCentered(g, t, tx + tw / 2f, ty, 30, 12, INK, true);
		}
		drawToolbar(g);
		if (menuFor != null) drawMenu(g);
		LuminosUiScaler.endVirtualSpace(g);
	}

	private void drawGlowStrip(Gfx g, int at, boolean vertical, int color) {
		for (int k = 1; k <= 3; k++) {
			int a = UiTheme.withAlpha(color, 40 - k * 10);
			if (vertical) { g.fill(at - 1 - k, 0, at - k, 1080, a); g.fill(at + 1 + k - 1, 0, at + 1 + k, 1080, a); }
			else { g.fill(0, at - 1 - k, 1920, at - k, a); g.fill(0, at + k, 1920, at + k + 1, a); }
		}
	}

	private void drawWidget(Gfx g, Widget w, boolean hot) {
		int ac = accent();
		int x = w.x(mc), y = w.y(mc), bw = w.width(mc), bh = w.height(mc);
		boolean on = w.enabled();
		if (w.live()) HudLayout.drawOne(g, mc, w, true);
		else drawSample(g, w, x, y, bw, bh);
		if (!on) {   // hidden widgets stay visible and draggable, clearly dimmed
			drawRoundedRect(g, x, y, bw, bh, 6, 0xA00E1013);
			textCentered(g, "hidden", x + bw / 2f, y, bh, 12, 0xFFB8BED0, true);
		}
		boolean sel = w == selected || hot;
		int col = w == dragging ? ac : sel ? UiTheme.withAlpha(ac, 220) : on ? 0x30FFFFFF : 0x40FFFFFF;
		drawRoundedBorder(g, x - 3, y - 3, bw + 6, bh + 6, 8, col, sel ? 2 : 1);
		if (sel) {   // name tab
			int tw = textWidth(g, w.name, 12) + 18, ty = y - 3 - 22 < 76 ? y + bh + 5 : y - 3 - 22;
			drawRoundedRect(g, x - 3, ty, tw, 20, 6, ac);
			textCentered(g, w.name, x - 3 + tw / 2f, ty, 20, 12, 0xFFFFFFFF, true);
		}
	}

	private void drawSample(Gfx g, Widget w, int x, int y, int bw, int bh) {
		float s = w.scale();
		g.push(x, y, s);
		int pw = (int) (bw / s), ph = (int) (bh / s);
		drawRoundedRect(g, 0, 0, pw, ph, 8, 0xB8121419);
		drawRoundedBorder(g, 0, 0, pw, ph, 8, 0x18FFFFFF);
		if (w.id.equals("scoreboard")) {
			textCentered(g, "Luminos", pw / 2f, 8, 28, 16, 0xFFFFD166, true);
			String[] rows = { "Kills", "Streak", "Players", "Map" };
			for (int i = 0; i < rows.length; i++) { text(g, rows[i], 14, 50 + i * 36, 12, 0xFFE8ECFF); text(g, String.valueOf(new int[] { 12, 3, 24, 1 }[i]), pw - 14 - 18, 50 + i * 36, 12, 0xFF8B92A8); }
		} else {
			icon(g, w.icon, 12, (ph - 20) / 2f, 20, 0xFF8B92A8);
			textMid(g, w.sample, 42, 0, ph, 16, 0xFFF2F4F8, true);
		}
		g.pop();
	}

	// ------------------------------------------------------------------ toolbar
	private int pad = 15;
	private static final int ICON_EX = 24;

	private void drawToolbar(Gfx g) {
		int x0 = 460, y0 = 18, w0 = 1000, h0 = 48;
		drawShadow(g, x0, y0, w0, h0, 12, 12, 5, 160);
		drawRoundedRect(g, x0, y0, w0, h0, 12, 0xE612141A);
		drawRoundedBorder(g, x0, y0, w0, h0, 12, 0x1AFFFFFF);
		float sc = selected != null ? selected.scale() : 1f;
		String[] labels = { "Add / Toggle HUDs", "Snap to Grid: " + (snap() ? "ON" : "OFF"), "Center Guides: " + (centerGuides() ? "ON" : "OFF"), String.format(Locale.ROOT, "Scale: %d%% (Scroll)", Math.round(sc * 100)), "Reset Layout", "Done (ESC)" };
		boolean[] ic = { true, true, true, false, true, true };
		pad = 15;
		while (pad > 7) {   // shrink the padding until all six controls fit inside the 1000 px bar
			int total = 16 + 5 * 6;
			for (int i = 0; i < 6; i++) total += textWidth(g, labels[i], 12) + 2 * pad + (ic[i] ? ICON_EX : 0);
			if (total <= w0) break;
			pad--;
		}
		int x = x0 + 8, by = y0 + 8, bh = 32;
		x += tool(g, "add", "plus", labels[0], x, by, bh, false, false, addHuds::run) + 6;
		x += tool(g, "snap", "hud", labels[1], x, by, bh, snap(), false, () -> Config.setFlag("v5.hud.snap", !snap())) + 6;
		x += tool(g, "center", "target", labels[2], x, by, bh, centerGuides(), false, () -> Config.setFlag("v5.hud.center", !centerGuides())) + 6;
		x += tool(g, "scale", null, labels[3], x, by, bh, false, false, null) + 6;
		tool(g, "reset", "reset", labels[4], x, by, bh, false, false, () -> { for (Widget w : HudLayout.allWidgets()) w.resetLayout(); Config.save(); toast = "Layout reset"; });
		int dw = textWidth(g, labels[5], 12) + 2 * pad + ICON_EX;
		tool(g, "done", "check", labels[5], x0 + w0 - 8 - dw, by, bh, false, true, close::run);
	}

	private int tool(Gfx g, String key, String icon, String label, int x, int y, int h, boolean on, boolean primary, Runnable run) {
		int ac = accent();
		int w = textWidth(g, label, 12) + 2 * pad + (icon != null ? ICON_EX : 0);
		boolean hov = run != null && vmx >= x && vmx < x + w && vmy >= y && vmy < y + h;
		int fill = primary ? (hov ? lerp(ac, 0xFFFFFFFF, .12f) : ac) : hov ? 0xFF2A2F3B : on ? UiTheme.withAlpha(ac, 52) : 0xFF1C1F27;
		drawRoundedRect(g, x, y, w, h, 9, fill);
		if (!primary) drawRoundedBorder(g, x, y, w, h, 9, on ? UiTheme.withAlpha(ac, 130) : 0x1AFFFFFF);
		int tx = x + pad;
		if (icon != null) { icon(g, icon, x + pad, y + (h - 16) / 2f, 16, primary ? 0xFFFFFFFF : on ? lerp(ac, 0xFFFFFFFF, .6f) : 0xFF8B92A8); tx = x + pad + ICON_EX; }
		textMid(g, label, tx, y, h, 12, primary ? 0xFFFFFFFF : INK, primary || on);
		btns.add(new Btn(key, x, y, w, h, run));
		return w;
	}

	// ------------------------------------------------------------------ context menu
	private void drawMenu(Gfx g) {
		int ac = accent();
		int mw = 280, mh = 3 * 42 + 20;
		int[] b = bounds(mc, menuFor);
		menuX = b[0] + b[2] + 14 + mw > 1910 ? Math.max(8, b[0] - 14 - mw) : b[0] + b[2] + 14;
		menuY = Math.max(80, Math.min(1080 - mh - 8, b[1]));
		drawShadow(g, menuX, menuY, mw, mh, 12, 14, 6, 180);
		drawRoundedRect(g, menuX, menuY, mw, mh, 12, 0xF2181B22);
		drawRoundedBorder(g, menuX, menuY, mw, mh, 12, 0x24FFFFFF);
		String[] labels = { "Configure HUD Settings", "Reset Position & Scale", menuFor.enabled() ? "Hide HUD" : "Show HUD" };
		String[] icons = { "gear", "reset", "x" };
		Widget target = menuFor;
		Runnable[] acts = {
				() -> { menuFor = null; configure.accept(target.registryId != null ? target.registryId : target.id); },
				() -> { target.resetLayout(); Config.save(); menuFor = null; toast = "Reset " + target.name; },
				() -> { target.setEnabled(!target.enabled()); menuFor = null; } };
		for (int i = 0; i < 3; i++) {
			int y = menuY + 10 + i * 42;
			boolean hov = vmx >= menuX + 8 && vmx < menuX + mw - 8 && vmy >= y && vmy < y + 40;
			if (hov) drawRoundedRect(g, menuX + 8, y, mw - 16, 40, 8, i == 2 ? 0x33F43F5E : UiTheme.withAlpha(ac, 46));
			icon(g, icons[i], menuX + 22, y + 11, 18, i == 2 ? CRIMSON : hov ? INK : MUTE);
			textMid(g, labels[i], menuX + 54, y, 40, 12, i == 2 ? (hov ? 0xFFFFB4C0 : 0xFFE9A0AC) : INK, hov);
			btns.add(new Btn("menu:" + i, menuX + 8, y, mw - 16, 40, acts[i]));
		}
	}

	// ------------------------------------------------------------------ input
	private Widget widgetAt(float vx, float vy) {
		if (vx < 0) return null;
		List<Widget> l = HudLayout.studioWidgets();
		for (int i = l.size() - 1; i >= 0; i--) {
			Widget w = l.get(i);
			int[] b = bounds(mc, w);
			if (vx >= b[0] && vx < b[0] + b[2] && vy >= b[1] && vy < b[1] + b[3]) return w;
		}
		return null;
	}

	public boolean clickVirtual(float vx, float vy, int button) {
		for (int i = btns.size() - 1; i >= 0; i--) {
			Btn b = btns.get(i);
			if (!b.hit(vx, vy)) continue;
			if (button == 0 && b.run != null) b.run.run();
			return true;
		}
		if (menuFor != null) { menuFor = null; return true; }
		Widget w = widgetAt(vx, vy);
		if (w == null) { selected = null; return false; }
		selected = w;
		if (button == 1) { menuFor = w; return true; }
		if (button == 0 && !w.centered()) { dragging = w; grabX = Math.round(vx) - w.x(mc); grabY = Math.round(vy) - w.y(mc); }
		return true;
	}

	public boolean click(double mx, double my, int button) { return clickVirtual(space.toVirtualX(mx), space.toVirtualY(my), button); }

	/** Magnetic drag: grid first, then the 5 px magnets for screen centre, screen edges and the edges/centres of the other widgets. */
	public boolean dragVirtual(float vx, float vy) {
		if (dragging == null) return false;
		Widget d = dragging;
		int w = d.width(mc), h = d.height(mc);
		int nx = Math.round(vx) - grabX, ny = Math.round(vy) - grabY;   // raw position: the magnets test this, the grid only applies when no magnet does
		guides.clear();
		int ac = accent();
		// x axis candidates: {position the widget's left edge would take, guide line, colour}
		int[][] cx = { { 960 - w / 2, 960, centerGuides() ? ac : 0 }, { 0, 0, CYAN }, { 1920 - w, 1920, CYAN } };
		int bestDx = MAGNET + 1; int snapX = nx; int gx = -1, gcol = 0;
		for (int[] c : cx) { if (c[2] == 0) continue; int dist = Math.abs(nx - c[0]); if (dist < bestDx) { bestDx = dist; snapX = c[0]; gx = c[1]; gcol = c[2]; } }
		int[][] cy = { { 540 - h / 2, 540, centerGuides() ? ac : 0 }, { 0, 0, CYAN }, { 1080 - h, 1080, CYAN } };
		int bestDy = MAGNET + 1; int snapY = ny; int gy = -1, gcol2 = 0;
		for (int[] c : cy) { if (c[2] == 0) continue; int dist = Math.abs(ny - c[0]); if (dist < bestDy) { bestDy = dist; snapY = c[0]; gy = c[1]; gcol2 = c[2]; } }
		for (Widget o : HudLayout.studioWidgets()) {
			if (o == d || !o.enabled()) continue;
			int[] ob = bounds(mc, o);
			int[][] xs = { { ob[0], ob[0] }, { ob[0] + ob[2] - w, ob[0] + ob[2] }, { ob[0] + ob[2] / 2 - w / 2, ob[0] + ob[2] / 2 }, { ob[0] + ob[2], ob[0] + ob[2] }, { ob[0] - w, ob[0] } };
			for (int[] c : xs) { int dist = Math.abs(nx - c[0]); if (dist < bestDx) { bestDx = dist; snapX = c[0]; gx = c[1]; gcol = CYAN; } }
			int[][] ys = { { ob[1], ob[1] }, { ob[1] + ob[3] - h, ob[1] + ob[3] }, { ob[1] + ob[3] / 2 - h / 2, ob[1] + ob[3] / 2 }, { ob[1] + ob[3], ob[1] + ob[3] }, { ob[1] - h, ob[1] } };
			for (int[] c : ys) { int dist = Math.abs(ny - c[0]); if (dist < bestDy) { bestDy = dist; snapY = c[0]; gy = c[1]; gcol2 = CYAN; } }
		}
		if (bestDx <= MAGNET) { nx = snapX; guides.add(new Guide(true, gx, gcol)); } else if (snap()) nx = Math.round(nx / (float) GRID) * GRID;
		if (bestDy <= MAGNET) { ny = snapY; guides.add(new Guide(false, gy, gcol2)); } else if (snap()) ny = Math.round(ny / (float) GRID) * GRID;
		nx = Math.max(0, Math.min(1920 - w, nx));
		ny = Math.max(0, Math.min(1080 - h, ny));
		d.setPos(nx, ny);
		return true;
	}

	public boolean drag(double mx, double my) { return dragVirtual(space.toVirtualX(mx), space.toVirtualY(my)); }

	public void release() {
		if (dragging != null) Config.save();
		dragging = null;
		guides.clear();
	}

	public boolean scrollVirtual(float vx, float vy, double dy) {
		Widget w = dragging != null ? dragging : widgetAt(vx, vy);
		if (w == null) return false;
		selected = w;
		w.setScale(w.scale() + (float) dy * 0.1f);
		Config.save();
		return true;
	}

	public boolean scroll(double mx, double my, double dy) { return scrollVirtual(space.toVirtualX(mx), space.toVirtualY(my), dy); }

	/** @return true when ESC was consumed (closes an open context menu first). */
	public boolean escape() {
		if (menuFor != null) { menuFor = null; return true; }
		close.run();
		return true;
	}
}
