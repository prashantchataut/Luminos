package dev.luminos.client.ui;

import dev.luminos.client.Config;
import dev.luminos.client.Gfx;
import dev.luminos.client.TitleScene;
import dev.luminos.client.ui.LuminosModuleRegistry.Kind;
import dev.luminos.client.ui.LuminosModuleRegistry.Module;
import dev.luminos.client.ui.LuminosModuleRegistry.Setting;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import static dev.luminos.client.ui.LuminosDrawPrimitives.*;
import static dev.luminos.client.ui.UiTheme.*;

/**
 * The in-game mod menu (Right Shift / Right Ctrl), laid out in the virtual 1920x1080 space ({@link LuminosUiScaler}).
 *
 * <p>One modal, one {@link Region} list. Every interactive rectangle is registered while it is drawn, in the same call, with the exact
 * rectangle it was painted at; the list is rebuilt every frame and searched back-to-front, so a click can only reach what the player sees.
 *
 * <p><b>Click separation (no screen pop-out).</b> A module card has four regions: the toggle switch (flips the module in place), the
 * favourite star (flips the favourite in place), the gear and the card body (both open the inline settings pane of the same modal).
 * Nothing in this class opens a Minecraft screen except the two explicit callbacks passed to the constructor (Close, Edit HUD).
 * Rectangles inside the scrolling viewport are only hit while the pointer is inside {@code 174..970}.
 */
public final class OneConfigPanel {
	public enum Section {
		ALL("All Mods", "grid"), HUD("HUD (Evergreen)", "hud"), RENDER("Render & Visual", "sun"), PVP("PvP & Combat", "sword"), QOL("Player & QoL", "user"),
		CAPES("Capes & Cosmetics", "crown"), FAVORITES("Favorites", "star"), KEYBINDS("Keybinds", "keyboard");
		public final String label, icon;
		Section(String l, String i) { label = l; icon = i; }
	}

	/** One clickable rectangle exactly as drawn. */
	public interface Act { void run(float vx, float vy, int button); }
	public record Region(String key, int x, int y, int w, int h, boolean scrolled, Act click, Act right, Act drag) {
		boolean hit(float vx, float vy) { return vx >= x && vx < x + w && vy >= y && vy < y + h; }
	}

	// geometry (virtual px)
	public static final int MX = 240, MY = 110, MW = 1440, MH = 860, SIDE_W = 240, HEAD_H = 64;
	public static final int CX = 480, CY = 174, CW = 1200, CH = 796, VIEW_TOP = 174, VIEW_BOT = 970;
	public static final int CARD_W = 376, CARD_H = 96, GAP = 18;
	private static final String[] CAPE_FILES = { "eclipse-monarch-3d", "luminos-original-moon", "void-dragon-3d", "crimson-ronin-3d", "404-skill-not-found", "touch-grass-3d", "job-application", "ball-knowledge-tactician", "sakura-nightfall-3d", "cobalt-prism-3d" };
	public static final String[] CAPE_NAMES = { "Eclipse Monarch", "Luminos Original Moon", "Void Dragon", "Crimson Ronin", "404 Skill Not Found", "Touch Grass", "Job Application", "Ball Knowledge Tactician", "Sakura Nightfall", "Cobalt Prism" };
	private static final int[] SWATCHES = { 0xFF5B7CFF, 0xFF38BDF8, 0xFF34D399, 0xFFF43F5E, 0xFFFBBF24, 0xFFA855F7, 0xFFFFFFFF, 0xFF0E1013 };

	private final Runnable close, openEditor;
	private Runnable clickSound = () -> {};
	private final List<Region> regions = new ArrayList<>();
	private final Map<String, int[]> rects = new LinkedHashMap<>();
	private final Map<String, Float> anim = new HashMap<>();
	private final StringBuilder query = new StringBuilder();

	private Section section = Section.ALL;
	private boolean searchFocused;
	private float scroll, maxScroll, subScroll, subMax;
	private Module active;
	private Module recMod;
	private Setting recSet;
	private Act dragging;
	private boolean dirty;
	private float vmx = -1, vmy = -1;
	private LuminosUiScaler.Space space = LuminosUiScaler.compute(LuminosUiScaler.VW, LuminosUiScaler.VH);
	private String status = "";

	public OneConfigPanel(Runnable close, Runnable openEditor) { this.close = close; this.openEditor = openEditor; }

	public void setClickSound(Runnable r) { clickSound = r == null ? () -> {} : r; }

	// ------------------------------------------------------------------ state accessors (also what the tests drive)
	public Section section() { return section; }
	public Module activeSettingsModule() { return active; }
	public String query() { return query.toString(); }
	public boolean searchFocused() { return searchFocused; }
	public boolean recording() { return recSet != null; }
	public int[] rect(String key) { return rects.get(key); }
	public List<Region> regions() { return regions; }
	public float scrollPx() { return scroll; }
	public float maxScrollPx() { return maxScroll; }
	public LuminosUiScaler.Space space() { return space; }

	public void focusSearch() { searchFocused = true; }
	public void setSection(Section s) { section = s; scroll = 0; active = null; recSet = null; }
	public void setQuery(String q) { query.setLength(0); query.append(q); scroll = 0; }
	public void openSettings(Module m) { active = m; subScroll = 0; recSet = null; status = ""; }
	public void openSettings(String id) { Module m = LuminosModuleRegistry.byId(id); if (m != null) { if (section == Section.CAPES || section == Section.KEYBINDS) section = Section.ALL; openSettings(m); } }
	/** Scrolls the grid so this module's card is on screen (switching to All Mods and clearing the search if needed). */
	public void revealModule(String id) {
		if (active != null) backToMods();
		if (section == Section.CAPES || section == Section.KEYBINDS || visibleModules().stream().noneMatch(m -> m.id.equals(id))) { section = Section.ALL; query.setLength(0); }
		List<Module> l = visibleModules();
		for (int i = 0; i < l.size(); i++) if (l.get(i).id.equals(id)) { scroll = Math.max(0, 56 + (i / 3) * (CARD_H + GAP) - 120); return; }
	}

