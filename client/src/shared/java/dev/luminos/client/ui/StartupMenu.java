package dev.luminos.client.ui;

import dev.luminos.client.Gfx;
import dev.luminos.client.LuminosClient;
import dev.luminos.client.TitleScene;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

import static dev.luminos.client.ui.LuminosDrawPrimitives.*;
import static dev.luminos.client.ui.UiTheme.*;

/**
 * The Luminos startup screen in the virtual 1920x1080 space.
 *
 * <p>Layers: the custom night-sky artwork (mouse parallax, vignette, a still starfield), a translucent utility bar (brand, version, account,
 * engine telemetry, surface mode, language / options / quit), the hero lockup with the primary navigation stack, a quick-status card with the
 * preset switcher on the left and the character + cape card on the right.
 *
 * <p>No vanilla widgets exist; every control is painted and registered in the same call, so a click can only land on what is drawn.
 * The same class draws in the game and in the headless tests: it only ever talks to the Gfx interface.
 */
public final class StartupMenu {
	public static final String SINGLE = "single", MULTI = "multi", PANEL = "panel", HUD = "hud", CAPES = "capes", OPTIONS = "options", QUIT = "quit",
			QUICK = "quick", THEME = "theme", ENGINE = "engine", LANG = "lang", SURFACE = "surface", PRESET = "preset";
	/** Preset buttons shown on the left card: registry profile indexes (Competitive PvP, Skyblock / Modded, Cinematic). */
	public static final int[] PRESET_PROFILES = { 0, 2, 4 };
	private static final List<String> ORDER = List.of(SINGLE, MULTI, PANEL, HUD, ENGINE, CAPES);

	public record Telemetry(String user, String account, int fps, long ramUsedMb, long ramMaxMb, boolean rawInput, String mcVersion, String loader, int optimizations, int engineTotal) {}
	public record Hit(String id, int x, int y, int w, int h) {
		boolean contains(double px, double py) { return px >= x && px < x + w && py >= y && py < y + h; }
	}

	private final Consumer<String> action;
	private Runnable clickSound = () -> {};
	private final List<Hit> hits = new ArrayList<>();
	private float vmx = -1, vmy = -1, px, py;
	private int focus = -1;
	private LuminosUiScaler.Space space = LuminosUiScaler.compute(LuminosUiScaler.VW, LuminosUiScaler.VH);
	private String tip;
	private int tipX, tipY;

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
		tip = null;

		// 1. artwork with eased parallax (+-14 px horizontal, +-8 px vertical in virtual space), drawn across the whole window
		float tx = vmx < 0 ? 0 : ((vmx / LuminosUiScaler.VW) - .5f) * 2f * 14f, ty = vmy < 0 ? 0 : ((vmy / LuminosUiScaler.VH) - .5f) * 2f * 8f;
		px += (tx - px) * 0.12f; py += (ty - py) * 0.12f;
		g.fill(0, 0, g.width(), g.height(), 0xFF0E1013);
		float sc = space.scale();
		int padX = Math.round(28 * sc), padY = Math.round(16 * sc);
		if (!g.cover(TitleScene.BG, TitleScene.BG_W, TitleScene.BG_H, Math.round(-padX + px * sc), Math.round(-padY + py * sc), g.width() + 2 * padX, g.height() + 2 * padY))
			vGradient(g, 0, 0, g.width(), g.height(), 0xFF141A2B, 0xFF0A0C12, 2);
		int top = Math.round(g.height() * 0.34f), side = Math.round(g.width() * 0.22f);
		vGradient(g, 0, 0, g.width(), top, 0xA80E1013, 0x000E1013, 1);
		vGradient(g, 0, g.height() - top, g.width(), top, 0x000E1013, 0xB80E1013, 1);
		hGradient(g, 0, 0, side, g.height(), 0xD80E1013, 0x000E1013, 1);
		hGradient(g, g.width() - side, 0, side, g.height(), 0x000E1013, 0xD80E1013, 1);

