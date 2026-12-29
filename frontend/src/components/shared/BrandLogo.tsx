import React from "react";
import { cn } from "@/lib/utils";

interface BrandLogoProps {
  /** "full" renders ProPolIS wordmark; "icon" renders favicon.svg shield */
  variant?: "full" | "icon";
  /** Force dark-surface SVG (white & bright-blue lettering, transparent bg) */
  onDark?: boolean;
  /** Auto-switch between light & dark SVG based on site theme when not forced onDark */
  adaptive?: boolean;
  className?: string;
  imgClassName?: string;
}

export function BrandLogo({
  variant = "full",
  onDark = false,
  adaptive = false,
  className,
  imgClassName,
}: BrandLogoProps) {
  if (variant === "icon") {
    return (
      <img
        src="/favicon.svg"
        alt="ProPolIS"
        className={cn("h-10 w-10 shrink-0 object-contain select-none", className, imgClassName)}
      />
    );
  }

  if (adaptive && !onDark) {
    return (
      <div className={cn("inline-flex items-center justify-center select-none", className)}>
        <img
          src="/logo.svg"
          alt="ProPolIS — Sistem de Planificare a Personalului"
          className={cn("h-12 w-auto object-contain dark:hidden", imgClassName)}
        />
        <img
          src="/logo-dark.svg"
          alt="ProPolIS — Sistem de Planificare a Personalului"
          className={cn("hidden h-12 w-auto object-contain dark:block", imgClassName)}
        />
      </div>
    );
  }

  return (
    <div className={cn("inline-flex items-center justify-center select-none", className)}>
      <img
        src={onDark ? "/logo-dark.svg" : "/logo.svg"}
        alt="ProPolIS — Sistem de Planificare a Personalului"
        className={cn("h-12 w-auto object-contain", imgClassName)}
      />
    </div>
  );
}