	public void backToMods() { active = null; recSet = null; }

	/** Modules shown by the current section and search. Search matches module names, descriptions, categories AND setting labels. */
	public List<Module> visibleModules() {
		String q = query.toString().trim().toLowerCase(Locale.ROOT);
		List<Module> src = switch (section) {
			case HUD -> LuminosModuleRegistry.inCat(LuminosModuleRegistry.Cat.HUD);
			case RENDER -> LuminosModuleRegistry.inCat(LuminosModuleRegistry.Cat.RENDER);
			case PVP -> LuminosModuleRegistry.inCat(LuminosModuleRegistry.Cat.PVP);
			case QOL -> LuminosModuleRegistry.inCat(LuminosModuleRegistry.Cat.QOL);
			case FAVORITES -> LuminosModuleRegistry.favorites();
			case ALL -> LuminosModuleRegistry.ALL;
			default -> List.of();
		};
		List<Module> out = new ArrayList<>();
		for (Module m : src) if (m.matches(q)) out.add(m);
		return out;
	}

	private int count(Section s) {
		return switch (s) {
			case ALL -> LuminosModuleRegistry.ALL.size();
			case HUD -> LuminosModuleRegistry.inCat(LuminosModuleRegistry.Cat.HUD).size();
			case RENDER -> LuminosModuleRegistry.inCat(LuminosModuleRegistry.Cat.RENDER).size();
			case PVP -> LuminosModuleRegistry.inCat(LuminosModuleRegistry.Cat.PVP).size();
			case QOL -> LuminosModuleRegistry.inCat(LuminosModuleRegistry.Cat.QOL).size();
			case CAPES -> CAPE_FILES.length;
			case FAVORITES -> LuminosModuleRegistry.favorites().size();
			case KEYBINDS -> keybindRows().size();
		};
	}

	// ------------------------------------------------------------------ render
	private float eased(String key, boolean target) {
		float t = target ? 1f : 0f, cur = anim.getOrDefault(key, t);
		cur += (t - cur) * 0.35f;
		if (Math.abs(t - cur) < 0.02f) cur = t;
		anim.put(key, cur);
		return cur;
	}

	private void region(String key, int x, int y, int w, int h, boolean scrolled, Act click) { region(key, x, y, w, h, scrolled, click, null, null); }

	private void region(String key, int x, int y, int w, int h, boolean scrolled, Act click, Act right, Act drag) {
		regions.add(new Region(key, x, y, w, h, scrolled, click, right, drag));
		rects.put(key, new int[] { x, y, w, h });
	}

	private boolean hot(int x, int y, int w, int h, boolean scrolled) {
		return vmx >= x && vmx < x + w && vmy >= y && vmy < y + h && (!scrolled || (vmy >= VIEW_TOP && vmy < VIEW_BOT));
	}

	public void render(Gfx g, int mouseX, int mouseY) {
		g.fill(0, 0, g.width(), g.height(), SCRIM);   // world dim covers the whole window, letterbox included
		space = LuminosUiScaler.beginVirtualSpace(g);
		vmx = space.toVirtualX(mouseX);
		vmy = space.toVirtualY(mouseY);
		regions.clear();
		rects.clear();

		drawShadow(g, MX, MY, MW, MH, 16, 18, 10, 150);
		drawRoundedRect(g, MX, MY, MW, MH, 16, BG);
		g.clip(MX, MY, MX + SIDE_W, MY + MH);
		drawRoundedRect(g, MX, MY, MW, MH, 16, SIDEBAR);
		g.unclip();
		g.clip(MX + SIDE_W, MY, MX + MW, MY + HEAD_H);
		drawRoundedRect(g, MX, MY, MW, MH, 16, HEADER);
		g.unclip();
		g.fill(MX + SIDE_W, MY + HEAD_H, MX + MW, MY + HEAD_H + 1, LINE);
		g.fill(MX + SIDE_W - 1, MY, MX + SIDE_W, MY + MH, LINE);

		drawSidebar(g);
		drawHeader(g);
		g.clip(CX, VIEW_TOP, CX + CW, VIEW_BOT);
		if (active != null) drawSubSettings(g);
		else if (section == Section.CAPES) drawCapes(g);
		else if (section == Section.KEYBINDS) drawKeybinds(g);
		else drawGrid(g);
		g.unclip();
		drawRoundedBorder(g, MX, MY, MW, MH, 16, EDGE);
		LuminosUiScaler.endVirtualSpace(g);
	}

