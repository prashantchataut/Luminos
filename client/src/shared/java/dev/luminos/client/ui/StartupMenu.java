package dev.luminos.client.ui;

import dev.luminos.client.Gfx;
import dev.luminos.client.TitleScene;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

import static dev.luminos.client.ui.LuminosDrawPrimitives.*;
import static dev.luminos.client.ui.UiTheme.*;

/**
 * The Luminos startup screen in the virtual 1920x1080 space: custom artwork with mouse parallax and an atmospheric vignette (no vanilla blur
 * anywhere), utility pills in both top corners, the moon emblem and wordmark, a seven-action button stack and a footer.
 *
 * <p>No vanilla widgets exist; every control is painted and registered in the same call, so a click can only land on what is drawn.
 */
public final class StartupMenu {
	public static final String SINGLE = "single", MULTI = "multi", PANEL = "panel", HUD = "hud", CAPES = "capes", OPTIONS = "options", QUIT = "quit", QUICK = "quick", THEME = "theme";
	private static final List<String> ORDER = List.of(SINGLE, MULTI, PANEL, HUD, CAPES, OPTIONS, QUIT);

	public record Telemetry(String user, String account, int fps, long ramUsedMb, long ramMaxMb, boolean rawInput, String mcVersion, String loader, int optimizations) {}
	public record Hit(String id, int x, int y, int w, int h) {
		boolean contains(double px, double py) { return px >= x && px < x + w && py >= y && py < y + h; }
	}

	private final Consumer<String> action;
	private Runnable clickSound = () -> {};
	private final List<Hit> hits = new ArrayList<>();
	private float vmx = -1, vmy = -1, px, py;
	private int focus = -1;
	private LuminosUiScaler.Space space = LuminosUiScaler.compute(LuminosUiScaler.VW, LuminosUiScaler.VH);

	public StartupMenu(Consumer<String> action) { this.action = action; }

	public void setClickSound(Runnable r) { clickSound = r == null ? () -> {} : r; }

	public List<Hit> regions() { return hits; }

	public int[] rect(String id) { for (Hit h : hits) if (h.id.equals(id)) return new int[] { h.x, h.y, h.w, h.h }; return null; }

	public int focusIndex() { return focus; }

	public LuminosUiScaler.Space space() { return space; }

	private boolean hot(int x, int y, int w, int h) { return vmx >= x && vmx < x + w && vmy >= y && vmy < y + h; }

	public void render(Gfx g, int mouseX, int mouseY, Telemetry t) {
		space = LuminosUiScaler.compute(g.width(), g.height());
		vmx = mouseX < 0 ? -1 : space.toVirtualX(mouseX);
		vmy = mouseY < 0 ? -1 : space.toVirtualY(mouseY);
		hits.clear();
		int ac = accent();

		// 1. artwork with eased parallax (+-14 px horizontal, +-8 px vertical in virtual space), drawn across the whole window
		float tx = vmx < 0 ? 0 : ((vmx / LuminosUiScaler.VW) - .5f) * 2f * 14f, ty = vmy < 0 ? 0 : ((vmy / LuminosUiScaler.VH) - .5f) * 2f * 8f;
		px += (tx - px) * 0.12f; py += (ty - py) * 0.12f;
		g.fill(0, 0, g.width(), g.height(), 0xFF0E1013);
		float sc = space.scale();
		int padX = Math.round(28 * sc), padY = Math.round(16 * sc);
		if (!g.cover(TitleScene.BG, TitleScene.BG_W, TitleScene.BG_H, Math.round(-padX + px * sc), Math.round(-padY + py * sc), g.width() + 2 * padX, g.height() + 2 * padY))
			vGradient(g, 0, 0, g.width(), g.height(), 0xFF141A2B, 0xFF0A0C12, 2);
		// vignette: #A80E1013 top/bottom, #D80E1013 edges
		int top = Math.round(g.height() * 0.34f), side = Math.round(g.width() * 0.22f);
		vGradient(g, 0, 0, g.width(), top, 0xA80E1013, 0x000E1013, 1);
		vGradient(g, 0, g.height() - top, g.width(), top, 0x000E1013, 0xA80E1013, 1);
		hGradient(g, 0, 0, side, g.height(), 0xD80E1013, 0x000E1013, 1);
		hGradient(g, g.width() - side, 0, side, g.height(), 0x000E1013, 0xD80E1013, 1);

		space = LuminosUiScaler.beginVirtualSpace(g);
		drawTopLeft(g, t);
		drawTopRight(g, t);
		drawEmblem(g);
		drawStack(g);
		drawFooter(g);
		LuminosUiScaler.endVirtualSpace(g);
	}

	// ------------------------------------------------------------------ pills
	private void pill(Gfx g, int x, int y, int w, int h, int fill) {
		drawRoundedRect(g, x, y, w, h, h / 2 >= 14 ? 12 : h / 2, fill);
		drawRoundedBorder(g, x, y, w, h, h / 2 >= 14 ? 12 : h / 2, 0x14FFFFFF);
	}

