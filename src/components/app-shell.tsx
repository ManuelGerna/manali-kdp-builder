import { AppSidebar } from "@/components/app-sidebar";
import { PageHeader } from "@/components/ui/page-header";
import { WorkspaceNavigation } from "@/components/workspace-navigation";

type AppShellProps = {
  children: React.ReactNode;
  title: string;
  eyebrow?: string;
  description?: string;
  actions?: React.ReactNode;
  compact?: boolean;
};

export function AppShell({
  children,
  title,
  eyebrow = "KDP Builder",
  description,
  actions,
  compact = false,
}: AppShellProps) {
  return (
    <div className="app-shell">
      <AppSidebar />
      <main className={compact ? "shell-main shell-main-compact" : "shell-main"}>
        <PageHeader
          actions={actions}
          description={description}
          eyebrow={eyebrow}
          title={title}
        />
        <WorkspaceNavigation />
        {children}
      </main>
    </div>
  );
}