	// ------------------------------------------------------------------ sidebar
	private void drawSidebar(Gfx g) {
		int ac = accent();
		if (!g.texture(TitleScene.LOGO, MX + 20, MY + 18, 28, 28, 64, 64)) drawCircle(g, MX + 34, MY + 32, 14, ac);
		textBold(g, "LUMINOS", MX + 58, MY + 12, 16, INK);
		drawBadge(g, "ONECONFIG UI", MX + 58, MY + 33, 18, 0xFFFFFFFF, UiTheme.withAlpha(ac, 190));
		g.fill(MX, MY + HEAD_H, MX + SIDE_W - 1, MY + HEAD_H + 1, LINE);

		int y = MY + HEAD_H + 16;
		for (Section s : Section.values()) {
			int x = MX + 12, w = SIDE_W - 24, h = 40;
			boolean on = s == section && (active == null || true), hov = hot(x, y, w, h, false);
			float a = eased("nav:" + s, on);
			if (a > 0.01f) drawRoundedRect(g, x, y, w, h, 8, UiTheme.withAlpha(ac, Math.round(36 * a)));
			else if (hov) drawRoundedRect(g, x, y, w, h, 8, 0x0DFFFFFF);
			if (on) drawRoundedRect(g, x, y + 9, 3, h - 18, 2, ac);
			int ink = on ? INK : hov ? 0xFFC9CFE6 : MUTE;
			icon(g, s.icon.equals("grid") ? "hud" : s.icon, x + 12, y + 12, 16, on ? lerp(MUTE, ac, 0.65f) : ink);
			textMid(g, s.label, x + 36, y, h, 12, ink, on);
			String n = String.valueOf(count(s));
			int pw = Math.max(24, textWidth(g, n, 12) + 12);
			drawRoundedRect(g, x + w - pw - 8, y + 9, pw, 22, 11, on ? UiTheme.withAlpha(ac, 70) : 0x14FFFFFF);
			textCentered(g, n, x + w - pw / 2f - 8, y + 9, 22, 12, on ? INK : MUTE, true);
			final Section target = s;
			region("nav:" + s.name(), x, y, w, h, false, (vx, vy, b) -> setSection(target));
			y += 44;
		}

		// footer: state summary + the prominent Edit HUD Layout button
		int fy = MY + MH - 16 - 42 - 74;
		text(g, "Luminos Client v5.0.0", MX + 24, fy, 12, MUTE);
		text(g, LuminosModuleRegistry.enabledCount() + " of " + LuminosModuleRegistry.ALL.size() + " modules enabled", MX + 24, fy + 20, 12, DIM);
		text(g, "Theme: " + themeName(), MX + 24, fy + 40, 12, DIM);
		int bx = MX + 12, by = MY + MH - 16 - 42, bw = SIDE_W - 24;
		boolean hov = hot(bx, by, bw, 42, false);
		if (hov) drawGlowRect(g, bx, by, bw, 42, 10, ac, 5);
		drawRoundedRect(g, bx, by, bw, 42, 10, hov ? lerp(ac, 0xFFFFFFFF, 0.12f) : ac);
		icon(g, "target", bx + 16, by + 12, 18, 0xFFFFFFFF);
		textMid(g, "Edit HUD Layout", bx + 44, by, 42, 12, 0xFFFFFFFF, true);
		drawKeycap(g, "H", bx + bw - 40, by + 9, 22);
		region("editHud", bx, by, bw, 42, false, (vx, vy, b) -> openEditor.run());
	}

	// ------------------------------------------------------------------ header
	private void drawHeader(Gfx g) {
		int ac = accent();
		int sx = CX + 20, sy = MY + 13, sw = 460, sh = 38;
		drawRoundedRect(g, sx, sy, sw, sh, 10, INPUT);
		drawRoundedBorder(g, sx, sy, sw, sh, 10, searchFocused ? ac : EDGE);
		if (searchFocused) drawRoundedBorder(g, sx - 1, sy - 1, sw + 2, sh + 2, 11, UiTheme.withAlpha(ac, 60));
		icon(g, "search", sx + 14, sy + 10, 18, searchFocused ? INK : MUTE);
		String shown = query.length() == 0
				? "Search " + LuminosModuleRegistry.ALL.size() + " mods, HUDs, or settings..."
				: fit(g, query.toString(), 12, sw - 130);
		textMid(g, shown, sx + 44, sy, sh, 12, query.length() == 0 ? DIM : INK, false);
		if (searchFocused) g.fill(sx + 44 + (query.length() == 0 ? 0 : textWidth(g, shown, 12) + 2), sy + 10, sx + 46 + (query.length() == 0 ? 0 : textWidth(g, shown, 12) + 2), sy + sh - 10, ac);
		drawKeycap(g, "Ctrl+K", sx + sw - 70, sy + 8, 22);
		region("search", sx, sy, sw, sh, false, (vx, vy, b) -> searchFocused = true);

		int px = sx + sw + 16, pw = 300;
		boolean ph = hot(px, sy, pw, sh, false);
		drawRoundedRect(g, px, sy, pw, sh, 10, ph ? HOVER : INPUT);
		drawRoundedBorder(g, px, sy, pw, sh, 10, EDGE);
		text(g, "Profile", px + 14, sy + 13, 12, MUTE);
		textMid(g, LuminosModuleRegistry.PROFILES[LuminosModuleRegistry.profileIndex()], px + 70, sy, sh, 12, INK, true);
		fillPolygon(g, new float[] { px + pw - 28, sy + 15, px + pw - 14, sy + 15, px + pw - 21, sy + 23 }, MUTE);
		region("profile", px, sy, pw, sh, false, (vx, vy, b) -> LuminosModuleRegistry.applyProfile(LuminosModuleRegistry.profileIndex() + (b == 1 ? -1 : 1)), (vx, vy, b) -> LuminosModuleRegistry.applyProfile(LuminosModuleRegistry.profileIndex() - 1), null);

		int cx = MX + MW - 16 - 36, cy = MY + 14;
		boolean ch = hot(cx, cy, 36, 36, false);
		drawRoundedRect(g, cx, cy, 36, 36, 10, ch ? 0xFF3A2128 : INPUT);
		drawRoundedBorder(g, cx, cy, 36, 36, 10, ch ? 0x66F43F5E : EDGE);
		icon(g, "x", cx + 10, cy + 10, 16, ch ? CRIMSON : MUTE);
		region("close", cx, cy, 36, 36, false, (vx, vy, b) -> close.run());
	}

