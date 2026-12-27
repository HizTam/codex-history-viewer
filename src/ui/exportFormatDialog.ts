import * as vscode from "vscode";
import { t } from "../i18n";
import type { SessionSource } from "../sessions/sessionTypes";

type ExportFormat = "masked" | "raw" | "metadata";

interface ExportFormatOption extends vscode.MessageItem {
  readonly id: ExportFormat;
  readonly description: string;
}

export async function showExportFormatDialog(sources: ReadonlySet<SessionSource>): Promise<ExportFormat | undefined> {
  if (sources.size === 0) return undefined;

  const hasAntigravity = sources.has("antigravity");
  const rawDescription: string[] = [];
  if (!hasAntigravity || sources.size > 1) rawDescription.push(t("export.format.rawJsonlDetail"));
  if (hasAntigravity) rawDescription.push(t("export.format.rawAntigravityDetail"));
  rawDescription.push(t("export.format.rawSensitiveWarning"));

  const options: ExportFormatOption[] = [
    {
      id: "masked",
      title: t("export.format.sanitizedMarkdown"),
      description: t("export.format.sanitizedMarkdownDetail"),
    },
    {
      id: "raw",
      title: t("export.format.rawJsonl"),
      description: rawDescription.join("\n"),
    },
    {
      id: "metadata",
      title: t("export.format.metadata"),
      description: t("export.format.metadataDetail"),
    },
  ];

  const selected = await vscode.window.showInformationMessage(t("export.format.title"), {
    modal: true,
    detail: options.map(({ title, description }) => `${title}\n${description}`).join("\n\n"),
  }, ...options);
  return selected?.id;
}