	private void drawTopLeft(Gfx g, Telemetry t) {
		int ac = accent();
		// account
		String name = t.user().isEmpty() ? "Player" : t.user();
		String sub = t.account() + "  |  Active";
		int w = 46 + Math.max(textWidth(g, name, 12), textWidth(g, sub, 12) + 16) + 18;
		int x = 36, y = 28;
		pill(g, x, y, w, 44, 0xE61A1D24);
		drawRoundedRect(g, x + 8, y + 8, 28, 28, 8, lerp(ICONBOX, ac, 0.55f));
		textCentered(g, name.substring(0, 1).toUpperCase(), x + 22, y + 8, 28, 16, 0xFFFFFFFF, true);   // initial avatar: the real skin head is not available through Gfx
		textBold(g, name, x + 46, y + 8, 12, INK);
		drawCircle(g, x + 51, y + 31, 3.5f, GREEN);
		text(g, sub, x + 62, y + 25, 12, MUTE);
		// version + loader
		String v = t.mcVersion() + " " + t.loader();
		pill(g, 36, 82, textWidth(g, v, 12) + 36, 34, 0xE61A1D24);
		textMid(g, v, 54, 82, 34, 12, INK, false);
		// engine
		String e = "Luminos Engine  |  " + t.optimizations() + " performance features on";
		int ew = textWidth(g, e, 12) + 80;
		pill(g, 36, 124, ew, 34, 0xE61A1D24);
		icon(g, "bolt", 50, 132, 18, STAR);
		textMid(g, e, 76, 124, 34, 12, INK, false);
		drawCircle(g, 36 + ew - 22, 141, 4, ac);
	}

	private void mono(Gfx g, String s, float x, float y, int color) {
		float cx = x;
		for (char c : s.toCharArray()) { String ch = String.valueOf(c); text(g, ch, cx + (MONO_ADV - textWidth(g, ch, 12)) / 2f, y, 12, color); cx += MONO_ADV; }
	}

	private void drawTopRight(Gfx g, Telemetry t) {
		int ac = accent();
		String ram = String.format("%.1f / %.1f GB", t.ramUsedMb() / 1024.0, t.ramMaxMb() / 1024.0);
		String line = "FPS: " + t.fps() + "   RAM: " + ram + "   Raw Input";
		int w = line.length() * MONO_ADV + 22 + (t.rawInput() ? 24 : 0) + 24;
		int x = 1920 - 36 - w, y = 28;
		pill(g, x, y, w, 44, 0xE61A1D24);
		mono(g, line, x + 16, y + 15, lerp(ac, 0xFFFFFFFF, 0.78f));
		if (t.rawInput()) icon(g, "check", x + 16 + line.length() * MONO_ADV + 8, y + 14, 16, GREEN);
		// quick join
		String qj = "Quick Join";
		int qw = textWidth(g, qj, 12) + 64, qx = 1920 - 36 - qw, qy = 82;
		boolean qh = hot(qx, qy, qw, 34);
		pill(g, qx, qy, qw, 34, qh ? 0xF222262F : 0xE61A1D24);
		icon(g, "play", qx + 16, qy + 9, 16, GREEN);
		textMid(g, qj, qx + 42, qy, 34, 12, INK, true);
		hits.add(new Hit(QUICK, qx, qy, qw, 34));
		// theme switcher
		String th = "Theme: " + themeName();
		int tw = textWidth(g, th, 12) + 56, tx = 1920 - 36 - tw, ty = 124;
		boolean thv = hot(tx, ty, tw, 34);
		pill(g, tx, ty, tw, 34, thv ? 0xF222262F : 0xE61A1D24);
		drawCircle(g, tx + 20, ty + 17, 6, ac);
		textMid(g, th, tx + 36, ty, 34, 12, INK, false);
		hits.add(new Hit(THEME, tx, ty, tw, 34));
	}

	// ------------------------------------------------------------------ emblem + wordmark
	private void drawEmblem(Gfx g) {
		int ac = accent();
		for (int i = 6; i >= 1; i--) drawCircle(g, 960, 206, 36 + i * 9, UiTheme.withAlpha(ac, 9 + (6 - i) * 2));
		if (!g.texture(TitleScene.LOGO, 924, 170, 72, 72, 64, 64)) drawCircle(g, 960, 206, 34, ac);
		int tw = spacedWidth(g, "LUMINOS", 40, 14);
		textSpaced(g, "LUMINOS", 960 - tw / 2f, 262, 40, INK, 14);
		String sub = "Open-source performance client  |  v" + dev.luminos.client.LuminosClient.VERSION;
		int sw = textWidth(g, sub, 12) + 32;
		drawRoundedRect(g, 960 - sw / 2, 318, sw, 28, 14, 0x66101318);
		drawRoundedBorder(g, 960 - sw / 2, 318, sw, 28, 14, 0x14FFFFFF);
		textCentered(g, sub, 960, 318, 28, 12, MUTE, true);
	}