	// ------------------------------------------------------------------ module grid
	private void drawGrid(Gfx g) {
		List<Module> mods = visibleModules();
		int rows = (mods.size() + 2) / 3, top = 56;
		float total = top + rows * (CARD_H + GAP) + GAP;
		maxScroll = Math.max(0, total - CH);
		scroll = Math.max(0, Math.min(maxScroll, scroll));
		float oy = VIEW_TOP - scroll;
		int enabled = 0;
		for (Module m : mods) if (m.enabled()) enabled++;
		textBold(g, section.label, CX + GAP + 4, oy + 16, 16, INK);
		text(g, mods.size() + " modules  |  " + enabled + " enabled" + (query.length() > 0 ? "  |  filtered by \"" + fit(g, query.toString(), 12, 200) + "\"" : ""), CX + GAP + 4 + textWidth(g, section.label, 16) + 18, oy + 20, 12, MUTE);
		if (mods.isEmpty()) {
			icon(g, section == Section.FAVORITES ? "star-o" : "search", 1080, 470, 48, DIM);
			String t = section == Section.FAVORITES ? "No favorites yet" : "No modules match your search";
			textCentered(g, t, 1080, 530, 24, 16, MUTE, true);
			textCentered(g, section == Section.FAVORITES ? "Click the star on any module card to pin it here." : "Try a module name, a category, or a setting such as \"scale\".", 1080, 560, 24, 12, DIM, false);
			return;
		}
		for (int i = 0; i < mods.size(); i++) {
			int x = CX + GAP + (i % 3) * (CARD_W + GAP), y = Math.round(oy + top + (i / 3) * (CARD_H + GAP));
			if (y + CARD_H < VIEW_TOP || y > VIEW_BOT) continue;
			drawCard(g, mods.get(i), x, y);
		}
		if (maxScroll > 0) {   // slim scrollbar
			float th = Math.max(40, CH * CH / total), ty = VIEW_TOP + (CH - th) * (scroll / maxScroll);
			drawRoundedRect(g, CX + CW - 8, Math.round(ty), 4, Math.round(th), 2, 0x33FFFFFF);
		}
	}

	private void drawCard(Gfx g, Module m, int x, int y) {
		int ac = accent();
		boolean on = m.enabled(), hov = hot(x, y, CARD_W, CARD_H, true);
		float a = eased("sw:" + m.id, on);
		drawRoundedRect(g, x, y, CARD_W, CARD_H, 12, hov ? HOVER : SURFACE);
		drawRoundedBorder(g, x, y, CARD_W, CARD_H, 12, on ? UiTheme.withAlpha(ac, 74) : EDGE2);
		drawRoundedRect(g, x + 14, y + 14, 36, 36, 9, on ? lerp(ICONBOX, ac, 0.38f) : ICONBOX);
		icon(g, m.icon, x + 14 + 8, y + 14 + 8, 20, on ? lerp(ac, 0xFFFFFFFF, 0.72f) : MUTE);
		textBold(g, fit(g, m.name, 16, CARD_W - 62 - 80), x + 62, y + 13, 16, INK);
		text(g, fit(g, m.desc, 12, CARD_W - 62 - 16), x + 62, y + 39, 12, MUTE);
		drawBadge(g, m.cat.badge, x + 14, y + 66, 18, MUTE, UiTheme.withAlpha(ac, 38));
		if (m.backed()) { drawCircle(g, x + 14 + textWidth(g, m.cat.badge, 12) + 16 + 12, y + 75, 3, GREEN); }

		boolean fav = m.favorite();
		int sx = x + CARD_W - 68, gx = x + CARD_W - 40, ty = y + 9;
		boolean sh = hot(sx, ty, 26, 26, true), gh = hot(gx, ty, 26, 26, true);
		if (sh) drawRoundedRect(g, sx, ty, 26, 26, 7, 0x14FFFFFF);
		icon(g, fav ? "star" : "star-o", sx + 4, ty + 4, 18, fav ? STAR : sh ? INK : MUTE);
		if (gh) drawRoundedRect(g, gx, ty, 26, 26, 7, 0x14FFFFFF);
		icon(g, "gear", gx + 4, ty + 4, 18, gh ? INK : MUTE);
		int tx = x + CARD_W - 54, tyy = y + CARD_H - 34;
		drawToggleSwitch(g, tx, tyy, 40, 22, on, a);

		region("card:" + m.id, x, y, CARD_W, CARD_H, true, (vx, vy, b) -> openSettings(m), (vx, vy, b) -> openSettings(m), null);
		region("star:" + m.id, sx, ty, 26, 26, true, (vx, vy, b) -> m.toggleFavorite());
		region("gear:" + m.id, gx, ty, 26, 26, true, (vx, vy, b) -> openSettings(m));
		region("toggle:" + m.id, tx, tyy, 40, 22, true, (vx, vy, b) -> m.toggle());
	}

