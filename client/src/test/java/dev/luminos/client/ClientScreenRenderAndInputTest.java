package dev.luminos.client;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import dev.luminos.client.preview.BufferedImageBackend;
import dev.luminos.client.preview.WorldBackdrop;
import dev.luminos.client.ui.HudLayout;
import dev.luminos.client.ui.HudStudio;
import dev.luminos.client.ui.LuminosModuleRegistry;
import dev.luminos.client.ui.LuminosModuleRegistry.Module;
import dev.luminos.client.ui.LuminosModuleRegistry.Setting;
import dev.luminos.client.ui.LuminosUiScaler;
import dev.luminos.client.ui.ModMenuPanel;
import dev.luminos.client.ui.ModMenuPanel.Section;
import dev.luminos.client.ui.StartupMenu;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Headless render + input verification of the three in-game Luminos screens (startup menu, in-game mod menu, HUD studio).
 *
 * <p>What this really exercises: {@link StartupMenu}, {@link ModMenuPanel} and {@link HudStudio}, the classes the Minecraft {@code Screen}
 * subclasses delegate every paint, click, drag, scroll and key to, painted through the Java2D {@link BufferedImageBackend} Gfx at GUI size 640x360 scaled x3, which
 * is exactly what vanilla GUI scale 3 does on a 1920x1080 window (the PNGs are 1920x1080). Clicks are sent in <i>GUI</i> coordinates and go through
 * {@code LuminosUiScaler}, so hit-testing alignment is part of what is verified.
 *
 * <p>What it does not exercise: the thin Screen subclasses and the Mixins (they need a live Minecraft with a window). Those are covered by
 * source/registration checks and by the remapped-jar refmap check in the build, never by a claim that they were seen running. The world behind the
 * menus is {@link WorldBackdrop}, a composed stand-in, not a capture of the game.
 */
class ClientScreenRenderAndInputTest {
	static final int GUI_W = 640, GUI_H = 360, SCALE = 3;   // 1920 x 1080 output

	@BeforeAll
	static void boot() throws Exception {
		System.setProperty("java.awt.headless", "true");
		System.setProperty("luminos.config.dir", Files.createTempDirectory("luminos-test").toString());
		net.minecraft.SharedConstants.tryDetectVersion();
		net.minecraft.server.Bootstrap.bootStrap();
		headlessMc();
	}

	@BeforeEach
	void freshState() {
		Config.replace(new Config());
		LuminosModuleRegistry.applyProfile(0);
	}

	// ------------------------------------------------------------------ helpers
	static net.minecraft.client.Minecraft MC;

	static net.minecraft.client.Minecraft headlessMc() throws Exception {
		var f = sun.misc.Unsafe.class.getDeclaredField("theUnsafe");
		f.setAccessible(true);
		Hud.previewSize(GUI_W, GUI_H);
		HudModule.previewMeasure(new BufferedImageBackend(1, 1, 1)::textWidth);
		HudModule.previewClock(() -> 0L);   // frozen: the render must not depend on when it runs
		MC = (net.minecraft.client.Minecraft) ((sun.misc.Unsafe) f.get(null)).allocateInstance(net.minecraft.client.Minecraft.class);
		return MC;
	}

	record Exits(AtomicInteger closed, AtomicInteger editor) { static Exits none() { return new Exits(new AtomicInteger(), new AtomicInteger()); } }

	static ModMenuPanel panel(Exits e) { return new ModMenuPanel(e.closed::incrementAndGet, e.editor::incrementAndGet); }

	static BufferedImageBackend newFrame(boolean world) throws Exception {
		BufferedImageBackend g = new BufferedImageBackend(GUI_W, GUI_H, SCALE);
		if (world) WorldBackdrop.draw(g);
		return g;
	}

	/** Renders the panel twice over the stand-in world (second pass: regions + hover + eased switches settled). */
	static BufferedImageBackend frame(ModMenuPanel p, int guiX, int guiY) throws Exception {
		BufferedImageBackend g = null;
		for (int i = 0; i < 3; i++) { g = newFrame(true); HudLayout.drawAll(g, MC, true, m -> false); p.render(g, guiX, guiY); }
		return g;
	}

	static float[] guiOf(LuminosUiScaler.Space s, double vx, double vy) { return new float[] { s.toGuiX(vx), s.toGuiY(vy) }; }

	static float[] centerOf(ModMenuPanel p, String key) {
		int[] r = p.rect(key);
		assertNotNull(r, "rectangle '" + key + "' was not registered by the last frame");
		return guiOf(p.space(), r[0] + r[2] / 2.0, r[1] + r[3] / 2.0);
	}

	/** Click the named rectangle exactly where it was drawn, in GUI coordinates; re-render afterwards like the game does every frame. */
	static void click(ModMenuPanel p, String key, int button) throws Exception {
		frame(p, -1, -1);
		float[] c = centerOf(p, key);
		assertTrue(p.click(c[0], c[1], button), "click on " + key + " was not handled");
		frame(p, Math.round(c[0]), Math.round(c[1]));
	}

	static Path src(String rel) { return Path.of(System.getProperty("luminos.src.dir", "."), "src", rel); }

	static String read(String rel) throws Exception { return Files.readString(src(rel)); }

