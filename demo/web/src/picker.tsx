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

interface GroupedPickerProps {
  label: string;
  hideLabel?: boolean;
  value: string;
  groups: OptionGroup[];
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

const labelFromGroups = (groups: OptionGroup[], value: string) => {
  for (const group of groups) {
    const match = group.items.find((item) => item.value === value);
    if (match) {
      return match.label;
    }
  }
  return value;
};

/** A grouped, searchable picker for question and indicator lists. */
export const GroupedSearchPicker = ({
  label,
  hideLabel = false,
  value,
  groups,
  change,
}: GroupedPickerProps) => {
  const id = useId();
  const labelId = `${id}-label`;
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const [query, setQuery] = useState("");
  const visibleGroups = filterGroups(groups, query);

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
        filter={() => true}
        itemToLabel={(item: string) => labelFromGroups(groups, item)}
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
        <ComboboxContent anchor={trigger} className="min-w-64">
          <ComboboxInput
            autoFocus
            aria-label={`Search ${label.toLowerCase()}`}
            placeholder="Search"
            showTrigger={false}
          />
          {visibleGroups.length === 0 && (
            <div className="text-muted-foreground py-2 text-center text-sm">
              No matches
            </div>
          )}
          <ComboboxList>
            {visibleGroups.map((group, index) => (
              <Fragment key={group.id}>
                {index > 0 && <ComboboxSeparator />}
                <ComboboxGroup>
                  <ComboboxLabel>{group.label}</ComboboxLabel>
                  {group.items.map((item) => (
                    <ComboboxItem
                      key={item.value}
                      value={item.value}
                      label={item.label}
                    >
                      {item.label}
                    </ComboboxItem>
                  ))}
                </ComboboxGroup>
              </Fragment>
            ))}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </Field>
  );
};

/** Tab-bar combobox trigger matching the native minimal tab strip. */
export const QuestionTabPicker = ({
  value,
  active,
  triggerLabel,
  groups,
  change,
}: {
  value: string;
  active: boolean;
  triggerLabel: ReactNode;
  groups: OptionGroup[];
  change: (value: string) => void;
}) => {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const [query, setQuery] = useState("");
  const visibleGroups = filterGroups(groups, query);

  return (
    <Combobox
      autoHighlight="always"
      filter={() => true}
      itemToLabel={(item: string) => labelFromGroups(groups, item)}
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
        aria-label="Browse all questions"
        aria-pressed={active}
        className="inline-flex items-center"
      >
        <span className="mr-1">{triggerLabel}</span>
      </ComboboxTrigger>
      <ComboboxContent anchor={trigger} className="w-72">
        <ComboboxInput
          autoFocus
          aria-label="Search questions"
          placeholder="Search questions"
          showTrigger={false}
        />
        {visibleGroups.length === 0 && (
          <div className="text-muted-foreground py-2 text-center text-sm">
            No matches
          </div>
        )}
        <ComboboxList>
          {visibleGroups.map((group, index) => (
            <Fragment key={group.id}>
              {index > 0 && <ComboboxSeparator />}
              <ComboboxGroup>
                <ComboboxLabel>{group.label}</ComboboxLabel>
                {group.items.map((item) => (
                  <ComboboxItem
                    key={item.value}
                    value={item.value}
                    label={item.label}
                  >
                    {item.label}
                  </ComboboxItem>
                ))}
              </ComboboxGroup>
            </Fragment>
          ))}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
};
