import type { CSSProperties, ReactNode } from "react";

/**
 * Luminos icon set. One 24-unit grid, round caps and joins, and a stroke that always renders at 1.5px
 * whatever the size: 16 for nav and buttons, 20 for module cards, 24 for headers.
 * No glyph characters are used as icons anywhere in the interface.
 */
export type IconSize = 16 | 20 | 24;
export type IconProps = { size?: IconSize; className?: string; style?: CSSProperties; filled?: boolean; title?: string };

const make = (name: string, draw: (filled: boolean) => ReactNode) => {
  const C = ({ size = 16, className, style, filled = false, title }: IconProps) => (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={(1.5 * 24) / size} strokeLinecap="round" strokeLinejoin="round"
      className={className} style={{ flex: "none", ...style }} role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true} aria-label={title} data-icon={name}
    >
      {title ? <title>{title}</title> : null}
      {draw(filled)}
    </svg>
  );
  C.displayName = `Icon${name}`;
  return C;
};

const f = (on: boolean) => (on ? "currentColor" : "none");

export const IconPlay = make("play", (on) => <path d="M7 4.5v15l12-7.5z" fill={f(on)} />);
export const IconStop = make("stop", (on) => <rect x="5.5" y="5.5" width="13" height="13" rx="2" fill={f(on)} />);
export const IconCheck = make("check", () => <path d="M5 12.5l4.5 4.5L19 7.5" />);
export const IconClose = make("close", () => <path d="M6 6l12 12M18 6L6 18" />);
export const IconMinus = make("minus", () => <path d="M5 12h14" />);
export const IconPlus = make("plus", () => <path d="M12 5v14M5 12h14" />);
export const IconMaximize = make("maximize", () => <rect x="5" y="5" width="14" height="14" rx="1.5" />);
export const IconRestore = make("restore", () => <><rect x="4.5" y="8.5" width="11" height="11" rx="1.5" /><path d="M8.5 8.5V6A1.5 1.5 0 0110 4.5h8A1.5 1.5 0 0119.5 6v8a1.5 1.5 0 01-1.5 1.5h-2.5" /></>);
export const IconReset = make("reset", () => <path d="M4 12a8 8 0 102.5-5.8M4 4v4h4" />);
export const IconRefresh = make("refresh", () => <path d="M20 12a8 8 0 01-14 5.3M4 12a8 8 0 0114-5.3M18 3v4h-4M6 21v-4h4" />);
export const IconStar = make("star", (on) => <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" fill={f(on)} />);
export const IconGear = make("gear", () => <><circle cx="12" cy="12" r="3" /><path d="M12 2.5l1.7 2.6 3-.7.9 3 2.9 1.2-1 2.9 1 2.9-2.9 1.200-.9 3-3-.7L12 21.500l-1.700-2.600-3 .7-.9-3-2.900-1.200 1-2.900-1-2.900 2.900-1.200.9-3 3 .7z" /></>);
export const IconChevronDown = make("chevron-down", () => <path d="M6 9l6 6 6-6" />);
export const IconChevronRight = make("chevron-right", () => <path d="M9 6l6 6-6 6" />);
export const IconArrowRight = make("arrow-right", () => <path d="M5 12h14M13 6l6 6-6 6" />);
export const IconArrowLeft = make("arrow-left", () => <path d="M19 12H5M11 6l-6 6 6 6" />);
export const IconDot = make("dot", (on) => <circle cx="12" cy="12" r="4" fill={f(on)} />);
export const IconGrid = make("grid", () => <><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /></>);
export const IconCenter = make("center", () => <><circle cx="12" cy="12" r="3" /><path d="M12 3v4M12 17v4M3 12h4M17 12h4" /></>);
export const IconSliders = make("sliders", () => <path d="M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M8 15v4" />);
export const IconBolt = make("bolt", (on) => <path d="M13 2L4 14h7l-1 8 9-12h-7z" fill={f(on)} />);
export const IconCrosshair = make("crosshair", () => <><circle cx="12" cy="12" r="7.5" /><path d="M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5" /></>);
export const IconCompass = make("compass", () => <><circle cx="12" cy="12" r="9" /><path d="M15.5 8.5l-2 5-5 2 2-5z" /></>);
export const IconLayers = make("layers", () => <path d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5" />);
export const IconCube = make("cube", () => <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9" />);
export const IconShield = make("shield", () => <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />);
export const IconFolder = make("folder", () => <path d="M3 6.5h6l2 2h10v10.5H3z" />);
export const IconTerminal = make("terminal", () => <><rect x="3" y="4.5" width="18" height="15" rx="2" /><path d="M7 10l3 2.5L7 15M12.5 15H17" /></>);
export const IconGauge = make("gauge", () => <><path d="M4 17a8 8 0 1116 0" /><path d="M12 17l4-5" /></>);
export const IconEye = make("eye", () => <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="3" /></>);
export const IconKeycap = make("keycap", () => <><rect x="3.5" y="5" width="17" height="14" rx="3" /><rect x="7.5" y="8.5" width="9" height="6" rx="1.5" /></>);
export const IconCpu = make("cpu", () => <><rect x="6" y="6" width="12" height="12" rx="2" /><rect x="9.5" y="9.5" width="5" height="5" rx="1" /><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3" /></>);
export const IconMemory = make("memory", () => <><rect x="3" y="7" width="18" height="10" rx="1.5" /><path d="M7 7V4.5M11 7V4.5M15 7V4.5M7 17v2.5M11 17v2.5M15 17v2.5M7 11v2M12 11v2M17 11v2" /></>);
export const IconGlobe = make("globe", () => <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></>);
export const IconUser = make("user", () => <path d="M12 12a4 4 0 100-8 4 4 0 000 8zM4 20c.8-3.5 4-5 8-5s7.2 1.5 8 5" />);
export const IconKey = make("key", () => <><circle cx="8" cy="15" r="4" /><path d="M11 12l8-8M16 7l2.5 2.5" /></>);
export const IconDownload = make("download", () => <path d="M12 4v12M7 11l5 5 5-5M4 20h16" />);
export const IconCode = make("code", () => <path d="M9 7l-5 5 5 5M15 7l5 5-5 5M13.5 5l-3 14" />);
export const IconExternal = make("external", () => <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" />);
export const IconClock = make("clock", () => <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>);
export const IconCloud = make("cloud", () => <path d="M7 17a4 4 0 010-8 5 5 0 019.5 1.5A3.5 3.5 0 0117 17zM8 20l1-2M12 20l1-2M16 20l1-2" />);
export const IconTag = make("tag", () => <><path d="M3 12V4h8l10 10-8 8z" /><circle cx="7.5" cy="8.5" r="1" /></>);
export const IconPalette = make("palette", () => <path d="M12 3a9 9 0 100 18c1.5 0 2-1 1.5-2s0-2.5 1.5-2.5H17a4 4 0 004-4c0-5-4-9.5-9-9.5zM7.5 11h.01M10 7.5h.01M14.5 7.5h.01" />);
export const IconMouse = make("mouse", () => <><rect x="6.5" y="3" width="11" height="18" rx="5.5" /><path d="M12 7v4" /></>);
export const IconBox = make("box", () => <path d="M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9" />);
export const IconSword = make("sword", () => <path d="M14.5 4H20v5.5L10 19.5 4.5 14zM4.5 14L3 19l5-1.5M7 17l-3 3M13 11l3 3" />);
export const IconMap = make("map", () => <path d="M3 6.5l6-2.5 6 2.5 6-2.5v13l-6 2.5-6-2.5-6 2.5zM9 4v13M15 6.5v13" />);

/** Luminos mark: a crescent. Drawn, not typed. */
export const IconMoon = make("moon", (on) => <path d="M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z" fill={f(on)} />);

/** Abstract geometric marks for import sources. Deliberately not the third-party logos. */
export const MarkDotMinecraft = make("mark-minecraft", () => <><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" /><path d="M8.5 10.5H11v3H8.5zM13 10.5h2.5v3H13z" /></>);
export const MarkPrism = make("mark-prism", () => <><path d="M12 4l8 14H4z" /><path d="M2 12h6.5M15.5 11l6-2M15.8 13l5.7 1.5" /></>);
export const MarkModrinth = make("mark-modrinth", () => <><path d="M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z" /><path d="M8.5 14.5L12 8l3.5 6.5" /></>);
export const MarkMultiMC = make("mark-multimc", () => <><rect x="4" y="4" width="10" height="10" rx="2" /><rect x="10" y="10" width="10" height="10" rx="2" /></>);