	// ------------------------------------------------------------------ Test 1: mixin config + refmap wiring
	@Test
	void test1_BytecodeRefmapAndMixinConfigValid() throws Exception {
		Set<String> onDisk = new HashSet<>();
		for (String dir : List.of("shared/java/dev/luminos/client/mixin", "legacy/java/dev/luminos/client/mixin"))
			try (Stream<Path> s = Files.list(src(dir))) { s.map(p -> p.getFileName().toString()).filter(n -> n.endsWith(".java")).forEach(n -> onDisk.add(n.replace(".java", ""))); }
		assertTrue(onDisk.size() >= 19, "mixin classes found: " + onDisk);

		Set<String> listed = new HashSet<>();
		for (String cfg : List.of("main/resources/luminos.mixins.json", "legacy/resources/luminos-legacy.mixins.json")) {
			JsonObject o = JsonParser.parseString(read(cfg)).getAsJsonObject();   // throws when the JSON is invalid
			assertEquals("luminos.refmap.json", o.get("refmap").getAsString(), cfg + " names the refmap Loom generates");
			assertEquals("JAVA_21", o.get("compatibilityLevel").getAsString());
			assertEquals("dev.luminos.client.mixin", o.get("package").getAsString());
			for (String key : List.of("client", "mixins")) {
				if (!o.has(key)) continue;
				for (JsonElement e : (JsonArray) o.get(key)) {
					listed.add(e.getAsString());
					assertTrue(onDisk.contains(e.getAsString()), cfg + " lists " + e.getAsString() + " but no such mixin class exists");
				}
			}
		}
		assertEquals(onDisk, listed, "every Mixin class on disk is registered in a mixin config (an unregistered Mixin silently never applies)");

		String gradle = Files.readString(Path.of(System.getProperty("luminos.src.dir", "."), "build.gradle"));
		assertTrue(gradle.contains("defaultRefmapName = 'luminos.refmap.json'") && gradle.contains("useLegacyMixinAp = true"), "Loom generates luminos.refmap.json");
		String mod = read("main/resources/fabric.mod.json");
		assertTrue(mod.contains("luminos.mixins.json") && mod.contains("luminos-legacy.mixins.json"));
	}

	// ------------------------------------------------------------------ Test 2: startup screen
	static StartupMenu.Telemetry telemetry() { return new StartupMenu.Telemetry("PlayerOne", "Microsoft", 842, 1126, 4096, true, "1.21.11", "Fabric  |  KnotClient", 5, 6); }

