import type { ReactNode } from "react";

/** ترويسة صفحة موحدة: عنوان ووصف وإجراء رئيسي واحد. */
export default function PageHeader({ title, description, action }: {
  title: string; description?: string; action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="space-y-1">
        <h1 className="text-lg font-bold leading-snug">{title}</h1>
        {description && <p className="text-[13px] leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}