		space = LuminosUiScaler.beginVirtualSpace(g);
		drawStars(g);
		drawBar(g, t);
		drawHero(g);
		drawStack(g, t);
		drawStatusCard(g, t);
		drawCharacterCard(g, t);
		drawFooter(g);
		if (tip != null) {
			int w = textWidth(g, tip, 12) + 24, x = Math.max(8, Math.min(1920 - w - 8, tipX - w / 2)), y = tipY;
			drawRoundedRect(g, x, y, w, 28, 8, 0xF2101318);
			drawRoundedBorder(g, x, y, w, 28, 8, 0x22FFFFFF);
			textCentered(g, tip, x + w / 2f, y, 28, 12, INK, false);
		}
		LuminosUiScaler.endVirtualSpace(g);
	}

	// ------------------------------------------------------------------ atmosphere
	/** A still, deterministic starfield in the sky (upper 55 %), faded out toward the horizon so it never competes with the UI. */
	private void drawStars(Gfx g) {
		long s = 0x5EEDL;
		for (int i = 0; i < 90; i++) {
			s = s * 6364136223846793005L + 1442695040888963407L;
			int x = (int) ((s >>> 33) % 1920);
			s = s * 6364136223846793005L + 1442695040888963407L;
			int y = (int) ((s >>> 33) % 600);
			s = s * 6364136223846793005L + 1442695040888963407L;
			int a = 40 + (int) ((s >>> 40) % 90), size = (i % 11 == 0) ? 3 : 2;
			if (x > 700 && x < 1220 && y > 150 && y < 700) continue;   // keep the hero clean
			g.fill(x, y, x + size, y + size, UiTheme.withAlpha(0xFFDCE8FF, Math.round(a * (1f - y / 700f))));
		}
	}

	// ------------------------------------------------------------------ surfaces
	private void panel(Gfx g, int x, int y, int w, int h, int r, int fill) {
		if (glass()) drawShadow(g, x, y, w, h, r, 18, 10, 120);
		drawRoundedRect(g, x, y, w, h, r, surf(fill, 0xCC));
		if (glass()) g.fill(x + r, y, x + w - r, y + 1, 0x26FFFFFF);
		drawRoundedBorder(g, x, y, w, h, r, glass() ? 0x1CFFFFFF : 0x14FFFFFF);
	}

	private void pill(Gfx g, int x, int y, int w, int h, int fill) {
		int r = Math.min(h / 2, 14);
		drawRoundedRect(g, x, y, w, h, r, surf(fill, 0xC8));
		drawRoundedBorder(g, x, y, w, h, r, 0x16FFFFFF);
	}

	private void iconButton(Gfx g, String id, String icon, String label, int x, int y, boolean danger) {
		boolean hov = hot(x, y, 40, 40);
		pill(g, x, y, 40, 40, hov ? (danger ? 0xF2301A22 : 0xF222262F) : 0xE61A1D24);
		icon(g, icon, x + 10, y + 10, 20, hov ? (danger ? 0xFFFFB4C0 : INK) : MUTE);
		if (hov) { tip = label; tipX = x + 20; tipY = y + 48; }
		hits.add(new Hit(id, x, y, 40, 40));
	}

	/** A 8x8 default player head from rectangles: the real skin is not reachable through {@link Gfx}. */
	private void head(Gfx g, int x, int y, int size) {
		int u = size / 8;
		g.fill(x, y, x + 8 * u, y + 8 * u, 0xFFB98A68);
		g.fill(x, y, x + 8 * u, y + 2 * u, 0xFF3A2A20);
		g.fill(x, y + 2 * u, x + u, y + 3 * u, 0xFF3A2A20);
		g.fill(x + 7 * u, y + 2 * u, x + 8 * u, y + 3 * u, 0xFF3A2A20);
		g.fill(x + u, y + 4 * u, x + 3 * u, y + 5 * u, 0xFFFFFFFF);
		g.fill(x + 5 * u, y + 4 * u, x + 7 * u, y + 5 * u, 0xFFFFFFFF);
		g.fill(x + 2 * u, y + 4 * u, x + 3 * u, y + 5 * u, 0xFF2B4BFF);
		g.fill(x + 5 * u, y + 4 * u, x + 6 * u, y + 5 * u, 0xFF2B4BFF);
		g.fill(x + 3 * u, y + 6 * u, x + 5 * u, y + 7 * u, 0xFF8C5E44);
	}

	// ------------------------------------------------------------------ utility bar
	private void drawBar(Gfx g, Telemetry t) {
		int ac = accent();
		g.fill(0, 0, 1920, 76, glass() ? 0x8C101318 : 0xFF101318);
		g.fill(0, 76, 1920, 77, 0x1AFFFFFF);

		// left: emblem, product badge, Minecraft version
		if (!g.texture(TitleScene.LOGO, 28, 20, 36, 36, 64, 64)) drawCircle(g, 46, 38, 16, ac);
		String badge = "LUMINOS CLIENT v" + LuminosClient.VERSION;
		int bw = textWidth(g, badge, 12) + 32;
		pill(g, 74, 16, bw, 44, 0xE61A1D24);
		textMid(g, badge, 90, 16, 44, 12, INK, true);
		String mc = "Minecraft " + t.mcVersion();
		int mw = textWidth(g, mc, 12) + 32;
		pill(g, 74 + bw + 10, 16, mw, 44, 0xE61A1D24);
		drawCircle(g, 74 + bw + 24, 38, 3.5f, ac);
		textMid(g, mc, 74 + bw + 34, 16, 44, 12, MUTE, false);

		// centre: active account + engine telemetry
		String name = t.user().isEmpty() ? "Player" : t.user();
		int aw = 52 + Math.max(textWidth(g, name, 12), textWidth(g, "Online", 12) + 14) + 22;
		String eng = "Native Engine  |  " + t.optimizations() + "/" + t.engineTotal() + " Active  |  " + surfaceName();
		int ew = 40 + textWidth(g, eng, 12) + 20;
		int cx = 960 - (aw + 12 + ew) / 2;
		pill(g, cx, 16, aw, 44, 0xE61A1D24);
		head(g, cx + 8, 24, 24);
		textBold(g, name, cx + 42, 22, 12, INK);
		drawCircle(g, cx + 47, 47, 3.5f, GREEN);
		text(g, "Online", cx + 56, 41, 12, MUTE);
		int ex = cx + aw + 12;
		pill(g, ex, 16, ew, 44, 0xE61A1D24);
		icon(g, "bolt", ex + 14, 28, 18, STAR);
		textMid(g, eng, ex + 40, 16, 44, 12, INK, false);

		// right: surface mode toggle, language, options, quit
		int x = 1920 - 28 - 40;
		iconButton(g, QUIT, "x", "Quit Game", x, 18, true);
		x -= 48;
		iconButton(g, OPTIONS, "gear", "Minecraft Options", x, 18, false);
		x -= 48;
		iconButton(g, LANG, "globe", "Language", x, 18, false);
		int sw1 = textWidth(g, "Soft Glass", 12) + 30, sw2 = textWidth(g, "Matte Solid", 12) + 30, sw = sw1 + sw2 + 8;
		int sx = x - 14 - sw;
		boolean sh = hot(sx, 18, sw, 40);
		pill(g, sx, 18, sw, 40, sh ? 0xF222262F : 0xE61A1D24);
		boolean gl = glass();
		drawRoundedRect(g, sx + 4 + (gl ? 0 : sw1), 22, gl ? sw1 : sw2, 32, 12, UiTheme.withAlpha(ac, 70));
		drawRoundedBorder(g, sx + 4 + (gl ? 0 : sw1), 22, gl ? sw1 : sw2, 32, 12, UiTheme.withAlpha(ac, 120));
		textCentered(g, "Soft Glass", sx + 4 + sw1 / 2f, 22, 32, 12, gl ? INK : MUTE, gl);
		textCentered(g, "Matte Solid", sx + 4 + sw1 + sw2 / 2f, 22, 32, 12, gl ? MUTE : INK, !gl);
		if (sh) { tip = "Switch surface style"; tipX = sx + sw / 2; tipY = 66; }
		hits.add(new Hit(SURFACE, sx, 18, sw, 40));
	}

	// ------------------------------------------------------------------ hero
	private void drawHero(Gfx g) {
		int ac = accent();
		for (int i = 9; i >= 1; i--) drawCircle(g, 960, 250, 50 + i * 12, UiTheme.withAlpha(ac, 6 + (9 - i) * 2));
		if (!g.texture(TitleScene.LOGO, 912, 202, 96, 96, 64, 64)) drawCircle(g, 960, 250, 46, ac);
		int tw = spacedWidth(g, "LUMINOS", 44, 14);
		textSpaced(g, "LUMINOS", 960 - tw / 2f, 318, 44, INK, 14);
		String sub = "Fabric Performance & Visual Suite";
		int sw = textWidth(g, sub, 12) + 36;
		pill(g, 960 - sw / 2, 380, sw, 28, 0xB8101318);
		textCentered(g, sub, 960, 380, 28, 12, lerp(MUTE, INK, 0.4f), false);
	}

	// ------------------------------------------------------------------ navigation stack
	private void card(Gfx g, String id, String icon, String label, String sub, String keycap, int x, int y, int w, int h, int px, boolean danger) {
		int ac = accent();
		boolean hov = hot(x, y, w, h) || (focus >= 0 && ORDER.get(focus).equals(id));
		int lift = hov ? -2 : 0;
		y += lift;
		int accent = danger ? CRIMSON : ac;
		if (hov) drawGlowRect(g, x, y, w, h, 12, accent, 5);
		drawRoundedRect(g, x, y, w, h, 12, surf(hov ? 0xF222262F : 0xF21A1D24, 0xD0));
		if (glass()) g.fill(x + 12, y, x + w - 12, y + 1, hov ? 0x40FFFFFF : 0x22FFFFFF);
		drawRoundedBorder(g, x, y, w, h, 12, hov ? UiTheme.withAlpha(accent, 110) : 0x17FFFFFF);
		if (hov) drawRoundedRect(g, x, y + 10, 4, h - 20, 2, accent);
		int isz = w >= 300 ? 24 : 20, ix = x + (w >= 300 ? 22 : 16);
		icon(g, icon, ix, y + (h - isz) / 2f, isz, hov ? lerp(ac, 0xFFFFFFFF, 0.7f) : MUTE);
		int lx = ix + isz + 14;
		int tw = x + w - 12 - lx - (keycap != null ? 44 : 0);
		if (sub == null) textMid(g, fit(g, label, px, tw), lx, y, h, px, hov ? 0xFFFFFFFF : INK, true);
		else { textBold(g, fit(g, label, px, tw), lx, y + (h - px - 15) / 2f, px, hov ? 0xFFFFFFFF : INK); text(g, fit(g, sub, 12, tw), lx, y + (h - px - 15) / 2f + px + 5, 12, MUTE); }
		if (keycap != null) drawKeycap(g, keycap, x + w - 12 - Math.max(26, textWidth(g, keycap, 12) + 14), y + (h - 24) / 2, 24);
		hits.add(new Hit(id, x, y - lift, w, h));
	}

	private void drawStack(Gfx g, Telemetry t) {
		int x = 740, y = 440;
		card(g, SINGLE, "play", "Singleplayer", "Worlds and saves", null, x, y, 440, 58, 17, false);
		card(g, MULTI, "globe", "Multiplayer", "Servers and Quick Join", null, x, y + 68, 440, 58, 17, false);
		card(g, PANEL, "bolt", "Luminos Mods", "Mod menu  |  R-Shift", null, x, y + 136, 215, 54, 14, false);
		card(g, HUD, "target", "HUD Studio", "Edit layout  |  H", null, x + 225, y + 136, 215, 54, 14, false);
		card(g, ENGINE, "chip", "Native Engine", t.optimizations() + " of " + t.engineTotal() + " on", null, x, y + 200, 215, 54, 14, false);
		card(g, CAPES, "crown", "Wardrobe & Capes", "3D capes", null, x + 225, y + 200, 215, 54, 14, false);
	}

	// ------------------------------------------------------------------ left: quick status + presets
	private void statRow(Gfx g, String icon, String label, String value, int x, int y, int w) {
		drawRoundedRect(g, x, y, 34, 34, 9, lerp(ICONBOX, accent(), 0.30f));
		icon(g, icon, x + 8, y + 8, 18, INK);
		text(g, label, x + 46, y + 2, 12, MUTE);
		textBold(g, value, x + 46, y + 18, 14, INK);
	}

	private void drawStatusCard(Gfx g, Telemetry t) {
		int x = 96, y = 330, w = 340, h = 392, ac = accent();
		panel(g, x, y, w, h, 16, 0xE61A1D24);
		textBold(g, "Quick status", x + 22, y + 20, 15, INK);
		g.fill(x + 22, y + 46, x + w - 22, y + 47, LINE);
		int ry = y + 62;
		statRow(g, "hud", "Active Modules", LuminosModuleRegistry.ALL.size() + " Ready  (" + LuminosModuleRegistry.enabledCount() + " on)", x + 22, ry, w);
		statRow(g, "cube", "Bundled Performance Stack", BundledStack.ALL.size() + " Active", x + 22, ry + 52, w);
		statRow(g, "chip", "Native Engine", t.optimizations() + " of " + t.engineTotal() + " features on", x + 22, ry + 104, w);
		g.fill(x + 22, ry + 156, x + w - 22, ry + 157, LINE);
		text(g, "Preset", x + 22, ry + 170, 12, MUTE);
		int by = ry + 194, cur = LuminosModuleRegistry.profileIndex();
		for (int i = 0; i < PRESET_PROFILES.length; i++) {
			int idx = PRESET_PROFILES[i], yy = by + i * 48, bw = w - 44;
			boolean on = cur == idx, hov = hot(x + 22, yy, bw, 40);
			drawRoundedRect(g, x + 22, yy, bw, 40, 10, on ? UiTheme.withAlpha(ac, 52) : hov ? 0x22FFFFFF : 0x0FFFFFFF);
			drawRoundedBorder(g, x + 22, yy, bw, 40, 10, on ? UiTheme.withAlpha(ac, 150) : 0x14FFFFFF);
			drawRing(g, x + 42, yy + 20, 7, 2, on ? lerp(ac, 0xFFFFFFFF, 0.5f) : DIM);
			if (on) drawCircle(g, x + 42, yy + 20, 3.5f, lerp(ac, 0xFFFFFFFF, 0.5f));
			textMid(g, LuminosModuleRegistry.PROFILES[idx], x + 62, yy, 40, 13, on ? INK : MUTE, on);
			hits.add(new Hit(PRESET + idx, x + 22, yy, bw, 40));
		}
	}

	// ------------------------------------------------------------------ right: character + cape
	private void drawCharacterCard(Gfx g, Telemetry t) {
		int x = 1484, y = 330, w = 340, h = 440, ac = accent();
		panel(g, x, y, w, h, 16, 0xE61A1D24);
		textBold(g, "Your character", x + 22, y + 20, 15, INK);
		g.fill(x + 22, y + 46, x + w - 22, y + 47, LINE);
		for (int i = 6; i >= 1; i--) drawCircle(g, x + w / 2f, y + 170, 40 + i * 14, UiTheme.withAlpha(ac, 8 + (6 - i)));
		int sel = ModMenuPanel.capeIndex();
		ModMenuPanel.drawCapeFigure(g, ModMenuPanel.capeFile(sel), x + w / 2, y + 62, 7);
		String name = ModMenuPanel.CAPE_NAMES[sel];
		textCentered(g, fit(g, name, 15, w - 44), x + w / 2f, y + 300, 18, 15, INK, true);
		textCentered(g, ModMenuPanel.capeFile(sel).endsWith("3d") ? "3D cape equipped" : "Cape equipped", x + w / 2f, y + 322, 14, 12, MUTE, false);
		String preset = LuminosModuleRegistry.PROFILES[LuminosModuleRegistry.profileIndex()];
		int pw = textWidth(g, preset, 12) + 56;
		pill(g, x + (w - pw) / 2, y + 350, pw, 30, 0xB8101318);
		icon(g, "bolt", x + (w - pw) / 2 + 12, y + 357, 16, STAR);
		textMid(g, preset, x + (w - pw) / 2 + 36, y + 350, 30, 12, INK, false);
		int bx = x + 22, by = y + h - 60, bw = w - 44;
		boolean hov = hot(bx, by, bw, 42);
		drawRoundedRect(g, bx, by, bw, 42, 10, hov ? lerp(ac, 0xFFFFFFFF, 0.12f) : ac);
		textCentered(g, "Change Cape / Skin", bx + bw / 2f, by, 42, 13, 0xFFFFFFFF, true);
		hits.add(new Hit(CAPES + ":change", bx, by, bw, 42));
	}

	private void drawFooter(Gfx g) {
		vGradient(g, 0, 1034, 1920, 46, 0x000E1013, 0xC00E1013, 2);
		text(g, "Luminos Client v" + LuminosClient.VERSION + "  |  Open source. Native mixins, no embedded browser", 36, 1049, 12, 0xFF9AA2B8);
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
		for (Hit h : hits) if (h.contains(vx, vy)) { clickSound.run(); action.accept(h.id.equals(CAPES + ":change") ? CAPES : h.id); return true; }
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