	// ------------------------------------------------------------------ inline sub-settings
	private void drawSubSettings(Gfx g) {
		int ac = accent();
		Module m = active;
		g.fill(CX, VIEW_TOP, CX + CW, VIEW_TOP + HEAD_H, 0xFF12151B);
		g.fill(CX, VIEW_TOP + HEAD_H, CX + CW, VIEW_TOP + HEAD_H + 1, LINE);
		// back
		int bx = CX + 20, by = VIEW_TOP + 12, bw = 160, bh = 40;
		boolean bhov = hot(bx, by, bw, bh, false);
		drawRoundedRect(g, bx, by, bw, bh, 10, bhov ? HOVER : SURFACE);
		drawRoundedBorder(g, bx, by, bw, bh, 10, EDGE);
		icon(g, "back", bx + 14, by + 11, 18, INK);
		textMid(g, "Back to Mods", bx + 42, by, bh, 12, INK, true);
		region("back", bx, by, bw, bh, false, (vx, vy, b) -> backToMods());
		// identity
		int ix = bx + bw + 24;
		drawRoundedRect(g, ix, by + 2, 36, 36, 9, lerp(ICONBOX, ac, m.enabled() ? 0.38f : 0f));
		icon(g, m.icon, ix + 8, by + 10, 20, m.enabled() ? lerp(ac, 0xFFFFFFFF, 0.72f) : MUTE);
		textBold(g, m.name, ix + 48, by + 2, 16, INK);
		drawBadge(g, m.cat.badge, ix + 48, by + 22, 18, MUTE, UiTheme.withAlpha(ac, 38));
		// right-aligned actions
		int rx = CX + CW - 20;
		int[] w = { textWidth(g, "Reset to Default", 12) + 44, textWidth(g, "Paste", 12) + 44, textWidth(g, "Copy Settings", 12) + 44 };
		String[] labels = { "Reset to Default", "Paste", "Copy Settings" };
		String[] icons = { "reset", "plus", "copy" };
		Act[] acts = {
				(vx, vy, b) -> { m.reset(); status = "Reset to defaults"; },
				(vx, vy, b) -> status = LuminosModuleRegistry.pasteSettings(m) ? "Settings pasted" : "Nothing copied yet",
				(vx, vy, b) -> { LuminosModuleRegistry.copySettings(m); status = "Settings copied"; } };
		String[] keys = { "reset", "paste", "copy" };
		for (int i = 0; i < 3; i++) {
			rx -= w[i];
			boolean hv = hot(rx, by + 4, w[i], 32, false);
			drawRoundedRect(g, rx, by + 4, w[i], 32, 9, hv ? HOVER : SURFACE);
			drawRoundedBorder(g, rx, by + 4, w[i], 32, 9, EDGE);
			icon(g, icons[i], rx + 12, by + 12, 16, MUTE);
			textMid(g, labels[i], rx + 34, by + 4, 32, 12, INK, false);
			region(keys[i], rx, by + 4, w[i], 32, false, acts[i]);
			rx -= 10;
		}
		rx -= 12;
		boolean on = m.enabled();
		drawToggleSwitch(g, rx - 44, by + 8, 44, 24, on, eased("sub:" + m.id, on));
		text(g, on ? "Enabled" : "Disabled", rx - 44 - 12 - textWidth(g, on ? "Enabled" : "Disabled", 12), by + 14, 12, on ? INK : MUTE);
		region("master", rx - 44 - 80, by + 6, 44 + 80, 28, false, (vx, vy, b) -> m.toggle());

		// body
		int y0 = VIEW_TOP + HEAD_H + 1;
		g.clip(CX, y0, CX + CW, VIEW_BOT);
		float oy = y0 - subScroll + 20;
		int[] colX = { CX + 20, CX + 20 + 580 }, colW = { 570, 570 };
		float[] colY = { oy, oy };
		// info card: engine backing, honest about what is wired
		{
			int h = 92;
			int x = colX[0], y = Math.round(colY[0]);
			drawRoundedRect(g, x, y, colW[0], h, 12, SURFACE);
			drawRoundedBorder(g, x, y, colW[0], h, 12, EDGE2);
			text(g, fit(g, m.desc, 12, colW[0] - 40), x + 20, y + 16, 12, INK);
			drawCircle(g, x + 24, y + 48, 4, m.backed() ? GREEN : STAR);
			text(g, m.backed() ? "Wired to the Luminos engine (" + m.featureId + ")" : "Saved to your config; engine hook pending", x + 38, y + 42, 12, MUTE);
			text(g, status.isEmpty() ? "Changes save automatically" : status, x + 20, y + 66, 12, status.isEmpty() ? DIM : lerp(ac, 0xFFFFFFFF, 0.4f));
			colY[0] += h + 16;
		}
		for (Setting s : m.settings) {
			int c = colY[0] <= colY[1] ? 0 : 1;
			int h = switch (s.kind) { case SLIDER -> 96; case BOOL -> 64; case MODE -> 96; case KEYBIND -> 92; case COLOR -> 308; };
			drawSetting(g, m, s, colX[c], Math.round(colY[c]), colW[c], h);
			colY[c] += h + 16;
		}
		float bottom = Math.max(colY[0], colY[1]) + subScroll - y0 + 10;
		subMax = Math.max(0, bottom - (VIEW_BOT - y0));
		subScroll = Math.max(0, Math.min(subMax, subScroll));
		g.unclip();
	}

