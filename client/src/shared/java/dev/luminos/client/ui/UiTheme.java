package dev.luminos.client.ui;

import dev.luminos.client.Config;

/** Colour tokens (ARGB) for the v5 menus. The accent is switchable (Cobalt / Sky). */
public final class UiTheme {
	private UiTheme() {}

	public static final int BG = 0xFF16181F, SIDEBAR = 0xFF111318, HEADER = 0xFF16181F, SURFACE = 0xFF1C1F28, HOVER = 0xFF222632, INPUT = 0xFF111318,
			ICONBOX = 0xFF232733, TRACK = 0xFF2A2E3A, SW_OFF = 0xFF2E3340, INK = 0xFFF3F4F6, MUTE = 0xFF949BA6, DIM = 0xFF5A606D,
			LINE = 0x0DFFFFFF, EDGE = 0x12FFFFFF, EDGE2 = 0x12FFFFFF, SPECULAR = 0x12FFFFFF, STAR = 0xFFFBBF24, GREEN = 0xFF10B981, CRIMSON = 0xFFF43F5E, WHITE = 0xFFFFFFFF,
			SCRIM = 0xB808090C;

	public static final String[] THEME_NAMES = { "Cobalt", "Sky" };
	public static final int[] THEME_ACCENTS = { 0xFF2B4BFF, 0xFF38BDF8 };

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