	@Test
	void test2_StartupScreenButtonsAndNavigation() throws Exception {
		List<String> fired = new ArrayList<>();
		StartupMenu menu = new StartupMenu(fired::add);
		BufferedImageBackend g = null;
		for (int i = 0; i < 6; i++) { g = new BufferedImageBackend(GUI_W, GUI_H, SCALE); menu.render(g, -1, -1, telemetry()); }
		assertTrue(g.hasTexture(TitleScene.BG), "the custom title artwork is bundled");
		assertTrue(g.hasTexture(TitleScene.LOGO), "the dithered-moon emblem is bundled");
		assertEquals(0, g.blurCalls, "no blur pass may touch the custom menu");

		List<String> main = List.of("single", "multi", "panel", "hud", "engine", "capes", "options", "quit", "lang", "surface", "preset0", "preset2", "preset4");
		assertTrue(menu.regions().stream().map(StartupMenu.Hit::id).toList().containsAll(main), "every action exists");
		assertEquals(14, menu.regions().size(), "six nav cards + surface pill + language/options/quit + three presets + change-cape button");

		// virtual-space geometry from the design: 360x48 rows, 174-wide pairs
		assertArrayEquals(new int[] { 740, 440, 440, 58 }, menu.rect("single"));
		assertArrayEquals(new int[] { 740, 576, 215, 54 }, menu.rect("panel"));
		assertEquals(215, menu.rect("hud")[2]);
		assertEquals(40, menu.rect("quit")[2], "quit is a 40px icon button in the utility bar");
		assertTrue(menu.rect("surface")[0] < menu.rect("lang")[0], "surface pill sits left of the icon buttons");

		for (String id : main) {
			int[] r = menu.rect(id);
			float[] c = guiOf(menu.space(), r[0] + r[2] / 2.0, r[1] + r[3] / 2.0);
			assertTrue(menu.click(c[0], c[1], 0));
			assertEquals(id, fired.get(fired.size() - 1));
		}
		assertFalse(menu.click(2, GUI_H / 2.0, 0), "empty artwork is not an action");

		// the layout is the same at every GUI scale: 480x270 (x4), 640x360 (x3), 960x540 (x2), 1920x1080 (x1)
		for (int[] size : new int[][] { { 480, 270 }, { 640, 360 }, { 960, 540 }, { 1920, 1080 } }) {
			fired.clear();
			StartupMenu m = new StartupMenu(fired::add);
			BufferedImageBackend gg = new BufferedImageBackend(size[0], size[1], 1);
			m.render(gg, -1, -1, telemetry());
			assertArrayEquals(new int[] { 740, 576, 215, 54 }, m.rect("panel"), "virtual rect is independent of the window / GUI scale at " + size[0]);
			float[] c = guiOf(m.space(), 847, 603);
			assertTrue(m.click(c[0], c[1], 0));
			assertEquals("panel", fired.get(0), "click maps 1:1 at " + size[0] + "x" + size[1]);
		}
		assertEquals(LuminosUiScaler.compute(1920, 1080).scale(), 1f);
		assertEquals(0.25f, LuminosUiScaler.compute(480, 270).scale());
		var wide = LuminosUiScaler.compute(2560, 1080);   // ultrawide: letterboxed, never stretched
		assertEquals(1f, wide.scale());
		assertEquals(320f, wide.offX());
		assertEquals(960f, LuminosUiScaler.toVirtualX(1280, 2560, 1080), 0.01);

		// keyboard: Down x3 reaches the Mods & Settings row, Enter fires it, H opens the HUD studio
		StartupMenu kb = new StartupMenu(fired::add);
		kb.render(new BufferedImageBackend(GUI_W, GUI_H, 1), -1, -1, telemetry());
		fired.clear();
		assertFalse(kb.key(257));
		for (int i = 0; i < 3; i++) assertTrue(kb.key(264));
		assertEquals(2, kb.focusIndex());
		assertTrue(kb.key(257));
		assertEquals(List.of("panel"), fired);
		assertTrue(kb.key(72));
		assertEquals("hud", fired.get(fired.size() - 1));

		// the click on Luminos Mods & Settings lands in LuminosMainMenuScreen.run(PANEL) -> new LuminosQuickPanelScreen(...)
		String screen = read("legacy/java/dev/luminos/client/LuminosMainMenuScreen.java");
		assertTrue(screen.contains("case StartupMenu.PANEL -> mc.setScreen(new LuminosQuickPanelScreen("));
		assertTrue(screen.contains("public void renderBackground(GuiGraphics g, int mx, int my, float pt) {}"), "renderBackground is a no-op: no 1.21 menu blur");
		assertTrue(screen.contains("case StartupMenu.SINGLE -> mc.setScreen(new SelectWorldScreen(this))"));
		assertTrue(screen.contains("case StartupMenu.MULTI, StartupMenu.QUICK -> mc.setScreen(new JoinMultiplayerScreen(this))"));
		assertTrue(screen.contains("case StartupMenu.OPTIONS -> mc.setScreen(new OptionsScreen(this, mc.options))"));
		assertTrue(screen.contains("case StartupMenu.HUD -> mc.setScreen(new HudEditorScreen(this))"));
		assertTrue(screen.contains("Section.CAPES"), "3D Capes opens the quick panel on the Capes tab");
		String mc = read("legacy/java/dev/luminos/client/mixin/MinecraftClientMixin.java");
		assertTrue(mc.contains("@ModifyVariable(method = \"setScreen\", at = @At(\"HEAD\"), argsOnly = true)") && mc.contains("screen instanceof TitleScreen"));
		String guard = read("legacy/java/dev/luminos/client/mixin/TitleScreenGuardMixin.java");
		assertTrue(guard.contains("method = {\"init\", \"method_25426\"}") && guard.contains("remap = false") && guard.contains("cancellable = true"), "guard mixin targets init and method_25426 with remap = false");
		// second guarantee: a client-tick hook replaces a vanilla TitleScreen even if every mixin fails to apply
		String tg = read("legacy/java/dev/luminos/client/TitleGuard.java");
		assertTrue(tg.contains("ClientTickEvents.END_CLIENT_TICK.register(TitleGuard::tick)") && tg.contains("s instanceof TitleScreen") && tg.contains("new LuminosMainMenuScreen()"));
		assertTrue(read("legacy/java/dev/luminos/client/Nav.java").contains("TitleGuard.register()"), "registered from the client initializer path");
	}

	// ------------------------------------------------------------------ Test 3: Right Shift / Right Ctrl
	static final class Game {
		PanelRouting.Where where; final boolean inWorld; PanelRouting.Where under;
		Game(PanelRouting.Where w, boolean inWorld) { this.where = w; this.inWorld = inWorld; }
		boolean press(int key) {
			if (!Hotkeys.opensPanel(key)) return false;
			switch (PanelRouting.route(where, inWorld)) {
				case OPEN -> { under = where; where = PanelRouting.Where.PANEL; return true; }
				case CLOSE -> { where = under; return true; }
				default -> { return false; }
			}
		}
	}