	private void drawSetting(Gfx g, Module m, Setting s, int x, int y, int w, int h) {
		int ac = accent();
		if (y + h < VIEW_TOP || y > VIEW_BOT) return;
		drawRoundedRect(g, x, y, w, h, 12, SURFACE);
		drawRoundedBorder(g, x, y, w, h, 12, EDGE2);
		String k = m.id + "." + s.key;
		switch (s.kind) {
			case SLIDER -> {
				textBold(g, s.label, x + 20, y + 16, 16, INK);
				String v = m.valueText(s);
				drawMonoValue(g, v, x + w - 20 - monoWidth(v), y + 12, 28, lerp(ac, 0xFFFFFFFF, 0.45f), 0xFF12141A);
				int tx = x + 24, tw = w - 48, ty = y + 56;
				float t = (m.get(s) - s.min) / (s.max - s.min);
				drawRoundedRect(g, tx, ty, tw, 6, 3, TRACK);
				int fw = Math.max(6, Math.round(tw * t));
				drawRoundedRect(g, tx, ty, fw, 6, 3, ac);
				int kx = tx + Math.round(tw * t);
				drawCircle(g, kx, ty + 3, 10, ac);
				drawCircle(g, kx, ty + 3, 6.5f, INK);
				text(g, fmt(s.min, s), tx, ty + 18, 12, DIM);
				String mx = fmt(s.max, s);
				text(g, mx, tx + tw - textWidth(g, mx, 12), ty + 18, 12, DIM);
				Act set = (vx, vy, b) -> { float f = Math.max(0, Math.min(1, (vx - tx) / tw)); m.set(s, s.min + f * (s.max - s.min)); dirty = true; };
				region("slider:" + k, tx - 12, ty - 16, tw + 24, 40, true, set, null, set);
			}
			case BOOL -> {
				boolean on = m.getBool(s);
				textMid(g, s.label, x + 20, y, h, 16, INK, true);
				drawToggleSwitch(g, x + w - 20 - 40, y + (h - 22) / 2, 40, 22, on, eased("b:" + k, on));
				region("bool:" + k, x, y, w, h, true, (vx, vy, b) -> { m.set(s, on ? 0 : 1); Config.save(); });
			}
			case MODE -> {
				textBold(g, s.label, x + 20, y + 16, 16, INK);
				int n = s.modes.length, gap = 8, sw = (w - 40 - gap * (n - 1)) / n, sel = Math.round(m.get(s));
				for (int i = 0; i < n; i++) {
					int sx = x + 20 + i * (sw + gap), sy = y + 50;
					boolean a = i == sel, hv = hot(sx, sy, sw, 34, true);
					drawRoundedRect(g, sx, sy, sw, 34, 9, a ? ac : hv ? HOVER : INPUT);
					if (!a) drawRoundedBorder(g, sx, sy, sw, 34, 9, EDGE);
					textCentered(g, fit(g, s.modes[i], 12, sw - 8), sx + sw / 2f, sy, 34, 12, a ? 0xFFFFFFFF : MUTE, a);
					final int idx = i;
					region("mode:" + k + ":" + i, sx, sy, sw, 34, true, (vx, vy, b) -> { m.set(s, idx); Config.save(); });
				}
			}
			case KEYBIND -> {
				textBold(g, s.label, x + 20, y + 16, 16, INK);
				boolean rec = recSet == s && recMod == m;
				int bx = x + 20, by = y + 46, bw = w - 40, bh = 34;
				drawRoundedRect(g, bx, by, bw, bh, 9, INPUT);
				drawRoundedBorder(g, bx, by, bw, bh, 9, rec ? ac : EDGE);
				if (rec) textMid(g, "Press any key...  [ESC to clear]", bx + 14, by, bh, 12, lerp(ac, 0xFFFFFFFF, 0.5f), false);
				else {
					int code = Math.round(m.get(s));
					drawKeycap(g, code < 0 ? "None" : LuminosModuleRegistry.keyName(code), bx + 10, by + 6, 22);
					text(g, "Click to record", bx + bw - 14 - textWidth(g, "Click to record", 12), by + 13, 12, DIM);
				}
				region("key:" + k, bx, by, bw, bh, true, (vx, vy, b) -> { recMod = m; recSet = s; });
			}
			case COLOR -> drawColor(g, m, s, x, y, w, h);
		}
	}

	private static String fmt(float v, Setting s) { return s.step >= 1 ? Math.round(v) + (s.unit.equals("x") || s.unit.equals("%") ? s.unit : "") : String.format(Locale.ROOT, "%.1f", v) + (s.unit.equals("x") ? "x" : ""); }

	private void drawColor(Gfx g, Module m, Setting s, int x, int y, int w, int h) {
		float[] c = m.hsba(s);
		String k = m.id + "." + s.key;
		textBold(g, s.label, x + 20, y + 16, 16, INK);
		drawMonoValue(g, m.hex(s), x + w - 20 - monoWidth(m.hex(s)), y + 12, 28, INK, 0xFF12141A);
		int svx = x + 20, svy = y + 56, svw = 260, svh = 170, cell = 10;
		for (int cy = 0; cy < svh / cell; cy++) for (int cx = 0; cx < svw / cell; cx++)
			g.fill(svx + cx * cell, svy + cy * cell, svx + cx * cell + cell, svy + cy * cell + cell, 0xFF000000 | (java.awt.Color.HSBtoRGB(c[0], (cx + .5f) / (svw / cell), 1f - (cy + .5f) / (svh / cell)) & 0xFFFFFF));
		drawRoundedBorder(g, svx - 1, svy - 1, svw + 2, svh + 2, 3, EDGE);
		int mx = svx + Math.round(c[1] * svw), my = svy + Math.round((1 - c[2]) * svh);
		drawRing(g, mx, my, 8, 2, 0xFFFFFFFF);
		drawRing(g, mx, my, 10, 1, 0x88000000);
		Act sv = (vx, vy, b) -> { m.setHsba(s, c[0], Math.max(0, Math.min(1, (vx - svx) / svw)), 1f - Math.max(0, Math.min(1, (vy - svy) / svh)), c[3]); dirty = true; };
		region("sv:" + k, svx, svy, svw, svh, true, sv, null, sv);

		int hx = svx + svw + 16, hw = 22;
		for (int i = 0; i < svh / 5; i++) g.fill(hx, svy + i * 5, hx + hw, svy + i * 5 + 5, 0xFF000000 | (java.awt.Color.HSBtoRGB((i + .5f) / (svh / 5f), 1f, 1f) & 0xFFFFFF));
		drawRoundedBorder(g, hx - 1, svy - 1, hw + 2, svh + 2, 3, EDGE);
		int hy = svy + Math.round(c[0] * svh);
		g.fill(hx - 4, hy - 2, hx + hw + 4, hy + 2, 0xFFFFFFFF);
		Act hue = (vx, vy, b) -> { m.setHsba(s, Math.max(0, Math.min(0.999f, (vy - svy) / svh)), c[1], c[2], c[3]); dirty = true; };
		region("hue:" + k, hx - 4, svy, hw + 8, svh, true, hue, null, hue);

		int ay = svy + svh + 14;
		int rgb = java.awt.Color.HSBtoRGB(c[0], c[1], c[2]) & 0xFFFFFF;
		for (int i = 0; i < svw / 5; i++) {
			g.fill(svx + i * 5, ay, svx + i * 5 + 5, ay + 14, ((i / 2) % 2 == 0) ? 0xFF2A2D36 : 0xFF3A3F4D);
			g.fill(svx + i * 5, ay, svx + i * 5 + 5, ay + 14, UiTheme.withAlpha(rgb, Math.round(255 * (i + .5f) / (svw / 5f))));
		}
		drawRoundedBorder(g, svx - 1, ay - 1, svw + 2, 16, 3, EDGE);
		int axp = svx + Math.round(c[3] * svw);
		g.fill(axp - 2, ay - 3, axp + 2, ay + 17, 0xFFFFFFFF);
		Act al = (vx, vy, b) -> { m.setHsba(s, c[0], c[1], c[2], Math.max(0, Math.min(1, (vx - svx) / svw))); dirty = true; };
		region("alpha:" + k, svx, ay - 4, svw, 22, true, al, null, al);

		int rx = hx + hw + 16, rw = x + w - 20 - rx;
		drawRoundedRect(g, rx, svy, rw, 56, 10, 0xFF2A2D36);
		drawRoundedRect(g, rx, svy, rw, 56, 10, m.argb(s));
		drawRoundedBorder(g, rx, svy, rw, 56, 10, EDGE);
		text(g, String.format(Locale.ROOT, "H %d    S %d%%", Math.round(c[0] * 360), Math.round(c[1] * 100)), rx, svy + 72, 12, MUTE);
		text(g, String.format(Locale.ROOT, "B %d%%    A %d%%", Math.round(c[2] * 100), Math.round(c[3] * 100)), rx, svy + 92, 12, MUTE);
		for (int i = 0; i < SWATCHES.length; i++) {
			int sx = svx + i * 36, sy = ay + 40;
			final int col = SWATCHES[i];
			boolean hv = hot(sx, sy, 28, 28, true);
			drawRoundedRect(g, sx, sy, 28, 28, 8, col);
			drawRoundedBorder(g, sx, sy, 28, 28, 8, hv ? 0xAAFFFFFF : 0x33FFFFFF);
			region("swatch:" + k + ":" + i, sx, sy, 28, 28, true, (vx, vy, b) -> { m.setArgb(s, (Math.round(c[3] * 255) << 24) | (col & 0xFFFFFF)); Config.save(); });
		}
	}

