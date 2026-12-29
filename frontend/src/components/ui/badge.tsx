import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-transparent bg-muted text-foreground",
        accent: "border-[#2878D0]/20 bg-[#2878D0]/12 text-[#2878D0] dark:bg-[#2878D0]/20 dark:text-[#7BB8F7]",
        success: "border-[#16A36A]/25 bg-[#16A36A]/12 text-[#128053] dark:text-[#4ADE80]",
        warning: "border-[#E9A23B]/30 bg-[#E9A23B]/15 text-[#A16207] dark:text-[#FBBF24]",
        danger: "border-[#DC4545]/25 bg-[#DC4545]/12 text-[#B91C1C] dark:text-[#F87171]",
        outline: "border-border text-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
