package dev.luminos.client.ui;

import dev.luminos.client.Config;
import dev.luminos.client.Gfx;
import dev.luminos.client.HudModule;
import dev.luminos.client.Modules;
import net.minecraft.client.Minecraft;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Predicate;

/**
 * HUD placement in the virtual 1920x1080 space. The same position and scale are used by the in-game HUD pass and by {@link HudStudio}, so
 * what the player arranges in the studio is exactly where it is drawn in the world, at any window size and GUI scale.
 *
 * <p>Existing {@link HudModule}s draw in GUI pixels; {@link #BASE} converts them to virtual pixels (2.0 = the size vanilla GUI scale 2 gives on
 * a 1080p window). "Sample" widgets (Reach, Combo, Speedometer, Scoreboard) have no live data source yet: they exist only in the studio
 * preview and are never drawn into the real game.
 */
public final class HudLayout {
	private HudLayout() {}

	public static final float BASE = 2f;
	public static final float MIN_SCALE = 0.5f, MAX_SCALE = 2.5f;

	public static final class Widget {
		public final String id, name, registryId, icon, sample;
		public final HudModule module;
		final int defX, defY, sampleW, sampleH;

		Widget(String id, String name, String registryId, HudModule module, String icon, int defX, int defY, String sample, int sw, int sh) {
			this.id = id; this.name = name; this.registryId = registryId; this.module = module; this.icon = icon; this.defX = defX; this.defY = defY; this.sample = sample; this.sampleW = sw; this.sampleH = sh;
		}

		public boolean live() { return module != null; }

		public boolean enabled() {
			if (registryId != null) { LuminosModuleRegistry.Module r = LuminosModuleRegistry.byId(registryId); if (r != null) return r.enabled(); }
			return module != null && Config.get().of(module).enabled;
		}

		public void setEnabled(boolean on) {
			LuminosModuleRegistry.Module r = registryId == null ? null : LuminosModuleRegistry.byId(registryId);
			if (r != null) r.setEnabled(on); else if (module != null) Config.get().of(module).enabled = on;
			Config.save();
		}

		public int width(Minecraft mc) { return Math.max(8, Math.round((module != null ? module.width(mc) * BASE : sampleW) * scale())); }
		public int height(Minecraft mc) { return Math.max(8, Math.round((module != null ? module.height(mc) * BASE : sampleH) * scale())); }
		public boolean centered() { return module != null && module.centered(); }

		public float scale() { return Config.num("v5.hud." + id + ".s", 1f); }
		public void setScale(float s) { Config.setNum("v5.hud." + id + ".s", Math.max(MIN_SCALE, Math.min(MAX_SCALE, Math.round(s * 20) / 20f))); }

		public int x(Minecraft mc) {
			if (centered()) return (LuminosUiScaler.VW - width(mc)) / 2;
			int def = module != null && module.defaultX() >= 9000 ? LuminosUiScaler.VW - width(mc) - 16 : defX;
			return Math.max(0, Math.min(LuminosUiScaler.VW - width(mc), Math.round(Config.num("v5.hud." + id + ".x", def))));
		}

		public int y(Minecraft mc) {
			if (centered()) return (LuminosUiScaler.VH - height(mc)) / 2;
			return Math.max(0, Math.min(LuminosUiScaler.VH - height(mc), Math.round(Config.num("v5.hud." + id + ".y", defY))));
		}

		public void setPos(int x, int y) { Config.setNum("v5.hud." + id + ".x", x); Config.setNum("v5.hud." + id + ".y", y); }

		public void resetLayout() {
			Config.get().opt.keySet().removeIf(k -> k.startsWith("v5.hud." + id + "."));
		}
	}

	private static List<Widget> spec;

	private static HudModule mod(String id) { for (HudModule m : Modules.ALL) if (m.id().equals(id)) return m; return null; }

	/** The fourteen studio widgets, in draw order (later = on top). */
	public static List<Widget> specWidgets() {
		if (spec == null) {
			List<Widget> l = new ArrayList<>();
			l.add(new Widget("fps", "FPS Counter", "fps", mod("fps"), "bolt", 36, 150, null, 0, 0));
			l.add(new Widget("cps", "CPS Counter", "cps", mod("cps"), "mouse", 36, 206, null, 0, 0));
			l.add(new Widget("coords", "Coordinates", "coords", mod("coords"), "compass", 36, 262, null, 0, 0));
			l.add(new Widget("ping", "Ping", "ping", mod("ping"), "bars", 36, 318, null, 0, 0));
			l.add(new Widget("reach", "Reach Display", "reach", null, "cross", 36, 374, "Reach  2.84 blocks", 200, 40));
			l.add(new Widget("combo", "Combo Counter", "combo", null, "flame", 36, 430, "Combo  7 hits", 180, 40));
			l.add(new Widget("speed", "Speedometer", "speed", null, "arrow", 36, 486, "Speed  5.6 m/s", 180, 40));
			l.add(new Widget("keystrokes", "Keystrokes", "keystrokes", mod("keystrokes"), "keys", 36, 700, null, 0, 0));
			l.add(new Widget("server_ip", "Server IP", "server_ip", mod("server_ip"), "globe", 780, 28, null, 0, 0));
			l.add(new Widget("armor", "Armor Status", "armor", mod("armor_hud"), "shield", 1740, 520, null, 0, 0));
			l.add(new Widget("potions", "Potion Effects", "potions", mod("potions"), "drop", 1600, 700, null, 0, 0));
			l.add(new Widget("scoreboard", "Scoreboard", "scoreboard", null, "list", 1650, 260, "Scoreboard", 220, 210));
			l.add(new Widget("minimap", "Minimap", "minimap", mod("waypoints"), "map", 1660, 28, null, 0, 0));
			l.add(new Widget("crosshair", "Crosshair", "crosshair", mod("crosshair"), "cross", 0, 0, null, 0, 0));
			spec = l;
		}
		return spec;
	}

	/** Spec widgets plus any other enabled legacy module (health, hunger, target HUD...), which keep working in the new layout. */
	public static List<Widget> allWidgets() {
		List<Widget> l = new ArrayList<>(specWidgets());
		outer:
		for (HudModule m : Modules.ALL) {
			for (Widget w : specWidgets()) if (w.module == m) continue outer;
			l.add(new Widget(m.id(), m.title(), null, m, m.icon(), Math.round(m.defaultX() * BASE), Math.round(m.defaultY() * BASE), null, 0, 0));
		}
		return l;
	}

	/** What the studio shows: the spec widgets plus enabled legacy extras (a disabled extra has nothing to place). */
	public static List<Widget> studioWidgets() {
		List<Widget> l = new ArrayList<>();
		for (Widget w : allWidgets()) if (w.registryId != null || w.enabled()) l.add(w);
		return l;
	}

	/** In-game HUD pass: every enabled live widget, in one batch, inside the virtual canvas. */
	public static void drawAll(Gfx g, Minecraft mc, boolean preview, Predicate<HudModule> hidden) {
		LuminosUiScaler.beginVirtualSpace(g);
		for (Widget w : allWidgets()) {
			if (!w.live() || !w.enabled() || hidden.test(w.module)) continue;
			drawOne(g, mc, w, preview);
		}
		LuminosUiScaler.endVirtualSpace(g);
	}

	/** Draws one widget at its stored virtual position (caller has already entered the virtual space). */
	public static void drawOne(Gfx g, Minecraft mc, Widget w, boolean preview) {
		g.push(w.x(mc), w.y(mc), BASE * w.scale());
		w.module.render(g, mc, preview);
		g.pop();
	}
}