	// ------------------------------------------------------------------ capes
	private void drawCapes(Gfx g) {
		int ac = accent();
		String q = query.toString().trim().toLowerCase(Locale.ROOT);
		List<Integer> idx = new ArrayList<>();
		for (int i = 0; i < CAPE_FILES.length; i++) if (q.isEmpty() || CAPE_NAMES[i].toLowerCase(Locale.ROOT).contains(q)) idx.add(i);
		int ch = 128, rows = (idx.size() + 2) / 3;
		float total = 56 + rows * (ch + GAP) + GAP;
		maxScroll = Math.max(0, total - CH);
		scroll = Math.max(0, Math.min(maxScroll, scroll));
		float oy = VIEW_TOP - scroll;
		int sel = Math.round(Config.num("v5.cape", 1));
		textBold(g, "Capes & Cosmetics", CX + GAP + 4, oy + 16, 16, INK);
		text(g, idx.size() + " capes  |  your selection is applied by the Luminos locker", CX + GAP + 4 + textWidth(g, "Capes & Cosmetics", 16) + 18, oy + 20, 12, MUTE);
		for (int n = 0; n < idx.size(); n++) {
			int i = idx.get(n);
			int x = CX + GAP + (n % 3) * (CARD_W + GAP), y = Math.round(oy + 56 + (n / 3) * (ch + GAP));
			if (y + ch < VIEW_TOP || y > VIEW_BOT) continue;
			boolean on = i == sel, hv = hot(x, y, CARD_W, ch, true);
			drawRoundedRect(g, x, y, CARD_W, ch, 12, hv ? HOVER : SURFACE);
			drawRoundedBorder(g, x, y, CARD_W, ch, 12, on ? UiTheme.withAlpha(ac, 120) : EDGE2);
			drawRoundedRect(g, x + 12, y + 12, 160, 104, 8, 0xFF0F1116);
			g.texture("textures/capes/" + CAPE_FILES[i] + ".png", x + 16, y + 28, 152, 76, 512, 256);
			textBold(g, fit(g, CAPE_NAMES[i], 16, CARD_W - 196 - 12), x + 184, y + 16, 16, INK);
			text(g, CAPE_FILES[i].endsWith("3d") ? "3D animated cape" : "Static cape", x + 184, y + 42, 12, MUTE);
			int bx = x + 184, by = y + ch - 12 - 32, bw = CARD_W - 196 - 12;
			drawRoundedRect(g, bx, by, bw, 32, 9, on ? ac : INPUT);
			if (!on) drawRoundedBorder(g, bx, by, bw, 32, 9, EDGE);
			textCentered(g, on ? "Equipped" : "Equip", bx + bw / 2f, by, 32, 12, on ? 0xFFFFFFFF : INK, true);
			final int pick = i;
			region("cape:" + i, x, y, CARD_W, ch, true, (vx, vy, b) -> { Config.setNum("v5.cape", pick); Config.save(); });
		}
	}

	// ------------------------------------------------------------------ keybinds
	private record KeyRow(String label, String desc, Module mod, Setting set, String fixed) {}

	private List<KeyRow> keybindRows() {
		List<KeyRow> rows = new ArrayList<>();
		rows.add(new KeyRow("Open Luminos Mod Menu", "Toggle this menu from the world or the title screen", null, null, "R-Shift  /  R-Ctrl"));
		rows.add(new KeyRow("Edit HUD Layout", "Open the HUD studio while playing", null, null, "H"));
		rows.add(new KeyRow("Focus search", "Inside this menu", null, null, "Ctrl+K"));
		for (Module m : LuminosModuleRegistry.ALL) for (Setting s : m.settings) if (s.kind == Kind.KEYBIND) rows.add(new KeyRow(s.label + "  (" + m.name + ")", m.desc, m, s, null));
		String q = query.toString().trim().toLowerCase(Locale.ROOT);
		if (!q.isEmpty()) rows.removeIf(r -> !(r.label.toLowerCase(Locale.ROOT).contains(q) || r.desc.toLowerCase(Locale.ROOT).contains(q)));
		return rows;
	}

