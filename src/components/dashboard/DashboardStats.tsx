import React from "react";
import { StatCard } from "@/components/dashboard/StatCard";

interface DashboardStatsProps {
  stats: Array<{
    title: string;
    value: string;
    change: string;
    changeType: string;
    icon: React.ReactNode;
  }>;
}

export function DashboardStats({ stats }: DashboardStatsProps) {
  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
      {stats.map((stat) => (
        <StatCard
          key={stat.title}
          title={stat.title}
          value={stat.value}
          description={stat.change}
          icon={stat.icon}
        />
      ))}
    </div>
  );
}
