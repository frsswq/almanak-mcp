import { ArrowUpRight, Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

import { CopyButton } from "./copy-button";
import type { Source } from "./questions";
import { downloadFile, shortHash } from "./questions";

export const ExportDialog = ({
  triggerLabel = "Export",
  title,
  description,
  bundle,
  sources,
  svgCardUrl,
}: {
  triggerLabel?: string;
  title: string;
  description: string;
  bundle: () => { filename: string; csv: string; json: string };
  sources: Source[];
  svgCardUrl?: string;
}) => {
  const uniqueSources = [
    ...new Map(sources.map((item) => [item.sha256, item])).values(),
  ];

  const handleDownload = (format: "csv" | "json") => {
    const file = bundle();
    if (format === "csv") {
      downloadFile(`${file.filename}.csv`, file.csv, "text/csv;charset=utf-8");
      return;
    }
    downloadFile(
      `${file.filename}.json`,
      file.json,
      "application/json;charset=utf-8"
    );
  };

  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>
        <Download data-icon="inline-start" />
        {triggerLabel}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => handleDownload("csv")}>
            <Download data-icon="inline-start" />
            Download CSV
          </Button>
          <Button variant="outline" onClick={() => handleDownload("json")}>
            <Download data-icon="inline-start" />
            Download JSON
          </Button>
          {svgCardUrl && (
            <Button
              variant="outline"
              render={
                <a
                  href={svgCardUrl}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Open SVG card"
                />
              }
            >
              Open SVG card
              <ArrowUpRight data-icon="inline-end" />
            </Button>
          )}
        </div>
        {uniqueSources.length > 0 && (
          <div className="flex flex-col gap-2">
            <h3 className="text-muted-foreground text-xs font-medium">
              Included source receipts
            </h3>
            <ul className="flex max-h-48 [scrollbar-width:thin] flex-col gap-1.5 overflow-y-auto">
              {uniqueSources.map((src) => (
                <li
                  key={src.sha256}
                  className="bg-muted flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5"
                >
                  <div className="min-w-0">
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium underline underline-offset-2"
                    >
                      {src.label} ({src.format})
                      <ArrowUpRight aria-hidden="true" className="size-3" />
                    </a>
                    <p
                      className="text-muted-foreground truncate font-mono text-xs"
                      title={src.sha256}
                    >
                      sha256:{shortHash(src.sha256)}
                    </p>
                  </div>
                  <CopyButton
                    text={src.sha256}
                    label={`Copy SHA-256 for ${src.label}`}
                    size="icon-sm"
                  />
                </li>
              ))}
            </ul>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
