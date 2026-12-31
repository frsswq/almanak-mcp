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

import { downloadFile } from "./questions";

export const ExportDialog = ({
  triggerLabel = "Export",
  title,
  description,
  bundle,
  imageUrl,
}: {
  triggerLabel?: string;
  title: string;
  description: string;
  bundle: () => { filename: string; csv: string; json: string };
  imageUrl?: string;
}) => {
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
          {imageUrl && (
            <Button
              variant="outline"
              render={
                <a
                  href={imageUrl}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Open image"
                />
              }
            >
              Open image
              <ArrowUpRight data-icon="inline-end" />
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
