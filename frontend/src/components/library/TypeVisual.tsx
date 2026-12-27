import { memo } from "react";
import type { ItemSubtype } from "../../types/domain";
import { AppIcon } from "../icons/AppIcon";
import { defaultColorForSubtype, defaultIconForSubtype } from "../../utils/defaults";

const SAFE_DATA_IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const SAFE_HEX = /^#[0-9A-Fa-f]{6}$/;

export function isSafeImageDataUrl(value: string): boolean {
  return SAFE_DATA_IMAGE.test(value) && value.length <= 3_000_000;
}

function softBg(color: string): string {
  if (SAFE_HEX.test(color)) return `${color}1A`;
  return "var(--accent-soft)";
}

interface TypeVisualProps {
  icon?: string;
  color?: string;
  subtype?: ItemSubtype;
  boxSize?: number;
  iconSize?: number;
  rounded?: string;
  bare?: boolean;
  className?: string;
}

export const TypeVisual = memo(function TypeVisual({
  icon,
  color,
  subtype,
  boxSize = 44,
  iconSize = 22,
  rounded,
  bare = false,
  className,
}: TypeVisualProps) {
  const iconKey = icon && !icon.startsWith("data:") ? icon : subtype ? defaultIconForSubtype(subtype) : "package";
  const baseColor = SAFE_HEX.test(color ?? "") ? color! : subtype ? defaultColorForSubtype(subtype) : "#0B7268";
  const isImage = Boolean(icon && isSafeImageDataUrl(icon));

  return (
    <span
      className={className}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: boxSize,
        height: boxSize,
        minWidth: boxSize,
        borderRadius: rounded ?? "12px",
        background: bare ? "transparent" : isImage ? "transparent" : softBg(baseColor),
        color: baseColor,
        overflow: "hidden",
        flexShrink: 0,
      }}
    >
      {isImage ? (
        <img src={icon} alt="" width={boxSize} height={boxSize} style={{ objectFit: "cover", width: "100%", height: "100%", borderRadius: rounded ?? "12px" }} />
      ) : (
        <AppIcon name={iconKey} size={iconSize} color={bare ? baseColor : undefined} />
      )}
    </span>
  );
});