	// ------------------------------------------------------------------ button stack
	private void card(Gfx g, String id, String icon, String label, String sub, String keycap, int x, int y, int w, int h, int px, boolean danger) {
		int ac = accent();
		boolean hov = hot(x, y, w, h) || (focus >= 0 && ORDER.get(focus).equals(id));
		int accent = danger ? CRIMSON : ac;
		if (hov) drawGlowRect(g, x, y, w, h, 12, accent, 5);
		drawRoundedRect(g, x, y, w, h, 12, hov ? (danger ? 0xF2301A22 : 0xF222262F) : 0xF21A1D24);
		drawRoundedBorder(g, x, y, w, h, 12, hov ? UiTheme.withAlpha(accent, 90) : 0x17FFFFFF);
		if (hov) drawRoundedRect(g, x, y + 10, 4, h - 20, 2, accent);
		int ix = x + (w >= 300 ? 20 : 14), isz = w >= 300 ? 22 : 18;
		icon(g, icon, ix, y + (h - isz) / 2f, isz, hov ? (danger ? CRIMSON : lerp(ac, 0xFFFFFFFF, 0.7f)) : MUTE);
		int lx = ix + isz + 14;
		if (sub == null) textMid(g, label, lx, y, h, px, hov ? (danger ? 0xFFFFB4C0 : 0xFFFFFFFF) : INK, true);
		else { textBold(g, label, lx, y + 7, px, hov ? 0xFFFFFFFF : INK); text(g, sub, lx, y + 7 + px + 3, 12, MUTE); }
		if (keycap != null) drawKeycap(g, keycap, x + w - 14 - Math.max(26, textWidth(g, keycap, 12) + 14), y + (h - 24) / 2, 24);
		hits.add(new Hit(id, x, y, w, h));
	}

	private void drawStack(Gfx g) {
		int x = 780, y = 380;
		card(g, SINGLE, "play", "Singleplayer", null, null, x, y, 360, 48, 16, false);
		card(g, MULTI, "globe", "Multiplayer", null, null, x, y + 58, 360, 48, 16, false);
		card(g, PANEL, "bolt", "Mods & Settings", null, "R-Shift", x, y + 116, 360, 48, 16, false);
		card(g, HUD, "target", "HUD Studio", null, "H", x, y + 174, 174, 44, 12, false);
		card(g, CAPES, "crown", "3D Capes", "Wardrobe", null, x + 186, y + 174, 174, 44, 12, false);
		card(g, OPTIONS, "gear", "Options", null, null, x, y + 228, 174, 42, 12, false);
		card(g, QUIT, "x", "Quit Game", null, null, x + 186, y + 228, 174, 42, 12, true);
	}

	private void drawFooter(Gfx g) {
		vGradient(g, 0, 1034, 1920, 46, 0x000E1013, 0xC00E1013, 2);
		text(g, "Luminos Client v" + dev.luminos.client.LuminosClient.VERSION + "  |  Open source. Native mixins, no embedded browser", 36, 1049, 12, 0xFF9AA2B8);
		String a = "Press", b = "or", c = "anytime to open the Luminos Mod Menu";
		int kw1 = Math.max(26, textWidth(g, "Right Shift", 12) + 14), kw2 = Math.max(26, textWidth(g, "Right Ctrl", 12) + 14);
		int total = textWidth(g, a, 12) + 10 + kw1 + 10 + textWidth(g, b, 12) + 10 + kw2 + 10 + textWidth(g, c, 12);
		float x = 1920 - 36 - total;
		text(g, a, x, 1049, 12, 0xFF9AA2B8); x += textWidth(g, a, 12) + 10;
		drawKeycap(g, "Right Shift", Math.round(x), 1044, 22); x += kw1 + 10;
		text(g, b, x, 1049, 12, 0xFF9AA2B8); x += textWidth(g, b, 12) + 10;
		drawKeycap(g, "Right Ctrl", Math.round(x), 1044, 22); x += kw2 + 10;
		text(g, c, x, 1049, 12, 0xFF9AA2B8);
	}

	// ------------------------------------------------------------------ input
	public boolean clickVirtual(float vx, float vy, int button) {
		if (button != 0) return false;
		for (Hit h : hits) if (h.contains(vx, vy)) { clickSound.run(); action.accept(h.id); return true; }
		return false;
	}

	public boolean click(double mx, double my, int button) { return clickVirtual(space.toVirtualX(mx), space.toVirtualY(my), button); }

	public boolean key(int code) {
		switch (code) {
			case 264, 258 -> { focus = Math.min(ORDER.size() - 1, focus + 1); return true; }   // Down, Tab
			case 265 -> { focus = Math.max(0, focus - 1); return true; }
			case 257, 335 -> { if (focus < 0) return false; action.accept(ORDER.get(focus)); return true; }
			case 72 -> { action.accept(HUD); return true; }
			default -> { return false; }
		}
	}
}
