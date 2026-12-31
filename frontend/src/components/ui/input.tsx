import * as React from "react";

import { cn } from "@/lib/utils";

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        ref={ref}
        className={cn(
          "flex h-11 w-full min-w-0 rounded-xl border border-hairline bg-white/[0.04] px-4 text-sm text-paper",
          "placeholder:text-muted/70 backdrop-blur-md transition-colors duration-200",
          "hover:border-white/20",
          "focus:border-brand/70 focus:bg-white/[0.06]",
          "disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
