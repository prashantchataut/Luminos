/**
 * The original Luminos mark: the glowing blue dithered moon. The artwork is the pixel grid in /luminos.svg
 * (same file as brand/luminos.svg), drawn crisp (no smoothing) at any size.
 */
export function LuminosMark({ size = 32, title = "Luminos" }: { size?: number; title?: string }) {
  return <span className="shrink-0 rounded-full overflow-hidden grid place-items-center" style={{ width: size, height: size, background: "#070B24" }}><img src="/luminos.svg" width={size} height={size} alt={title} draggable={false} style={{ display: "block", imageRendering: "pixelated", transform: "scale(1.34)" }} /></span>;
}

/** Mark plus the bold LUMINOS wordmark, used in the sidebar, the title bar and About. */
export default function LuminosLogo({ size = 32, wordmark = true, className = "" }: { size?: number; wordmark?: boolean; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <LuminosMark size={size} />
      {wordmark && <span className="wordmark" style={{ fontSize: Math.round(size * 0.53), lineHeight: 1 }}>Luminos</span>}
    </span>
  );
}
