import { Suspense } from "react";
import { NotesWorkspace } from "@/components/notes/NotesWorkspace";

export default function NotesPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-[var(--mobile-page-height)] md:h-dvh items-center justify-center bg-background text-xs text-muted-foreground">
          Loading notes…
        </div>
      }
    >
      <NotesWorkspace />
    </Suspense>
  );
}