	@Test
	void test3_RightShiftAndRightCtrlToggleQuickPanel() throws Exception {
		assertEquals(344, Hotkeys.RIGHT_SHIFT);
		assertEquals(345, Hotkeys.RIGHT_CTRL);
		assertEquals(org.lwjgl.glfw.GLFW.GLFW_KEY_RIGHT_SHIFT, Hotkeys.RIGHT_SHIFT);
		assertEquals(org.lwjgl.glfw.GLFW.GLFW_KEY_RIGHT_CONTROL, Hotkeys.RIGHT_CTRL);
		assertFalse(Hotkeys.opensPanel(org.lwjgl.glfw.GLFW.GLFW_KEY_LEFT_SHIFT) || Hotkeys.opensPanel(org.lwjgl.glfw.GLFW.GLFW_KEY_LEFT_CONTROL), "left keys never open it");
		for (int key : new int[] { org.lwjgl.glfw.GLFW.GLFW_KEY_RIGHT_SHIFT, org.lwjgl.glfw.GLFW.GLFW_KEY_RIGHT_CONTROL }) {
			Game world = new Game(PanelRouting.Where.WORLD, true);
			assertTrue(world.press(key));
			assertEquals(PanelRouting.Where.PANEL, world.where, "opens in the world");
			assertTrue(world.press(key));
			assertEquals(PanelRouting.Where.WORLD, world.where, "pressing it again closes it cleanly, back to the game");
			Game menu = new Game(PanelRouting.Where.MAIN_MENU, false);
			assertTrue(menu.press(key));
			assertEquals(PanelRouting.Where.PANEL, menu.where, "opens over the Luminos main menu");
			assertTrue(menu.press(key));
			assertEquals(PanelRouting.Where.MAIN_MENU, menu.where);
			assertFalse(new Game(PanelRouting.Where.WORLD, false).press(key), "no world, no bare in-game panel");
			assertFalse(new Game(PanelRouting.Where.OTHER, true).press(key), "chat / inventory are never hijacked");
		}
		// the real hooks: raw key mixin (consuming), per-frame rising-edge poll, H opens the HUD studio, recorder is not hijacked
		String kb = read("legacy/java/dev/luminos/client/mixin/KeyboardMixin.java");
		assertTrue(kb.contains("@Inject(method = \"keyPress\", at = @At(\"HEAD\"), cancellable = true)"));
		assertTrue(kb.contains("GLFW.GLFW_KEY_H") && kb.contains("QuickPanelToggle.pressHud()"));
		String poll = read("legacy/java/dev/luminos/client/mixin/MinecraftClientMixin.java");
		assertTrue(poll.contains("glfwGetKey(handle, GLFW.GLFW_KEY_RIGHT_CONTROL)") && poll.contains("glfwGetKey(handle, GLFW.GLFW_KEY_RIGHT_SHIFT)") && poll.contains("!luminos$rCtrlWasDown"), "rising-edge poll");
		String toggle = read("legacy/java/dev/luminos/client/QuickPanelToggle.java");
		assertTrue(toggle.contains("q.recording()") && toggle.contains("mc.screen != null"), "H only with no screen open; the recorder wins over the open/close key");
		String qp = read("legacy/java/dev/luminos/client/LuminosQuickPanelScreen.java");
		assertTrue(qp.contains("view.key(code, ctrl)") && !qp.contains("addRenderableWidget"), "Ctrl+K reaches the view; no vanilla widgets underneath");
	}

	// ------------------------------------------------------------------ Test 4: sidebar + search
	@Test
	void test4_ModMenuSidebarCategorySwitchingAndSearch() throws Exception {
		assertEquals(42, LuminosModuleRegistry.ALL.size());
		ModMenuPanel p = panel(Exits.none());
		frame(p, -1, -1);
		int[] expected = { 42, 18, 10, 7, 7 };
		Section[] mods = { Section.ALL, Section.HUD, Section.RENDER, Section.PVP, Section.QOL };
		for (int i = 0; i < mods.length; i++) {
			click(p, "nav:" + mods[i].name(), 0);
			assertEquals(mods[i], p.section());
			assertEquals(expected[i], p.visibleModules().size(), mods[i].label);
			if (i > 0) for (Module m : p.visibleModules()) assertEquals(mods[i].name(), m.cat.name(), m.id + " is in " + mods[i]);
		}
		click(p, "nav:CAPES", 0);
		assertEquals(Section.CAPES, p.section());
		assertNotNull(p.rect("cape:0"), "cape cards are listed");
		click(p, "cape:2", 0);
		assertEquals(2f, Config.num("v5.cape", -1));
		assertNull(p.activeSettingsModule());

		click(p, "nav:ALL", 0);
		click(p, "star:fps", 0);
		p.revealModule("zoom");   // below the fold in the 1280x760 panel
		click(p, "star:zoom", 0);
		click(p, "nav:FAVORITES", 0);
		assertEquals(Section.FAVORITES, p.section());
		assertEquals(Set.of("fps", "zoom"), new HashSet<>(p.visibleModules().stream().map(m -> m.id).toList()));
		click(p, "nav:KEYBINDS", 0);
		assertEquals(Section.KEYBINDS, p.section());
		assertNotNull(p.rect("keyrow:zoom.key"), "the keybind overview lists the Zoom recorder");
		assertNotNull(p.rect("keyrow:freelook.key"));

		// search: Ctrl+K focuses, typing filters modules AND settings live
		click(p, "nav:ALL", 0);
		assertFalse(p.searchFocused());
		assertTrue(p.key(75, true), "Ctrl+K");
		assertTrue(p.searchFocused());
		for (char ch : "Keystrokes".toCharArray()) assertTrue(p.type(ch));
		assertEquals("Keystrokes", p.query());
		assertEquals(List.of("keystrokes"), p.visibleModules().stream().map(m -> m.id).toList());
		frame(p, -1, -1);
		assertNotNull(p.rect("card:keystrokes"));
		assertNull(p.rect("card:fps"), "filtered cards are not even registered");
		p.setQuery("pressed color");   // a setting label, not a module name
		assertEquals(List.of("keystrokes"), p.visibleModules().stream().map(m -> m.id).toList(), "search reaches into settings");
		p.setQuery("zzz");
		assertTrue(p.visibleModules().isEmpty());
		p.setQuery("");
		assertEquals(42, p.visibleModules().size());
		click(p, "profile", 0);   // profile pill cycles presets and applies them in one click
		assertEquals(1, LuminosModuleRegistry.profileIndex());
		assertTrue(LuminosModuleRegistry.byId("fullbright").enabled() && !LuminosModuleRegistry.byId("keystrokes").enabled(), "Max FPS profile applied");
	}

