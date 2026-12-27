"use client";

import React from "react";
import {
  ResponsiveDialog,
  ResponsiveDialogClose,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { Button } from "@/components/ui/button";
import { LogOut } from "lucide-react";
import { useHaptic } from "@/lib/hooks/useHaptic";
import type { VaultPurgeMode } from "@/lib/crypto/purge";
import { useOptionalVault } from "@/lib/vault/provider";
import { cn } from "@/lib/utils";

interface SignOutConfirmationProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (options?: { vaultPurgeMode?: VaultPurgeMode }) => void;
  allDevices?: boolean;
}

export function SignOutConfirmation({
  isOpen,
  onClose,
  onConfirm,
  allDevices = false,
}: SignOutConfirmationProps) {
  const { trigger } = useHaptic();
  const vault = useOptionalVault();
  const adapter = vault?.adapter ?? null;
  const isUnsyncedOpfs = Boolean(
    adapter &&
    !adapter.capabilities.userOwnedDisk &&
    !adapter.capabilities.cloudSynced,
  );

  const [prevOpen, setPrevOpen] = React.useState(isOpen);
  const [vaultPurgeMode, setVaultPurgeMode] =
    React.useState<VaultPurgeMode>("memory-only");
  const [vaultCheck, setVaultCheck] = React.useState<{
    status: "idle" | "checking" | "ready";
    hasFiles: boolean;
  }>({ status: "idle", hasFiles: false });

  if (isOpen !== prevOpen) {
    setPrevOpen(isOpen);
    if (isOpen) {
      setVaultPurgeMode("memory-only");
      setVaultCheck(
        isUnsyncedOpfs
          ? { status: "checking", hasFiles: false }
          : { status: "idle", hasFiles: false },
      );
    } else {
      setVaultCheck({ status: "idle", hasFiles: false });
    }
  }

  React.useEffect(() => {
    if (!isOpen || !isUnsyncedOpfs || !adapter) return;
    let cancelled = false;
    void adapter
      .listFiles()
      .then((files) => {
        if (!cancelled) {
          setVaultCheck({ status: "ready", hasFiles: files.length > 0 });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setVaultCheck({ status: "ready", hasFiles: false });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, isUnsyncedOpfs, adapter]);

  const isCheckingVault =
    isOpen && isUnsyncedOpfs && vaultCheck.status === "checking";
  const showVaultChoice = isOpen && isUnsyncedOpfs && vaultCheck.hasFiles;

  const title = allDevices ? "Sign Out of All Devices" : "Sign Out";
  const description = allDevices
    ? "This will end your session on every device signed in to this account, including this one. You'll need to log in again everywhere."
    : "Are you sure you want to sign out? You will need to log in again to access your tasks.";

  return (
    <ResponsiveDialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <ResponsiveDialogContent className="sm:max-w-md border-border/80">
        <ResponsiveDialogHeader className="text-left">
          <ResponsiveDialogTitle className="flex items-center gap-2">
            <LogOut className="h-5 w-5" strokeWidth={2.25} />
            {title}
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            {description}
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        {showVaultChoice && (
          <fieldset className="space-y-2 px-4 sm:px-0">
            <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
              Local notes in this browser
            </legend>
            <label
              className={cn(
                "flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition-colors bg-card",
                vaultPurgeMode === "memory-only"
                  ? "border-brand bg-secondary/40"
                  : "border-border hover:bg-accent/40",
              )}
            >
              <input
                type="radio"
                name="vault-purge-mode"
                value="memory-only"
                checked={vaultPurgeMode === "memory-only"}
                onChange={() => setVaultPurgeMode("memory-only")}
                className="mt-1 accent-brand"
              />
              <span className="space-y-0.5 text-sm">
                <span className="block font-medium text-foreground">
                  Keep local vault in this browser
                </span>
                <span className="block text-xs text-muted-foreground">
                  Your local notes stay on this device for when you sign back
                  in.
                </span>
              </span>
            </label>
            <label
              className={cn(
                "flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition-colors bg-card",
                vaultPurgeMode === "delete-opfs"
                  ? "border-destructive-surface-border bg-destructive-surface"
                  : "border-border hover:bg-accent/40",
              )}
            >
              <input
                type="radio"
                name="vault-purge-mode"
                value="delete-opfs"
                checked={vaultPurgeMode === "delete-opfs"}
                onChange={() => setVaultPurgeMode("delete-opfs")}
                className="mt-1 accent-destructive"
              />
              <span className="space-y-0.5 text-sm">
                <span className="block font-medium text-foreground">
                  Delete local vault
                </span>
                <span className="block text-xs text-muted-foreground">
                  Permanently removes unsynced notes from this browser.
                </span>
              </span>
            </label>
          </fieldset>
        )}

        <ResponsiveDialogFooter className="pt-2 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <ResponsiveDialogClose asChild>
            <Button
              variant="outline"
              className="w-full sm:w-auto"
              onClick={() => trigger("tick")}
            >
              Cancel
            </Button>
          </ResponsiveDialogClose>
          <Button
            variant="destructive"
            className="w-full sm:w-auto active:scale-95 transition-transform"
            disabled={isCheckingVault}
            onClick={() => {
              trigger("thud");
              onConfirm({
                vaultPurgeMode: showVaultChoice
                  ? vaultPurgeMode
                  : "memory-only",
              });
            }}
          >
            {title}
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