	private void drawKeybinds(Gfx g) {
		int ac = accent();
		List<KeyRow> rows = keybindRows();
		int rh = 72;
		float total = 56 + rows.size() * (rh + 12) + GAP;
		maxScroll = Math.max(0, total - CH);
		scroll = Math.max(0, Math.min(maxScroll, scroll));
		float oy = VIEW_TOP - scroll;
		textBold(g, "Keybinds", CX + GAP + 4, oy + 16, 16, INK);
		text(g, "Click a key to record it  |  ESC clears", CX + GAP + 4 + textWidth(g, "Keybinds", 16) + 18, oy + 20, 12, MUTE);
		for (int i = 0; i < rows.size(); i++) {
			KeyRow r = rows.get(i);
			int x = CX + GAP, y = Math.round(oy + 56 + i * (rh + 12)), w = CW - 2 * GAP;
			if (y + rh < VIEW_TOP || y > VIEW_BOT) continue;
			drawRoundedRect(g, x, y, w, rh, 12, SURFACE);
			drawRoundedBorder(g, x, y, w, rh, 12, EDGE2);
			textBold(g, fit(g, r.label, 16, w - 380), x + 24, y + 14, 16, INK);
			text(g, fit(g, r.desc, 12, w - 380), x + 24, y + 42, 12, MUTE);
			if (r.fixed != null) {
				int kx = x + w - 24;
				String[] parts = r.fixed.split("  /  ");
				for (int p = parts.length - 1; p >= 0; p--) { int kw = Math.max(26, textWidth(g, parts[p], 12) + 14); kx -= kw; drawKeycap(g, parts[p], kx, y + 22, 28); kx -= 10; }
				text(g, "Fixed", kx - textWidth(g, "Fixed", 12) - 6, y + 29, 12, DIM);
			} else {
				boolean rec = recSet == r.set && recMod == r.mod;
				int bw = 240, bx = x + w - 24 - bw, by = y + 16;
				drawRoundedRect(g, bx, by, bw, 40, 10, INPUT);
				drawRoundedBorder(g, bx, by, bw, 40, 10, rec ? ac : EDGE);
				if (rec) textCentered(g, "Press any key... [ESC to clear]", bx + bw / 2f, by, 40, 12, lerp(ac, 0xFFFFFFFF, 0.5f), false);
				else { int code = Math.round(r.mod.get(r.set)); int kw = Math.max(26, textWidth(g, LuminosModuleRegistry.keyName(code), 12) + 14); drawKeycap(g, LuminosModuleRegistry.keyName(code), bx + (bw - kw) / 2, by + 7, 26); }
				region("keyrow:" + r.mod.id + "." + r.set.key, bx, by, bw, 40, true, (vx, vy, b) -> { recMod = r.mod; recSet = r.set; });
			}
		}
	}

	// ------------------------------------------------------------------ input
	/** Virtual-coordinate click: what the gui-coordinate overload calls after converting the pointer. */
	public boolean clickVirtual(float vx, float vy, int button) {
		for (int i = regions.size() - 1; i >= 0; i--) {
			Region r = regions.get(i);
			if (!r.hit(vx, vy)) continue;
			if (r.scrolled && (vy < VIEW_TOP || vy >= VIEW_BOT)) continue;   // a card half under the header never gets a click aimed at the header
			if (button != 0 && button != 1) return true;
			Act a = button == 0 ? r.click : r.right;
			if (a == null) return true;   // e.g. right click on a switch: swallowed, never falls through to the card underneath
			searchFocused = r.key.equals("search") || (searchFocused && r.key.startsWith("nav:"));
			a.run(vx, vy, button);
			if (r.drag != null && button == 0) dragging = r.drag;
			clickSound.run();
			return true;
		}
		if (vx >= MX && vx < MX + MW && vy >= MY && vy < MY + MH) { searchFocused = false; return true; }   // inside the modal: swallowed
		return false;
	}

	public boolean click(double mx, double my, int button) { return clickVirtual(space.toVirtualX(mx), space.toVirtualY(my), button); }

	public boolean dragVirtual(float vx, float vy) {
		if (dragging == null) return false;
		dragging.run(vx, vy, 0);
		return true;
	}

	public boolean drag(double mx, double my) { return dragVirtual(space.toVirtualX(mx), space.toVirtualY(my)); }

	public void release() {
		dragging = null;
		if (dirty) { Config.save(); dirty = false; }
	}

	public boolean scrollVirtual(float vx, float vy, double dy) {
		if (vx < CX || vx >= CX + CW || vy < VIEW_TOP || vy >= VIEW_BOT) return false;
		if (active != null) subScroll = Math.max(0, Math.min(subMax, subScroll - (float) dy * 60));
		else scroll = Math.max(0, Math.min(maxScroll, scroll - (float) dy * 60));
		return true;
	}

	public boolean scroll(double mx, double my, double dy) { return scrollVirtual(space.toVirtualX(mx), space.toVirtualY(my), dy); }

	/** @return whether the key was consumed. {@code ctrl} = a Control key is held. */
	public boolean key(int code, boolean ctrl) {
		if (recSet != null) {
			recMod.set(recSet, code == 256 ? -1 : code);
			Config.save();
			recSet = null; recMod = null;
			return true;
		}
		if (ctrl && code == 75) { searchFocused = true; return true; }
		if (code == 256) {
			if (searchFocused && query.length() > 0) { setQuery(""); return true; }
			if (active != null) { backToMods(); return true; }
			return false;
		}
		if (searchFocused && code == 259) { if (query.length() > 0) { query.setLength(query.length() - 1); scroll = 0; } return true; }
		return false;
	}

	public boolean type(int codepoint) {
		if (!searchFocused || recSet != null || codepoint < 32 || codepoint == 127 || query.length() >= 40) return false;
		query.appendCodePoint(codepoint);
		scroll = 0;
		if (active != null) backToMods();
		return true;
	}
}