	// ------------------------------------------------------------------ Test 5: in-place toggles
	@Test
	void test5_InPlaceToggleAndFavoriteNeverPopOutScreen() throws Exception {
		Exits exits = Exits.none();
		ModMenuPanel p = panel(exits);
		frame(p, -1, -1);
		for (String id : List.of("fps", "keystrokes", "fullbright", "zoom", "toggle_sprint", "freelook", "raw_input", "chatting")) {
			Module m = LuminosModuleRegistry.byId(id);
			p.revealModule(id);
			frame(p, -1, -1);
			float scrollBefore = p.scrollPx();
			boolean before = m.enabled();
			int[] sw = p.rect("toggle:" + id);
			assertEquals(40, sw[2]); assertEquals(22, sw[3]);
			click(p, "toggle:" + id, 0);
			assertEquals(!before, m.enabled(), id + " flipped in place");
			assertNull(p.activeSettingsModule(), id + ": the toggle never opens sub-settings");
			assertEquals(scrollBefore, p.scrollPx(), "no scroll jump");
			click(p, "toggle:" + id, 0);
			assertEquals(before, m.enabled(), id + " flips back");
		}
		assertEquals(0, exits.closed().get() + exits.editor().get(), "no screen change callback ran: the menu never popped out");

		// favourites: in place, scroll offset untouched
		p.revealModule("ping");
		frame(p, -1, -1);
		float sc = p.scrollPx();
		boolean fav = LuminosModuleRegistry.byId("ping").favorite();
		click(p, "star:ping", 0);
		assertEquals(!fav, LuminosModuleRegistry.byId("ping").favorite());
		assertEquals(sc, p.scrollPx(), "favouriting does not jump the scroll offset");
		assertNull(p.activeSettingsModule());
		assertTrue(Config.get().favourites.contains("ping"));

		// right click on a switch is swallowed (never reaches the card's right-click handler underneath)
		boolean fpsOn = LuminosModuleRegistry.byId("fps").enabled();
		p.revealModule("fps");
		frame(p, -1, -1);
		float[] c = centerOf(p, "toggle:fps");
		assertTrue(p.click(c[0], c[1], 1));
		assertNull(p.activeSettingsModule());
		assertEquals(fpsOn, LuminosModuleRegistry.byId("fps").enabled());

		// a card scrolled half under the header cannot receive a click aimed at the header area (strict 184..960 clipping)
		p.setSection(Section.ALL);
		p.scrollVirtual(1000, 500, -1.7);   // about 100 px down
		frame(p, -1, -1);
		int[] t = p.rect("toggle:fps");
		assertTrue(t[1] < ModMenuPanel.VIEW_TOP, "this toggle now sits under the header: y=" + t[1]);
		boolean before = LuminosModuleRegistry.byId("fps").enabled();
		float[] hid = guiOf(p.space(), t[0] + 20, t[1] + 11);
		p.click(hid[0], hid[1], 0);
		assertEquals(before, LuminosModuleRegistry.byId("fps").enabled(), "clipped card is not clickable above 184");
		assertEquals(0, exits.closed().get(), "and the header area did not close the menu either");
	}

