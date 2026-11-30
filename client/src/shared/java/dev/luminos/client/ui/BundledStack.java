package dev.luminos.client.ui;

import java.util.List;

/**
 * The performance mods the launcher provisions next to the client (Fabric, Minecraft 1.21.x line). Mirrors {@code ENGINE_STACK} in
 * app/src/data/engine.ts, which the launcher shows in Mods > Bundled Stack. Names only: the files are downloaded from Modrinth at launch.
 */
public final class BundledStack {
	private BundledStack() {}

	public record Entry(String name, String role, String area) {}

	public static final List<Entry> ALL = List.of(
			new Entry("Sodium", "Rewritten chunk renderer", "Renderer"),
			new Entry("Lithium", "Game-logic speedups, vanilla behaviour", "Logic"),
			new Entry("FerriteCore", "Shares duplicate model data to cut RAM", "Memory"),
			new Entry("ImmediatelyFast", "Faster HUD, text and GUI drawing", "HUD"),
			new Entry("EntityCulling", "Skips entities you cannot see", "Logic"),
			new Entry("MoreCulling", "Skips block faces you can never see", "Renderer"),
			new Entry("ModernFix", "Faster startup, dynamic resource loading", "Startup"),
			new Entry("C2ME", "Parallel chunk generation and I/O", "Logic"),
			new Entry("Async Logger", "Log writing off the game thread", "Startup"),
			new Entry("Krypton", "Faster networking stack", "Network"),
			new Entry("ScalableLux", "Light engine rewrite", "Renderer"),
			new Entry("Sodium Extra", "Extra render options on Sodium", "Renderer"),
			new Entry("Reese's Sodium Options", "Cleaner video settings screen", "HUD"),
			new Entry("Dynamic FPS", "Lowers FPS while unfocused", "Logic"),
			new Entry("BadOptimizations", "Small render-path fixes", "Renderer"),
			new Entry("Noisium", "Faster world-gen noise", "Logic"),
			new Entry("Let Me Despawn", "Cleans up lingering mobs", "Logic"),
			new Entry("FastQuit", "Closes worlds without freezing", "Startup"),
			new Entry("Memory Leak Fix", "Stops known client-side leaks", "Memory"),
			new Entry("Cull Less Leaves", "Better leaf culling at low cost", "Renderer"),
			new Entry("Enhanced Block Entities", "Cheaper chests, signs and beds", "Renderer"),
			new Entry("Fast IP Ping", "Server list pings in parallel", "Network"),
			new Entry("Smooth Boot", "Throttled loading threads", "Startup"),
			new Entry("Exordium", "Throttles HUD and GUI redraws", "HUD"),
			new Entry("Luminos Native Mixins: Render", "Frame pacing, draw-call batching", "Native"),
			new Entry("Luminos Native Mixins: Entity", "Entity tick and animation budget", "Native"),
			new Entry("Luminos Native Mixins: GUI", "Cached HUD layers", "Native"));
}
