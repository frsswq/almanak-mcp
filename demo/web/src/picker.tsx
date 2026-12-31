import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
  ComboboxValue,
} from "@/components/ui/combobox";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface PickerProps {
  label: string;
  hideLabel?: boolean;
  value: string;
  items: { value: string; label: string }[];
  change: (value: string) => void;
}

export const Picker = ({
  label,
  hideLabel = false,
  value,
  items,
  change,
}: PickerProps) => {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id} className={hideLabel ? "sr-only" : undefined}>
        {label}
      </FieldLabel>
      <Select
        items={items}
        value={value}
        onValueChange={(next) => {
          if (next) {
            change(next);
          }
        }}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent
          align="start"
          alignItemWithTrigger={false}
          className="[scrollbar-width:thin]"
        >
          <SelectGroup>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  );
};

/** A picker with a search field, for lists too long to scan. */
export const SearchPicker = ({
  label,
  hideLabel = false,
  value,
  items,
  change,
}: PickerProps) => {
  const id = useId();
  const labelId = `${id}-label`;
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const [query, setQuery] = useState("");
  return (
    <Field>
      <FieldLabel
        id={labelId}
        htmlFor={id}
        className={hideLabel ? "sr-only" : undefined}
      >
        {label}
      </FieldLabel>
      <Combobox
        autoHighlight="always"
        itemToLabel={(item: string) =>
          items.find((option) => option.value === item)?.label ?? item
        }
        query={query}
        value={value}
        onOpenChange={(open) => {
          if (open) {
            setQuery("");
          }
        }}
        onOpenChangeComplete={(open) => {
          if (!open) {
            trigger?.focus();
          }
        }}
        onQueryChange={setQuery}
        onValueChange={(next) => {
          if (next) {
            change(next);
          }
        }}
      >
        <ComboboxTrigger
          ref={setTrigger}
          id={id}
          aria-labelledby={`${labelId} ${id}`}
          className="w-full justify-between"
          render={<Button variant="outline" />}
        >
          <span className="truncate font-normal">
            <ComboboxValue />
          </span>
        </ComboboxTrigger>
        <ComboboxContent anchor={trigger}>
          <ComboboxInput
            autoFocus
            aria-label={`Search ${label.toLowerCase()}`}
            placeholder="Search"
            showTrigger={false}
          />
          <ComboboxEmpty>No matches</ComboboxEmpty>
          <ComboboxList>
            {items.map((item) => (
              <ComboboxItem
                key={item.value}
                value={item.value}
                label={item.label}
              >
                {item.label}
              </ComboboxItem>
            ))}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </Field>
  );
};
