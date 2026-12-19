import * as path from "node:path";
import * as os from "node:os";
import * as vscode from "vscode";
import { t } from "../i18n";
import type { HistoryIndex, SessionSummary } from "../sessions/sessionTypes";
import { createSessionMetadataBackup, parseSessionMetadataBackup, type SessionMetadataStores } from "../services/sessionMetadataBackupService";

const MAXIMUM_BYTES = 32 * 1024 * 1024;

export async function exportSessionMetadata(index: HistoryIndex, stores: SessionMetadataStores, sessions: readonly SessionSummary[], extensionVersion: string): Promise<void> {
  try {
    const backup = createSessionMetadataBackup(index, stores, sessions, extensionVersion);
    if (!parseSessionMetadataBackup(backup)) throw new Error("Invalid metadata backup.");
    const bytes = Buffer.from(JSON.stringify(backup, null, 2) + "\n", "utf8");
    if (bytes.byteLength > MAXIMUM_BYTES) throw new Error("Metadata backup exceeds its byte limit.");
    const destination = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.file(path.join(os.homedir(), "session-metadata.json")), filters: { JSON: ["json"] }, title: t("metadataBackup.exportTitle") });
    if (!destination) return;
    await vscode.workspace.fs.writeFile(destination, bytes);
    void vscode.window.showInformationMessage(t("metadataBackup.exported", sessions.length));
  } catch { void vscode.window.showErrorMessage(t("metadataBackup.exportFailed")); }
}
