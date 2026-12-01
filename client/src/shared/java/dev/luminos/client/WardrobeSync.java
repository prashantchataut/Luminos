package dev.luminos.client;

import com.google.gson.Gson;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * The launcher's Wardrobe, as the game sees it: {@code <game dir>/config/luminos/wardrobe.json}, written by the launcher whenever the
 * player changes skin or cape and again right before launch. {@link #refresh()} is cheap (one {@code stat}) and re-reads the file only
 * when it changed, so the start screen, the Cosmetics screen and the player's back all follow the launcher without a restart.
 */
public final class WardrobeSync {
	private WardrobeSync() {}

	/** Mirrors luminos-core's {@code wardrobe::Wardrobe} (camelCase JSON). */
	public static final class State {
		public int version = 1;
		public String skinPreset = "default";
		public String skinModel = "classic";
		/** Game-dir relative path of the skin PNG; empty for the built-in default. */
		public String skinTexture = "";
		public String capeId = "";
		/** {@code dithered-moon-animated}, {@code static} or {@code none}. */
		public String capeStyle = "none";
		public int capeSegments = CapeWave.SEGMENTS;
		public float capeWaveSpeed = 1f;
		public boolean capeShimmer = true;
		public long updated;

		public boolean slim() { return "slim".equalsIgnoreCase(skinModel); }
		public boolean animatedCape() { return "dithered-moon-animated".equals(capeStyle); }
	}

	private static final Gson GSON = new Gson();
	private static volatile State current = new State();
	private static long lastModified = Long.MIN_VALUE;

	public static State current() { return current; }

	/** Parse launcher JSON; anything unreadable gives the defaults and never throws. */
	public static State parse(String json) {
		try {
			State s = GSON.fromJson(json, State.class);
			if (s == null) return new State();
			if (s.skinPreset == null) s.skinPreset = "default";
			if (s.skinModel == null) s.skinModel = "classic";
			if (s.skinTexture == null) s.skinTexture = "";
			if (s.capeId == null) s.capeId = "";
			if (s.capeStyle == null) s.capeStyle = "none";
			s.capeSegments = Math.max(1, Math.min(64, s.capeSegments));
			s.capeWaveSpeed = Math.max(0.1f, Math.min(4f, s.capeWaveSpeed));
			return s;
		} catch (RuntimeException e) {
			return new State();
		}
	}

	public static Path file() { return Config.configDir().resolve("luminos").resolve("wardrobe.json"); }

	/** Where the launcher put the skin PNG, or null when the player uses the default skin. */
	public static Path skinFile() {
		String rel = current.skinTexture;
		if (rel == null || rel.isEmpty()) return null;
		Path gameDir = Config.configDir().getParent();
		Path p = gameDir == null ? null : gameDir.resolve(rel).normalize();
		return p != null && p.startsWith(gameDir) && Files.isRegularFile(p) ? p : null;
	}

	/** @return true when the file changed since the last call and {@link #current()} now holds the new wardrobe. */
	public static boolean refresh() { return refresh(file()); }

	public static boolean refresh(Path f) {
		try {
			if (!Files.isRegularFile(f)) return false;
			long m = Files.getLastModifiedTime(f).toMillis();
			if (m == lastModified) return false;
			lastModified = m;
			current = parse(Files.readString(f));
			return true;
		} catch (IOException e) {
			return false;
		}
	}

	/** Test hook. */
	static void reset() { current = new State(); lastModified = Long.MIN_VALUE; }
}