	// ------------------------------------------------------------------ Test 6: inline settings + HUD studio
	@Test
	void test6_InlineSubSettingsPanelAndHudEditorDragSnap() throws Exception {
		Exits exits = Exits.none();
		ModMenuPanel p = panel(exits);
		frame(p, -1, -1);
		p.revealModule("keystrokes");
		click(p, "card:keystrokes", 0);
		assertNotNull(p.activeSettingsModule());
		assertEquals("keystrokes", p.activeSettingsModule().id, "the card body opens the inline pane in the same modal");
		assertEquals(0, exits.closed().get() + exits.editor().get(), "no screen change");
		Module ks = LuminosModuleRegistry.byId("keystrokes");

		// slider: click-to-jump, then drag
		Setting fade = ks.settings.stream().filter(s -> s.key.equals("fade")).findFirst().orElseThrow();
		frame(p, -1, -1);
		int[] tr = p.rect("slider:keystrokes.fade");
		float[] a = guiOf(p.space(), tr[0] + 12 + (tr[2] - 24) * 0.20, tr[1] + 20);
		assertTrue(p.click(a[0], a[1], 0));
		assertEquals(20f, ks.get(fade), 5f, "click-to-jump");
		float[] b = guiOf(p.space(), tr[0] + 12 + (tr[2] - 24) * 0.80, tr[1] + 20);
		assertTrue(p.drag(b[0], b[1]));
		p.release();
		assertEquals(80f, ks.get(fade), 5f, "dragged to 80%");
		frame(p, Math.round(b[0]), Math.round(b[1]));

		// scale slider writes the engine's own HUD scale (wired setting, not a decoration)
		Setting scale = ks.settings.get(0);
		assertTrue(ks.engineBound(scale));
		frame(p, -1, -1);
		int[] st = p.rect("slider:keystrokes.@scale");
		float[] sc = guiOf(p.space(), st[0] + 12 + (st[2] - 24) * 1.0, st[1] + 20);
		p.click(sc[0], sc[1], 0); p.release();
		assertEquals(2.0f, Config.get().of(HudLayout.specWidgets().stream().filter(w -> w.id.equals("keystrokes")).findFirst().orElseThrow().module).scale, 0.001f);

		// colour picker: hue, saturation/brightness, preset swatch, live hex
		Setting pressed = ks.settings.stream().filter(s -> s.key.equals("pressed")).findFirst().orElseThrow();
		frame(p, -1, -1);
		click(p, "swatch:keystrokes.pressed:1", 0);
		assertEquals("#38BDF8FF", ks.hex(pressed));
		frame(p, -1, -1);
		int[] sv = p.rect("sv:keystrokes.pressed");
		float[] corner = guiOf(p.space(), sv[0] + sv[2] - 1, sv[1] + 1);
		p.click(corner[0], corner[1], 0); p.release();
		float[] hsba = ks.hsba(pressed);
		assertEquals(1f, hsba[1], 0.02f); assertEquals(1f, hsba[2], 0.02f);

		// keybind recorder
		click(p, "key:keystrokes.vis", 0);
		assertTrue(p.recording());
		assertTrue(p.key(86, false));
		assertFalse(p.recording());
		Setting vis = ks.settings.stream().filter(s -> s.key.equals("vis")).findFirst().orElseThrow();
		assertEquals("V", ks.valueText(vis));
		click(p, "key:keystrokes.vis", 0);
		p.key(256, false);   // ESC clears
		assertEquals("None", ks.valueText(vis));

		// copy / paste / reset
		click(p, "copy", 0);
		ks.set(fade, 10);
		click(p, "paste", 0);
		assertEquals(80f, ks.get(fade), 5f, "paste restores the copied value");
		click(p, "reset", 0);
		assertEquals(fade.def, ks.get(fade), 0.01f, "reset to default");

		boolean masterBefore = ks.enabled();
		click(p, "master", 0);   // master switch in the sub-settings header, still in place
		assertEquals(!masterBefore, ks.enabled());
		assertNotNull(p.activeSettingsModule(), "the master switch does not leave the inline pane");
		click(p, "back", 0);
		assertNull(p.activeSettingsModule(), "Back to Mods");
		assertEquals(0, exits.closed().get() + exits.editor().get());

		// ---- HUD studio: drag with magnetic centre snap, scroll scaling, right-click menu
		AtomicReference<String> configured = new AtomicReference<>();
		AtomicInteger adds = new AtomicInteger(), done = new AtomicInteger();
		HudStudio st2 = new HudStudio(done::incrementAndGet, configured::set, adds::incrementAndGet);
		LuminosModuleRegistry.byId("keystrokes").setEnabled(true);
		for (int i = 0; i < 2; i++) { BufferedImageBackend g = newFrame(true); st2.render(g, MC, -1, -1); }
		HudLayout.Widget w = st2.widget("keystrokes");
		int[] bb = st2.bounds(MC, w);
		LuminosUiScaler.Space sp = st2.space();
		float[] press = guiOf(sp, bb[0] + bb[2] / 2.0, bb[1] + bb[3] / 2.0);
		assertTrue(st2.click(press[0], press[1], 0), "pressing the widget starts a drag");
		// the widget was grabbed at its centre: move the pointer so its centre lands 3 virtual px right of the screen centre line
		float[] mv = guiOf(sp, 963, 700 + bb[3] / 2.0);
		assertTrue(st2.drag(mv[0], mv[1]));
		int[] snapped = st2.bounds(MC, w);
		assertEquals(960 - snapped[2] / 2, snapped[0], "magnetic centre snap: x == 960 - width/2");
		assertTrue(st2.guideAt(true, 960), "the vertical centre guide is drawn");
		for (int i = 0; i < 2; i++) { BufferedImageBackend g = newFrame(true); st2.render(g, MC, Math.round(mv[0]), Math.round(mv[1])); }
		st2.release();

		float s0 = w.scale();
		float[] over = guiOf(sp, snapped[0] + snapped[2] / 2.0, snapped[1] + snapped[3] / 2.0);
		assertTrue(st2.scroll(over[0], over[1], 1));
		assertEquals(s0 + 0.1f, w.scale(), 0.001f, "scroll up scales up");
		for (int i = 0; i < 40; i++) st2.scroll(over[0], over[1], 1);
		assertEquals(2.5f, w.scale(), 0.001f, "clamped to 2.50x");
		for (int i = 0; i < 60; i++) st2.scroll(over[0], over[1], -1);
		assertEquals(0.5f, w.scale(), 0.001f, "clamped to 0.50x");
		w.setScale(1f);

		// right-click context menu: Configure HUD Settings hands the widget's module id to the quick panel
		for (int i = 0; i < 2; i++) { BufferedImageBackend g = newFrame(true); st2.render(g, MC, -1, -1); }
		int[] fb = st2.bounds(MC, st2.widget("fps"));
		float[] fc = guiOf(sp, fb[0] + fb[2] / 2.0, fb[1] + fb[3] / 2.0);
		assertTrue(st2.click(fc[0], fc[1], 1));
		assertTrue(st2.menuOpen());
		{ BufferedImageBackend g = newFrame(true); st2.render(g, MC, -1, -1); }
		int[] m0 = st2.rect("menu:0");
		assertNotNull(m0);
		assertNotNull(st2.rect("menu:1"));
		assertNotNull(st2.rect("menu:2"));
		float[] mc0 = guiOf(sp, m0[0] + m0[2] / 2.0, m0[1] + m0[3] / 2.0);
		assertTrue(st2.click(mc0[0], mc0[1], 0));
		assertEquals("fps", configured.get());
		// toolbar
		{ BufferedImageBackend g = newFrame(true); st2.render(g, MC, -1, -1); }
		float[] dn = guiOf(sp, st2.rect("done")[0] + 20, st2.rect("done")[1] + 16);
		assertTrue(st2.click(dn[0], dn[1], 0));
		assertEquals(1, done.get());
		boolean snapBefore = st2.snap();
		float[] sn = guiOf(sp, st2.rect("snap")[0] + 20, st2.rect("snap")[1] + 16);
		st2.click(sn[0], sn[1], 0);
		assertEquals(!snapBefore, st2.snap());
	}

