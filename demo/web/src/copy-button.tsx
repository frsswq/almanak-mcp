import { Check, Copy } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

export const CopyButton = ({
  text,
  label,
  icon: Action = Copy,
  size = "icon-lg",
}: {
  text: string;
  label: string;
  icon?: typeof Copy;
  size?: "icon" | "icon-sm" | "icon-lg";
}) => {
  const [status, setStatus] = useState<"ready" | "copied" | "manual">("ready");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("copied");
      setTimeout(() => setStatus("ready"), 1500);
    } catch {
      setStatus("manual");
    }
  };
  if (status === "manual") {
    return (
      <input
        aria-label={label}
        className="h-9 w-full min-w-0 rounded-md border px-2 text-xs"
        readOnly
        value={text}
        ref={(element) => element?.select()}
      />
    );
  }
  const copied = status === "copied";
  const Icon = copied ? Check : Action;
  return (
    <Button
      variant="ghost"
      onClick={copy}
      aria-label={copied ? "Copied" : label}
      title={copied ? "Copied" : label}
      size={size}
    >
      <Icon />
    </Button>
  );
};
