package dev.luminos.client.ui;

import dev.luminos.client.Config;

/** OneConfig-derived colour tokens (ARGB) for the v5 menus. The accent is switchable (PolyGlass Dark / Luminos Cyan). */
public final class UiTheme {
	private UiTheme() {}

	public static final int BG = 0xFF0E1013, SIDEBAR = 0xFF15171C, HEADER = 0xFF181B22, SURFACE = 0xFF1A1D24, HOVER = 0xFF22262F, INPUT = 0xFF12141A,
			ICONBOX = 0xFF252934, TRACK = 0xFF2A2D36, SW_OFF = 0xFF3A3F4D, INK = 0xFFE8ECFF, MUTE = 0xFF8B92A8, DIM = 0xFF5D6478,
			LINE = 0x12FFFFFF, EDGE = 0x17FFFFFF, EDGE2 = 0x14FFFFFF, STAR = 0xFFFBBF24, GREEN = 0xFF34D399, CRIMSON = 0xFFF43F5E, WHITE = 0xFFFFFFFF,
			SCRIM = 0xB8080A0E;

	public static final String[] THEME_NAMES = { "PolyGlass Dark", "Luminos Cyan" };
	public static final int[] THEME_ACCENTS = { 0xFF5B7CFF, 0xFF38BDF8 };

	public static int themeIndex() { return Math.max(0, Math.min(THEME_ACCENTS.length - 1, (int) Config.num("v5.theme", 0))); }

	public static int accent() { return THEME_ACCENTS[themeIndex()]; }

	public static String themeName() { return THEME_NAMES[themeIndex()]; }

	public static void cycleTheme() { Config.setNum("v5.theme", (themeIndex() + 1) % THEME_ACCENTS.length); Config.save(); }

	/** Accent with a replaced alpha (0..255). */
	public static int accentA(int alpha) { return withAlpha(accent(), alpha); }

	public static int withAlpha(int argb, int alpha) { return (Math.max(0, Math.min(255, alpha)) << 24) | (argb & 0xFFFFFF); }

	public static int mulAlpha(int argb, float f) { return withAlpha(argb, Math.round((argb >>> 24) * f)); }

	public static int lerp(int a, int b, float t) {
		t = Math.max(0, Math.min(1, t));
		int r = 0;
		for (int s = 24; s >= 0; s -= 8) r |= Math.round(((a >>> s) & 0xFF) * (1 - t) + ((b >>> s) & 0xFF) * t) << s;
		return r;
	}
}