	// ------------------------------------------------------------------ the six renders
	static File out(String name) throws Exception {
		File dir = new File(System.getProperty("luminos.rounds.dir", "build/renders"));
		dir.mkdirs();
		return new File(dir, "mc-r" + System.getProperty("luminos.round", "1") + "-" + name + ".png");
	}

	static void believableState() {
		LuminosModuleRegistry.applyProfile(0);
		for (String id : List.of("coords", "minimap", "server_ip", "scoreboard")) LuminosModuleRegistry.byId(id).setEnabled(true);
		for (String id : List.of("fps", "keystrokes", "fullbright", "freelook")) { Module m = LuminosModuleRegistry.byId(id); if (!m.favorite()) m.toggleFavorite(); }
	}

	@Test
	void renderSevenClientStates() throws Exception {
		believableState();
		// 1. startup
		StartupMenu menu = new StartupMenu(id -> {});
		BufferedImageBackend g = null;
		for (int i = 0; i < 8; i++) { g = new BufferedImageBackend(GUI_W, GUI_H, SCALE); float[] hov = guiOf(menu.space(), 960, 522); menu.render(g, Math.round(hov[0]), Math.round(hov[1]), telemetry()); }
		g.save(out("01-mc-startup-screen"));

		// 2. all mods, a card hovered
		ModMenuPanel p = panel(Exits.none());
		frame(p, -1, -1);
		int[] cps = p.rect("card:cps");
		float[] hc = guiOf(p.space(), cps[0] + 200, cps[1] + 40);
		frame(p, Math.round(hc[0]), Math.round(hc[1])).save(out("02-mc-mod-menu-all"));

		// 3. PvP filtered, search focused
		p.setSection(Section.PVP);
		p.focusSearch();
		frame(p, -1, -1).save(out("03-mc-mod-menu-pvp"));

		// 4. inline sub-settings for Keystrokes
		ModMenuPanel q = panel(Exits.none());
		q.openSettings("keystrokes");
		Module ks = LuminosModuleRegistry.byId("keystrokes");
		ks.set(ks.settings.stream().filter(s -> s.key.equals("fade")).findFirst().orElseThrow(), 72);
		ks.setArgb(ks.settings.stream().filter(s -> s.key.equals("pressed")).findFirst().orElseThrow(), 0xFF2B4BFF);
		ks.set(ks.settings.stream().filter(s -> s.key.equals("vis")).findFirst().orElseThrow(), 86);
		frame(q, -1, -1).save(out("04-mc-mod-menu-subsettings"));

		// 5. 3D capes wardrobe, one cape equipped
		ModMenuPanel cp = panel(Exits.none());
		cp.setSection(Section.CAPES);
		Config.setNum("v5.cape", 0);
		frame(cp, -1, -1).save(out("05-mc-mod-menu-3d-capes"));
		Config.setNum("v5.cape", 1);

		// 6. HUD studio: Keystrokes dragged onto the centre line, context menu open on Ping
		HudStudio st = new HudStudio(() -> {}, id -> {}, () -> {});
		LuminosModuleRegistry.byId("speed").setEnabled(true);
		for (int i = 0; i < 2; i++) st.render(newFrame(true), MC, -1, -1);
		HudLayout.Widget w = st.widget("keystrokes");
		int[] bb = st.bounds(MC, w);
		float[] press = guiOf(st.space(), bb[0] + bb[2] / 2.0, bb[1] + bb[3] / 2.0);
		st.click(press[0], press[1], 0);
		float[] mv = guiOf(st.space(), 963, 640);
		st.drag(mv[0], mv[1]);
		for (int i = 0; i < 2; i++) st.render(newFrame(true), MC, -1, -1);
		int[] pb = st.bounds(MC, st.widget("ping"));
		float[] pc = guiOf(st.space(), pb[0] + pb[2] / 2.0, pb[1] + pb[3] / 2.0);
		st.click(pc[0], pc[1], 1);
		BufferedImageBackend sg = null;
		for (int i = 0; i < 2; i++) { sg = newFrame(true); st.render(sg, MC, -1, -1); }
		sg.save(out("06-mc-hud-editor-studio"));
		st.release();
		Config.replace(new Config());
		believableState();

		// 7. gameplay: widgets over the world, no menu open
		for (String id : List.of("armor", "potions", "ping")) LuminosModuleRegistry.byId(id).setEnabled(true);
		BufferedImageBackend gp = null;
		for (int i = 0; i < 2; i++) { gp = newFrame(true); HudLayout.drawAll(gp, MC, true, m -> false); }
		gp.save(out("07-mc-ingame-gameplay-hud"));
		for (String n : List.of("01-mc-startup-screen", "02-mc-mod-menu-all", "03-mc-mod-menu-pvp", "04-mc-mod-menu-subsettings", "05-mc-mod-menu-3d-capes", "06-mc-hud-editor-studio", "07-mc-ingame-gameplay-hud"))
			assertTrue(out(n).length() > 20_000, n + " rendered");
		var img = javax.imageio.ImageIO.read(out("01-mc-startup-screen"));
		assertEquals(1920, img.getWidth());
		assertEquals(1080, img.getHeight());
	}

