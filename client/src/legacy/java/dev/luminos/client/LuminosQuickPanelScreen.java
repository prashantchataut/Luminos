package dev.luminos.client;

import dev.luminos.client.ui.OneConfigPanel;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.CharacterEvent;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.client.resources.sounds.SimpleSoundInstance;
import net.minecraft.network.chat.Component;
import net.minecraft.sounds.SoundEvents;

/**
 * Right Ctrl / Right Shift. The default view is {@link ModPanelView}: a centred modal with a card grid. The older {@link Panel}
 * (keybinds, waypoints, support, performance, profiles) stays reachable from its "Keybinds, waypoints, support" link and is what the
 * CI smoke tour drives, so it is built lazily.
 */
public final class LuminosQuickPanelScreen extends Screen {
	private final Screen parent;
	private final Panel.Tab tab;
	private final boolean focusSearch;
	private final boolean legacy;
	private Panel panel;
	private final OneConfigPanel view;

	public LuminosQuickPanelScreen(Panel.Tab tab, boolean focusSearch, Screen parent) { this(tab, focusSearch, parent, tab != Panel.Tab.MODULES); }

	public LuminosQuickPanelScreen(Panel.Tab tab, boolean focusSearch, Screen parent, boolean legacy) {
		super(Component.literal("Luminos quick panel"));
		this.parent = parent;
		this.tab = tab;
		this.focusSearch = focusSearch;
		this.legacy = legacy;
		this.view = new OneConfigPanel(this::onClose, () -> Nav.open(Minecraft.getInstance(), new HudEditorScreen(this)));
		this.view.setClickSound(() -> Minecraft.getInstance().getSoundManager().play(SimpleSoundInstance.forUI(SoundEvents.UI_BUTTON_CLICK, 1f)));
		if (focusSearch) this.view.focusSearch();
	}

	/** Opens the menu on a sidebar section (for example Capes & Cosmetics). */
	public LuminosQuickPanelScreen showSection(OneConfigPanel.Section section) { view.setSection(section); return this; }

	/** Opens the inline settings pane of one module inside this same screen. */
	public LuminosQuickPanelScreen showModule(String moduleId) { view.openSettings(moduleId); return this; }

	/** True while a keybind recorder is waiting for a key: Right Ctrl / Right Shift must then be recorded, not close the menu. */
	public boolean recording() { return view.recording(); }

	/** For the CI smoke tour, which drives the classic panel without a mouse. */
	public Panel panel() {
		if (panel == null) panel = new Panel(tab, focusSearch, () -> Nav.open(Minecraft.getInstance(), new HudEditorScreen(this)));
		return panel;
	}

	/** The view paints its own scrim; vanilla's blurred background must not be drawn on top of it. */
	@Override
	public void renderBackground(GuiGraphics g, int mx, int my, float pt) {}

	@Override
	public void render(GuiGraphics g, int mx, int my, float pt) {
		if (legacy) panel().render(new DrawContextBackend(g), minecraft, mx, my);
		else view.render(new DrawContextBackend(g), mx, my);
	}

	@Override
	public boolean mouseClicked(MouseButtonEvent e, boolean dbl) { return legacy ? panel().click(e.x(), e.y(), e.button()) : view.click(e.x(), e.y(), e.button()); }

	@Override
	public boolean mouseDragged(MouseButtonEvent e, double dx, double dy) { return (legacy ? panel().drag(e.x(), e.y()) : view.drag(e.x(), e.y())) || super.mouseDragged(e, dx, dy); }

	@Override
	public boolean mouseReleased(MouseButtonEvent e) { if (legacy) panel().release(); else view.release(); return super.mouseReleased(e); }

	@Override
	public boolean mouseScrolled(double x, double y, double sx, double sy) { if (legacy) panel().scroll(sy); else view.scroll(x, y, sy); return true; }

	@Override
	public boolean keyPressed(KeyEvent e) {
		int code = e.key(), pk = Nav.boundCode(LuminosClient.panelKey);
		if (legacy) {
			if (panel().key(code, pk, e)) return true;
			if (code == 256 || code == pk) { onClose(); return true; }
			return false;
		}
		if (view.recording()) { view.key(code, false); return true; }   // the recorder takes any key, Right Ctrl / Right Shift and Esc included
		boolean ctrl = (e.modifiers() & 2) != 0;   // GLFW_MOD_CONTROL
		if (view.key(code, ctrl)) return true;   // Ctrl+K focuses search; Esc steps back out of inline settings / clears the query
		if (Hotkeys.opensPanel(code) || code == pk) { QuickPanelToggle.press(code); return true; }   // de-duplicated with the raw keyboard hook
		if (code == 256) { onClose(); return true; }
		return false;
	}

	@Override
	public boolean charTyped(CharacterEvent e) {
		if (legacy) panel().type(e.codepoint()); else view.type(e.codepoint());
		return true;
	}

	@Override
	public boolean isPauseScreen() { return false; }

	@Override
	public void onClose() {
		Config.save();
		DrawContextBackend.restoreBlur();
		Nav.open(minecraft, parent);
	}

	@Override
	public void removed() { DrawContextBackend.restoreBlur(); super.removed(); }
}
