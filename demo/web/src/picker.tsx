import type { ReactNode } from "react";
import { Fragment, useId, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxSeparator,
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

import type { OptionGroup } from "./questions";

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

type SearchOptions =
  | { items: PickerProps["items"]; groups?: never }
  | { groups: OptionGroup[]; items?: never };

const renderItem = (item: PickerProps["items"][number]) => (
  <ComboboxItem key={item.value} value={item.value} label={item.label}>
    {item.label}
  </ComboboxItem>
);

const filterGroups = (groups: OptionGroup[], rawQuery: string) => {
  const needle = rawQuery.trim().toLowerCase();
  if (!needle) {
    return groups;
  }
  return groups
    .map((group) =>
      group.label.toLowerCase().includes(needle)
        ? group
        : {
            ...group,
            items: group.items.filter((item) =>
              item.label.toLowerCase().includes(needle)
            ),
          }
    )
    .filter((group) => group.items.length > 0);
};

const SearchCombobox = ({
  value,
  items,
  groups,
  change,
  searchLabel,
  placeholder,
  className,
  children,
}: SearchOptions & {
  value: string;
  change: (value: string) => void;
  searchLabel: string;
  placeholder: string;
  className?: string;
  children: (ref: (element: HTMLButtonElement | null) => void) => ReactNode;
}) => {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const [query, setQuery] = useState("");
  const options = items ?? groups.flatMap((group) => group.items);
  const visibleGroups = groups && filterGroups(groups, query);

  return (
    <Combobox
      autoHighlight="always"
      filter={groups ? () => true : undefined}
      itemToLabel={(item: string) =>
        options.find((option) => option.value === item)?.label ?? item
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
      {children(setTrigger)}
      <ComboboxContent anchor={trigger} className={className}>
        <ComboboxInput
          autoFocus
          aria-label={searchLabel}
          placeholder={placeholder}
          showTrigger={false}
        />
        {items && <ComboboxEmpty>No matches</ComboboxEmpty>}
        {visibleGroups?.length === 0 && (
          <div className="text-muted-foreground py-2 text-center text-sm">
            No matches
          </div>
        )}
        <ComboboxList>
          {items?.map(renderItem)}
          {visibleGroups?.map((group, index) => (
            <Fragment key={group.id}>
              {index > 0 && <ComboboxSeparator />}
              <ComboboxGroup>
                <ComboboxLabel>{group.label}</ComboboxLabel>
                {group.items.map(renderItem)}
              </ComboboxGroup>
            </Fragment>
          ))}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
};

export const SearchPicker = ({
  label,
  hideLabel,
  ...picker
}: Omit<PickerProps, "items"> & SearchOptions) => {
  const id = useId();
  const labelId = `${id}-label`;
  return (
    <Field>
      <FieldLabel
        id={labelId}
        htmlFor={id}
        className={hideLabel ? "sr-only" : undefined}
      >
        {label}
      </FieldLabel>
      <SearchCombobox
        {...picker}
        searchLabel={`Search ${label.toLowerCase()}`}
        placeholder="Search"
        className={picker.groups ? "min-w-64" : undefined}
      >
        {(ref) => (
          <ComboboxTrigger
            ref={ref}
            id={id}
            aria-labelledby={`${labelId} ${id}`}
            className="w-full justify-between"
            render={<Button variant="outline" />}
          >
            <span className="truncate font-normal">
              <ComboboxValue />
            </span>
          </ComboboxTrigger>
        )}
      </SearchCombobox>
    </Field>
  );
};

/** Tab-bar combobox trigger matching the native minimal tab strip. */
export const QuestionTabPicker = ({
  active,
  triggerLabel,
  ...picker
}: {
  value: string;
  active: boolean;
  triggerLabel: ReactNode;
  groups: OptionGroup[];
  change: (value: string) => void;
}) => (
  <SearchCombobox
    {...picker}
    searchLabel="Search questions"
    placeholder="Search questions"
    className="w-72"
  >
    {(ref) => (
      <ComboboxTrigger
        ref={ref}
        aria-label="Browse all questions"
        aria-pressed={active}
        className="inline-flex items-center"
      >
        <span className="mr-1">{triggerLabel}</span>
      </ComboboxTrigger>
    )}
  </SearchCombobox>
);