	// ------------------------------------------------------------------ Test 8: ONE render path for in-game and test
	static String srcOf(String module, String rel) throws Exception {
		Path root = Path.of(System.getProperty("luminos.src.dir"));
		return Files.readString(module.equals("client26") ? root.resolve("../client26/src/main/java/dev/luminos/client").resolve(rel) : root.resolve("src/legacy/java/dev/luminos/client").resolve(rel));
	}

	@Test
	void test8_OneUnifiedRenderPathInGameAndInTests() throws Exception {
		// (1) both backends are the same interface, on the same virtual 1920x1080 canvas
		assertTrue(LuminosRenderBackend.class.isAssignableFrom(BufferedImageBackend.class));
		assertEquals(1920, LuminosRenderBackend.VIRTUAL_WIDTH);
		assertEquals(1080, LuminosRenderBackend.VIRTUAL_HEIGHT);
		BufferedImageBackend b = new BufferedImageBackend(GUI_W, GUI_H, SCALE);
		assertEquals("BufferedImage", b.kind());
		assertEquals(LuminosRenderBackend.VIRTUAL_WIDTH, b.image().getWidth());
		assertEquals(LuminosRenderBackend.VIRTUAL_HEIGHT, b.image().getHeight());
		for (String line : new String[] { "legacy", "client26" }) {
			String dcb = srcOf(line, "DrawContextBackend.java");
			assertTrue(dcb.contains("implements LuminosRenderBackend"), line + ": DrawContextBackend must implement LuminosRenderBackend");
			assertTrue(dcb.contains("return \"DrawContext\""));
		}
		// (2) the four screens paint ONLY through DrawContextBackend: no direct GuiGraphics drawing in them
		for (String screen : new String[] { "LuminosMainMenuScreen.java", "LuminosQuickPanelScreen.java", "HudEditorScreen.java" }) {
			String code = srcOf("legacy", screen);
			assertTrue(code.contains("new DrawContextBackend(g)"), screen + " must hand its GuiGraphics to DrawContextBackend");
			for (String direct : new String[] { "g.fill(", "g.drawString(", "g.blit(", "g.renderOutline(", "g.drawCenteredString(", "g.pose()" })
				assertFalse(code.contains(direct), screen + " draws directly with " + direct + " instead of through the shared view");
		}
		assertTrue(srcOf("legacy", "HudEditorScreen.java").contains("studio.render(new DrawContextBackend(g)"));
		// (3) the shared views never reference Minecraft's renderer or Java2D: they can only draw through the interface
		for (String view : new String[] { "StartupMenu", "ModMenuPanel", "HudStudio", "HudLayout" }) {
			String code = read("shared/java/dev/luminos/client/ui/" + view + ".java");
			// java.awt.Color.HSBtoRGB is colour math in the picker, not drawing; any drawing API would be a leak
			assertFalse(code.contains("GuiGraphics") || code.contains("java.awt.Graphics") || code.contains("BufferedImage"), view + " must be backend-agnostic");
		}
		// (4) same view code + same input => identical pixels, run to run
		java.util.function.Supplier<String> hash = () -> {
			try {
				StartupMenu menu = new StartupMenu(id -> { });
				BufferedImageBackend g = null;
				for (int i = 0; i < 6; i++) { g = new BufferedImageBackend(GUI_W, GUI_H, SCALE); menu.render(g, -1, -1, telemetry()); }
				return sha256(g.image());
			} catch (Exception e) { throw new RuntimeException(e); }
		};
		assertEquals(hash.get(), hash.get(), "rendering is deterministic");
	}

	static String sha256(java.awt.image.BufferedImage img) throws Exception {
		var md = java.security.MessageDigest.getInstance("SHA-256");
		int[] row = new int[img.getWidth()];
		for (int y = 0; y < img.getHeight(); y++) {
			img.getRGB(0, y, row.length, 1, row, 0, row.length);
			for (int v : row) { md.update((byte) (v >>> 24)); md.update((byte) (v >>> 16)); md.update((byte) (v >>> 8)); md.update((byte) v); }
		}
		return java.util.HexFormat.of().formatHex(md.digest());
	}
}
