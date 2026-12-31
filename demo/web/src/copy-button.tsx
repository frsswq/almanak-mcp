import { Check, Copy } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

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
      <Input
        aria-label={label}
        readOnly
        value={text}
        ref={(element) => element?.select()}
      />
    );
  }
  const copied = status === "copied";
  const Icon = copied ? Check : Action;
  return (
    <Tooltip type="label" closeOnPress={false}>
      <TooltipTrigger
        render={<Button variant="ghost" size={size} />}
        aria-label={copied ? "Copied" : label}
        onClick={copy}
      >
        <Icon />
      </TooltipTrigger>
      <TooltipContent>{copied ? "Copied" : label}</TooltipContent>
    </Tooltip>
  );
};
