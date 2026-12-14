import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

// Local shadcn/ui button variants, shared with native links and download actions.
export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border font-medium whitespace-nowrap transition-colors",
  {
    variants: {
      variant: {
        default: "border-foreground bg-foreground text-white hover:bg-zinc-700",
        outline:
          "border-border bg-white text-foreground shadow-xs hover:bg-zinc-50",
      },
      size: {
        default: "h-12 px-5 text-[15px]",
        sm: "h-9 px-3 text-sm",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export function Button({
  variant,
  size,
  className,
  ...props
}: ComponentProps<"button"> & VariantProps<typeof buttonVariants>) {
  return (
    <button
      type="button"
      data-slot="button"
      className={buttonVariants({ variant, size, className })}
      {...props}
    />
  );
}
