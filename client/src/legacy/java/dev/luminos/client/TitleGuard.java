package dev.luminos.client;

import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.TitleScreen;

/**
 * Second, mixin-independent guarantee that the Luminos startup screen appears. {@code TitleScreenGuardMixin} and the
 * {@code MinecraftClientMixin.setScreen} interception do the work on a normal install; if either fails to apply (a missing or unreadable
 * refmap, a minor version that renamed a method), this client-tick hook still replaces the vanilla {@link TitleScreen} on the very next tick.
 * It never touches a Luminos screen, and does nothing when the player chose "Use vanilla title screen".
 */
final class TitleGuard {
	private static boolean registered;
	private static int swaps;

	private TitleGuard() {}

	static void register() {
		if (registered) return;
		registered = true;
		ClientTickEvents.START_CLIENT_TICK.register(TitleGuard::tick);
		ClientTickEvents.END_CLIENT_TICK.register(TitleGuard::tick);
	}

	/** Replace {@code mc.screen} when it is vanilla's title screen. Package-private so tests can drive it. */
	static boolean tick(Minecraft mc) {
		Screen s = mc.screen;
		if (s instanceof TitleScreen && LuminosMainMenuScreen.wanted()) {
			mc.setScreen(new LuminosMainMenuScreen());
			swaps++;
			LuminosClient.LOGGER.info("[luminos] vanilla title screen replaced by the tick hook (#{})", swaps);
			return true;
		}
		return false;
	}

	static int swaps() { return swaps; }
}
