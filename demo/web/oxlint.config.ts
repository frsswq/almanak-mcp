import { defineConfig } from "oxlint";
import core from "ultracite/oxlint/core";
import react from "ultracite/oxlint/react";
import shadcn from "ultracite/oxlint/shadcn";

export default defineConfig({
  env: core.env,
  extends: [core, react, shadcn],
  ignorePatterns: core.ignorePatterns,
  // These registry components pass the label and control attributes through props.
  overrides: [
    {
      files: ["src/components/ui/*.tsx"],
      rules: { "func-style": ["error", "declaration"] },
    },
    {
      files: ["src/components/ui/field.tsx", "src/components/ui/label.tsx"],
      rules: {
        "jsx-a11y/label-has-associated-control": "off",
        "jsx-a11y/prefer-tag-over-role": "off",
      },
    },
    // Clicks on the addon only move focus to the input beside it.
    {
      files: ["src/components/ui/input-group.tsx"],
      rules: {
        "jsx-a11y/click-events-have-key-events": "off",
        "jsx-a11y/no-noninteractive-element-interactions": "off",
        "jsx-a11y/prefer-tag-over-role": "off",
      },
    },
    {
      files: ["src/components/ui/toggle-group.tsx"],
      rules: { "react/jsx-no-constructed-context-values": "off" },
    },
    // The registry checks the numeric array length with loose equality.
    { files: ["src/components/ui/field.tsx"], rules: { eqeqeq: "off" } },
  ],
  jsPlugins: shadcn.jsPlugins,
});
