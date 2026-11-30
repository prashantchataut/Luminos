package dev.luminos.client.ui;

import dev.luminos.client.Config;
import dev.luminos.client.Feature;
import dev.luminos.client.Features;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * The 42 user-facing modules of the v5 mod menu (HUD / render / QoL inspired).
 *
 * <p><b>Backing.</b> A module with a {@link Module#featureId} is wired to the existing engine feature of that id: toggling it flips the real
 * feature, and a setting whose key matches one of the feature's own options (for example fullbright's {@code level}) reads and writes the
 * engine's value. Everything else (colours, modes, key recorders, modules without an engine hook yet) is stored in the Luminos config under
 * {@code v5.<module>.<key>}: it persists and round-trips, but nothing in the game consumes it until the matching engine hook lands.
 * {@link Module#backed()} tells the two apart; the panel never pretends otherwise in tests.
 *
 * <p>Backend optimisations (entity culling, frame guard, ...) deliberately have no row here: they run automatically in the engine.
 */
public final class LuminosModuleRegistry {
	private LuminosModuleRegistry() {}

	public enum Cat {
		HUD("HUD"), RENDER("RENDER"), PVP("PVP"), QOL("QOL");
		public final String badge;
		Cat(String b) { badge = b; }
	}

	public enum Kind { SLIDER, COLOR, MODE, KEYBIND, BOOL }

	public static final class Setting {
		public final String key, label, unit;
		public final Kind kind;
		public final float min, max, def, step;
		public final String[] modes;
		public final int defArgb;

		private Setting(String key, String label, Kind kind, float min, float max, float def, float step, String unit, String[] modes, int defArgb) {
			this.key = key; this.label = label; this.kind = kind; this.min = min; this.max = max; this.def = def; this.step = step; this.unit = unit; this.modes = modes; this.defArgb = defArgb;
		}

		public static Setting slider(String key, String label, float min, float max, float def, float step, String unit) { return new Setting(key, label, Kind.SLIDER, min, max, def, step, unit, null, 0); }
		public static Setting color(String key, String label, int argb) { return new Setting(key, label, Kind.COLOR, 0, 1, 0, 0, "", null, argb); }
		public static Setting mode(String key, String label, int def, String... modes) { return new Setting(key, label, Kind.MODE, 0, modes.length - 1, def, 1, "", modes, 0); }
		public static Setting key(String key, String label, int defKey) { return new Setting(key, label, Kind.KEYBIND, -1, 400, defKey, 1, "", null, 0); }
		public static Setting bool(String key, String label, boolean def) { return new Setting(key, label, Kind.BOOL, 0, 1, def ? 1 : 0, 1, "", null, 0); }
	}

	public static final class Module {
		public final String id, name, desc, icon, featureId;
		public final Cat cat;
		public final boolean defaultOn;
		public final List<Setting> settings;

		private Module(String id, String name, String desc, Cat cat, String icon, String featureId, boolean defaultOn, List<Setting> settings) {
			this.id = id; this.name = name; this.desc = desc; this.cat = cat; this.icon = icon; this.featureId = featureId; this.defaultOn = defaultOn; this.settings = settings;
		}

		/** The engine feature this module drives, or null when there is no engine hook yet. */
		public Feature feature() { return featureId == null ? null : Features.byId(featureId); }

		public boolean backed() { return feature() != null; }

		public boolean enabled() {
			Feature f = feature();
			return f != null ? f.on() : Config.flag("v5.on." + id, defaultOn);
		}

		public void setEnabled(boolean on) {
			Feature f = feature();
			if (f != null) f.set.accept(on); else Config.setFlag("v5.on." + id, on);
		}

		/** In-place switch: flips the state and saves. Never opens a screen. */
		public void toggle() { setEnabled(!enabled()); Config.save(); }

		public boolean favorite() { return Config.get().favourites.contains(id); }

		public void toggleFavorite() {
			List<String> fav = Config.get().favourites;
			if (!fav.remove(id)) fav.add(id);
			Config.save();
		}

		private Feature.Opt engineOpt(Setting s) {
			Feature f = feature();
			if (f == null) return null;
			for (Feature.Opt o : f.opts) if (o.key().equals(s.key)) return o;
			return null;
		}

		public boolean engineBound(Setting s) { return engineOpt(s) != null; }

		private String k(Setting s, String sub) { return "v5." + id + "." + s.key + sub; }

		public float get(Setting s) {
			Feature.Opt o = engineOpt(s);
			return o != null ? Features.optGet(feature(), o) : Config.num(k(s, ""), s.def);
		}

		public void set(Setting s, float v) {
			Feature.Opt o = engineOpt(s);
			if (o != null) { Features.optSet(feature(), o, v); return; }
			if (s.kind == Kind.SLIDER && s.step > 0) v = Math.round(v / s.step) * s.step;
			Config.setNum(k(s, ""), Math.max(s.min, Math.min(s.max, v)));
		}

		public boolean getBool(Setting s) { return get(s) >= 0.5f; }

		// colour = hue, saturation, brightness, alpha, each 0..1
		public float[] hsba(Setting s) {
			float[] d = new float[3];
			java.awt.Color.RGBtoHSB((s.defArgb >> 16) & 255, (s.defArgb >> 8) & 255, s.defArgb & 255, d);
			return new float[] { Config.num(k(s, ".h"), d[0]), Config.num(k(s, ".s"), d[1]), Config.num(k(s, ".b"), d[2]), Config.num(k(s, ".a"), (s.defArgb >>> 24) / 255f) };
		}

		public void setHsba(Setting s, float h, float sat, float b, float a) {
			Config.setNum(k(s, ".h"), clamp(h)); Config.setNum(k(s, ".s"), clamp(sat)); Config.setNum(k(s, ".b"), clamp(b)); Config.setNum(k(s, ".a"), clamp(a));
		}

		public int argb(Setting s) {
			float[] c = hsba(s);
			return (Math.round(c[3] * 255) << 24) | (java.awt.Color.HSBtoRGB(c[0], c[1], c[2]) & 0xFFFFFF);
		}

		public void setArgb(Setting s, int argb) {
			float[] d = new float[3];
			java.awt.Color.RGBtoHSB((argb >> 16) & 255, (argb >> 8) & 255, argb & 255, d);
			setHsba(s, d[0], d[1], d[2], (argb >>> 24) / 255f);
		}

		public String hex(Setting s) { int c = argb(s); return String.format(Locale.ROOT, "#%02X%02X%02X%02X", (c >> 16) & 255, (c >> 8) & 255, c & 255, c >>> 24); }

		public String valueText(Setting s) {
			return switch (s.kind) {
				case SLIDER -> {
					float v = get(s);
					yield s.unit.equals("%") ? Math.round(v) + "%" : s.unit.equals("x") ? String.format(Locale.ROOT, "%.2fx", v) : (s.step >= 1 ? String.valueOf(Math.round(v)) : String.format(Locale.ROOT, "%.1f", v)) + s.unit;
				}
				case MODE -> s.modes[Math.max(0, Math.min(s.modes.length - 1, Math.round(get(s))))];
				case BOOL -> getBool(s) ? "On" : "Off";
				case KEYBIND -> keyName(Math.round(get(s)));
				case COLOR -> hex(s);
			};
		}

		public void reset() {
			if (feature() != null) {
				Features.optReset(feature());
			}
			Map<String, Float> o = Config.get().opt;
			o.keySet().removeIf(key -> key.startsWith("v5." + id + "."));
			Config.save();
		}

		public boolean matches(String q) {
			if (q.isEmpty()) return true;
			if (name.toLowerCase(Locale.ROOT).contains(q) || desc.toLowerCase(Locale.ROOT).contains(q) || id.contains(q) || cat.badge.toLowerCase(Locale.ROOT).contains(q)) return true;
			for (Setting s : settings) if (s.label.toLowerCase(Locale.ROOT).contains(q)) return true;
			return false;
		}
	}

	private static float clamp(float v) { return Math.max(0f, Math.min(1f, v)); }

	/** Settings clipboard for Copy Settings / Paste. */
	private static final Map<String, Float> CLIP = new LinkedHashMap<>();

	public static void copySettings(Module m) {
		CLIP.clear();
		for (Setting s : m.settings) {
			if (s.kind == Kind.COLOR) { float[] c = m.hsba(s); CLIP.put(s.key + ".h", c[0]); CLIP.put(s.key + ".s", c[1]); CLIP.put(s.key + ".b", c[2]); CLIP.put(s.key + ".a", c[3]); }
			else CLIP.put(s.key, m.get(s));
		}
	}

	public static boolean pasteSettings(Module m) {
		if (CLIP.isEmpty()) return false;
		for (Setting s : m.settings) {
			if (s.kind == Kind.COLOR) { if (CLIP.containsKey(s.key + ".h")) m.setHsba(s, CLIP.get(s.key + ".h"), CLIP.get(s.key + ".s"), CLIP.get(s.key + ".b"), CLIP.get(s.key + ".a")); }
			else if (CLIP.containsKey(s.key)) m.set(s, CLIP.get(s.key));
		}
		Config.save();
		return true;
	}

	// ------------------------------------------------------------------ key names
	public static String keyName(int code) {
		if (code < 0) return "None";
		if (code >= 65 && code <= 90) return String.valueOf((char) code);
		if (code >= 48 && code <= 57) return String.valueOf((char) code);
		if (code >= 290 && code <= 301) return "F" + (code - 289);
		return switch (code) {
			case 32 -> "Space"; case 256 -> "Esc"; case 257 -> "Enter"; case 258 -> "Tab"; case 259 -> "Backspace";
			case 340 -> "L-Shift"; case 344 -> "R-Shift"; case 341 -> "L-Ctrl"; case 345 -> "R-Ctrl"; case 342 -> "L-Alt"; case 346 -> "R-Alt";
			case 262 -> "Right"; case 263 -> "Left"; case 264 -> "Down"; case 265 -> "Up"; case 96 -> "`";
			default -> "Key " + code;
		};
	}

	// ------------------------------------------------------------------ the 42 modules
	public static final List<Module> ALL = new ArrayList<>();

	private static Setting scale() { return Setting.slider("@scale", "Scale", 0.5f, 2f, 1f, 0.1f, "x"); }
	private static Setting bg() { return Setting.bool("bg", "Show background", true); }
	private static Setting alpha() { return Setting.slider("bgalpha", "Background opacity", 0, 100, 55, 5, "%"); }
	private static Setting shadow() { return Setting.bool("shadow", "Text shadow", true); }
	private static Setting accent() { return Setting.color("accent", "Accent color", 0xFF5B7CFF); }

	private static void add(String id, String name, String desc, Cat cat, String icon, String feat, boolean on, Setting... s) {
		ALL.add(new Module(id, name, desc, cat, icon, feat, on, List.of(s)));
	}

	static {
		// ---- HUD (HUD widgets): 18
		add("fps", "FPS Counter", "Current and 1% low FPS", Cat.HUD, "bolt", "fps", true, scale(), bg(), alpha(), accent(), shadow());
		add("cps", "CPS Counter", "LMB | RMB clicks per second", Cat.HUD, "mouse", "cps", true, scale(), bg(), Setting.bool("graph", "Click graph", false), accent(), shadow());
		add("keystrokes", "Keystrokes", "WASD, Space and mouse buttons", Cat.HUD, "keys", "keystrokes", true, scale(), bg(), Setting.bool("cps", "Show CPS on mouse keys", true), Setting.slider("fade", "Key fade speed", 0, 100, 60, 5, "%"), Setting.color("pressed", "Pressed color", 0xFF5B7CFF), Setting.key("vis", "Visibility keybind", -1));
		add("armor", "Armor Status", "Armor pieces with durability", Cat.HUD, "shield", "armor_hud", true, scale(), Setting.mode("layout", "Layout", 0, "Vertical", "Horizontal"), Setting.mode("dur", "Durability", 0, "Percent", "Bar"), shadow());
		add("potions", "Potion Effects", "Active effects with timers", Cat.HUD, "drop", "potions", true, scale(), bg(), Setting.bool("amp", "Show amplifier", true), shadow());
		add("coords", "Coordinates & Direction", "XYZ with N/S/E/W heading", Cat.HUD, "compass", "coords", true, scale(), bg(), Setting.bool("chunk", "Chunk coordinates", false), accent(), shadow());
		add("ping", "Ping / Latency", "Server latency in ms", Cat.HUD, "bars", "ping", true, scale(), bg(), Setting.bool("thresholds", "Color thresholds", true), shadow());
		add("tps", "TPS Display", "Estimated server tick rate", Cat.HUD, "clock", null, false, scale(), bg(), shadow());
		add("reach", "Reach Display", "Distance of your last hit", Cat.HUD, "cross", null, true, scale(), bg(), Setting.slider("decimals", "Decimals", 1, 3, 2, 1, ""), shadow());
		add("combo", "Combo Counter", "Consecutive hit tracker", Cat.HUD, "flame", null, true, scale(), bg(), accent(), shadow());
		add("speed", "Speedometer", "Movement speed in blocks/s", Cat.HUD, "arrow", null, false, scale(), bg(), Setting.mode("unit", "Unit", 0, "m/s", "km/h"), shadow());
		add("server_ip", "Server IP & Brand", "Current server address", Cat.HUD, "globe", "server_ip", false, scale(), bg(), shadow());
		add("clock", "Playtime & IRL Clock", "Session timer and wall clock", Cat.HUD, "clock", "playtime", false, scale(), bg(), Setting.mode("fmt", "Clock format", 1, "12-hour", "24-hour"), shadow());
		add("memory", "Memory (RAM) HUD", "Heap usage and percent", Cat.HUD, "chip", "memory", false, scale(), bg(), shadow());
		add("scoreboard", "Scoreboard Customizer", "Hide red numbers, scale, border", Cat.HUD, "list", null, true, scale(), Setting.bool("nonum", "Hide red numbers", true), Setting.slider("bgalpha", "Background alpha", 0, 100, 40, 5, "%"), Setting.bool("border", "Border", false));
		add("bossbar", "Bossbar Customizer", "Scale, hide text or bar", Cat.HUD, "bars", null, false, scale(), Setting.bool("hidetext", "Hide text", false), Setting.bool("hidebar", "Hide bar", false));
		add("crosshair", "Crosshair Customizer", "Cross, dot, circle, chevron", Cat.HUD, "cross", "crosshair", true, Setting.mode("style", "Style", 0, "Cross", "Dot", "Circle", "Chevron"), Setting.slider("thick", "Thickness", 1, 8, 2, 1, "px"), Setting.slider("gap", "Gap", 0, 12, 3, 1, "px"), Setting.color("color", "Crosshair color", 0xFFFFFFFF), Setting.bool("dyn", "Dynamic hit color", true));
		add("minimap", "Minimap & Waypoints", "Radar with waypoint beacons", Cat.HUD, "map", "waypoints", false, scale(), Setting.slider("zoom", "Map zoom", 1, 4, 2, 0.5f, "x"), Setting.bool("rotate", "Rotate with player", true));

		// ---- Render & Visual: 10
		add("fullbright", "Fullbright", "Gamma override, no night vision", Cat.RENDER, "sun", "fullbright", true, Setting.slider("level", "Brightness", 0, 100, 100, 5, "%"), Setting.bool("nv", "Night vision mode", false));
		add("zoom", "Zoom (Smooth Scroll)", "Hold C, scroll to magnify", Cat.RENDER, "lens", "zoom", true, Setting.slider("factor", "Zoom factor", 2, 12, 4, 0.5f, "x"), Setting.bool("cine", "Cinematic camera", true), Setting.key("key", "Zoom key", 67));
		add("polyblur", "PolyBlur (Menu Blur)", "Frosted backdrop dimming", Cat.RENDER, "wave", null, false, Setting.slider("intensity", "Blur intensity", 0, 100, 40, 5, "%"), Setting.color("tint", "Tint color", 0x80101318));
		add("polytime", "PolyTime (Time Changer)", "Lock the client-side time of day", Cat.RENDER, "clock", "time_lock", false, Setting.slider("time", "Time of day", 0, 24000, 6000, 500, " ticks"), Setting.mode("preset", "Preset", 1, "Sunrise", "Noon", "Sunset", "Midnight"));
		add("polyweather", "PolyWeather (Weather)", "Lock the client-side weather", Cat.RENDER, "cloud", "weather_lock", false, Setting.slider("state", "Weather (0 clear, 1 rain, 2 thunder)", 0, 2, 0, 1, ""));
		add("low_fire", "Low Fire & Clear Shield", "Lower the fire overlay and shield", Cat.RENDER, "flame", "low_fire", true, Setting.slider("drop", "Fire drop", 0, 60, 35, 5, "%"), Setting.slider("shield", "Shield height", 0, 50, 20, 5, "%"));
		add("clear_fog", "Clear Water & Lava Fog", "Push fog out for visibility", Cat.RENDER, "wave", "clear_fog", false, Setting.bool("overworld", "Overworld", true), Setting.bool("nether", "Nether", true), Setting.bool("end", "End", true));
		add("damage_tint", "Damage Tint & Hit Color", "Custom hurt overlay color", Cat.RENDER, "drop", null, false, Setting.color("color", "Hurt color", 0x80FF3B3B), Setting.slider("alpha", "Overlay alpha", 0, 100, 50, 5, "%"));
		add("skin_layers", "3D Skin Layers", "Extrude the second skin layer", Cat.RENDER, "cube", null, false, Setting.slider("depth", "Layer depth", 1, 10, 4, 1, "px"));
		add("motion_blur", "Motion Blur", "Frame-blend shader", Cat.RENDER, "sparks", null, false, Setting.slider("intensity", "Intensity", 10, 80, 35, 5, "%"));

		// ---- PvP & Combat: 7
		add("toggle_sprint", "ToggleSprint & Sneak", "Persistent sprint with HUD state", Cat.PVP, "arrow", "toggle_sprint", true, Setting.bool("hud", "Show HUD state", true), Setting.key("key", "Toggle key", -1));
		add("freelook", "Freelook 360", "Orbit the camera, keep your aim", Cat.PVP, "eye", "freelook", true, Setting.key("key", "Freelook key", 342), Setting.mode("mode", "Activation", 0, "Hold", "Toggle"));
		add("anim17", "OverflowAnimations", "1.7 block-hit, bow and eating", Cat.PVP, "sword", "anim17", false, Setting.bool("block", "1.7 block-hit", true), Setting.bool("bow", "Bow pull", true), Setting.bool("eat", "Eating", true), Setting.bool("sneak", "Sneak interpolation", true));
		add("raw_input", "Raw Mouse Input", "Render-loop input, zero buffering", Cat.PVP, "mouse", "input_sampling", true, Setting.bool("attack", "Attack (left click)", true), Setting.bool("use", "Use (right click)", true), Setting.bool("taps", "Latch sprint and jump taps", true));
		add("hitbox", "Hitbox Plus", "Custom F3+B hitbox colors", Cat.PVP, "box", null, false, Setting.color("color", "Hitbox color", 0xFFFFFFFF), Setting.slider("thick", "Line thickness", 1, 6, 2, 1, "px"), Setting.bool("eye", "Eye vector line", true));
		add("tnt", "TNT Countdown Timer", "Fuse time above primed TNT", Cat.PVP, "tnt", null, false, Setting.slider("decimals", "Decimals", 1, 3, 2, 1, ""), accent());
		add("particles", "Particles Multiplier", "Scale combat particles or cull", Cat.PVP, "sparks", "particle_budget", true, Setting.slider("max", "Particles per tick", 100, 2000, 600, 50, ""), Setting.slider("mult", "Crit multiplier", 1, 5, 1, 1, "x"), Setting.bool("cull", "Cull explosions", false));

		// ---- Player & QoL: 7
		add("chatting", "Chatting (Smooth Chat)", "Smooth slide, copy, stacking", Cat.QOL, "bubble", null, true, Setting.bool("smooth", "Smooth slide animation", true), Setting.bool("copy", "Copy button on hover", true), Setting.bool("stack", "Stack duplicates", true));
		add("nametag", "PolyNametag", "Own nametag in F5, shadow", Cat.QOL, "tag", null, false, Setting.bool("self", "Show own nametag", true), Setting.slider("bgalpha", "Background opacity", 0, 100, 25, 5, "%"), shadow());
		add("shulker", "Shulker Box Tooltip", "Inline contents preview", Cat.QOL, "box", "shulker_tooltip", true);
		add("scroll_tooltips", "Scrollable Tooltips", "Scroll long item lore", Cat.QOL, "list", null, false, Setting.bool("horizontal", "Shift+Scroll horizontal", true));
		add("item_physics", "Item Physics Lite", "Dropped items rest flat", Cat.QOL, "cube", null, false, Setting.slider("spin", "Rotation", 0, 100, 40, 5, "%"));
		add("nick_hider", "Nick Hider / Streamer", "Replace your name with an alias", Cat.QOL, "user", null, false, Setting.mode("scope", "Hide", 0, "Own name", "All players"));
		add("autogg", "AutoGG & QuickPlay", "gg at match end, quick lobbies", Cat.QOL, "check", null, false, Setting.slider("delay", "Delay", 0, 5, 1, 1, "s"), Setting.bool("quick", "QuickPlay commands", true));
	}

	public static Module byId(String id) { for (Module m : ALL) if (m.id.equals(id)) return m; return null; }

	public static List<Module> inCat(Cat c) { List<Module> o = new ArrayList<>(); for (Module m : ALL) if (m.cat == c) o.add(m); return o; }

	public static List<Module> favorites() { List<Module> o = new ArrayList<>(); for (Module m : ALL) if (m.favorite()) o.add(m); return o; }

	public static int enabledCount() { int n = 0; for (Module m : ALL) if (m.enabled()) n++; return n; }

	// ------------------------------------------------------------------ profiles
	public static final String[] PROFILES = { "Competitive PvP", "Max FPS 900+", "Skyblock / Modded", "Vanilla+ Clean", "Cinematic" };
	private static final String[][] PROFILE_ON = {
			{ "fps", "cps", "keystrokes", "armor", "potions", "ping", "reach", "combo", "crosshair", "fullbright", "zoom", "low_fire", "toggle_sprint", "freelook", "anim17", "raw_input", "hitbox", "particles", "shulker" },
			{ "fps", "fullbright", "zoom", "raw_input", "toggle_sprint", "particles", "clear_fog" },
			{ "fps", "coords", "potions", "armor", "server_ip", "clock", "minimap", "scoreboard", "chatting", "shulker", "scroll_tooltips", "zoom", "fullbright", "nametag" },
			{ "fps", "crosshair", "shulker", "zoom", "chatting", "toggle_sprint" },
			{ "fps", "zoom", "polyblur", "motion_blur", "skin_layers", "clear_fog", "low_fire", "fullbright", "polytime", "chatting" } };

	public static void applyProfile(int index) {
		java.util.Set<String> on = new java.util.HashSet<>(List.of(PROFILE_ON[Math.floorMod(index, PROFILES.length)]));
		for (Module m : ALL) m.setEnabled(on.contains(m.id));
		Config.setNum("v5.profile", Math.floorMod(index, PROFILES.length));
		Config.save();
	}

	public static int profileIndex() { return Math.max(0, Math.min(PROFILES.length - 1, (int) Config.num("v5.profile", 0))); }
}
