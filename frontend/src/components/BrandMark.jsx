import { Droplets } from "lucide-react";
import { BIZ } from "@/constants/business";

/**
 * Renders the brand mark — uses BIZ.logoUrl if set, otherwise falls back to the
 * orange droplet icon. Drop a real logo URL into BIZ.logoUrl to swap globally.
 */
export default function BrandMark({ size = 44, rounded = "rounded-md", className = "" }) {
  if (BIZ.logoUrl) {
    return (
      <span
        style={{ height: size, width: size }}
        className={`inline-flex items-center justify-center ${rounded} overflow-hidden ${className}`}
      >
        <img
          src={BIZ.logoUrl}
          alt={BIZ.name}
          style={{ height: size, width: size }}
          className="object-contain"
        />
      </span>
    );
  }
  return (
    <span
      style={{ height: size, width: size }}
      className={`inline-flex items-center justify-center ${rounded} bg-firefox-orange text-white ${className}`}
    >
      <Droplets size={Math.round(size * 0.45)} />
    </span>
  );
}
