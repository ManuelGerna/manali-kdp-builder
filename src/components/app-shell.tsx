import { AppSidebar } from "@/components/app-sidebar";
import { PageHeader } from "@/components/ui/page-header";
import { WorkspaceNavigation } from "@/components/workspace-navigation";

type AppShellProps = {
  children: React.ReactNode;
  title: string;
  eyebrow?: string;
  description?: string;
  actions?: React.ReactNode;
};

export function AppShell({
  children,
  title,
  eyebrow = "KDP Builder",
  description,
  actions,
}: AppShellProps) {
  return (
    <div className="app-shell">
      <AppSidebar />
      <main className="shell-main">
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
