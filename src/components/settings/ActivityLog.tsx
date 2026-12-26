import { DateText } from "@/i18n";
import { t as tr, currentLocale } from '../../i18n';

import { useState, useEffect } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Search, AlertTriangle, Info, CheckCircle2 } from "lucide-react";

interface LogEntry {
  id: string;
  timestamp: Date;
  user: string;
  action: string;
  module: string;
  details: string;
  type: "info" | "warning" | "error" | "success";
}

export function ActivityLog() {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [filteredLogs, setFilteredLogs] = useState<LogEntry[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [currentFilter, setCurrentFilter] = useState("all");

  // لا سجلات أنشطة مربوطة بقاعدة البيانات بعد؛ القائمة فارغة بصدق بدل بيانات تجريبية.

  useEffect(() => {
    filterLogs();
  }, [searchTerm, currentFilter, logs]);

  const filterLogs = () => {
    let filtered = [...logs];
    
    // Filter by search term
    if (searchTerm) {
      filtered = filtered.filter(log => 
        log.user.toLowerCase().includes(searchTerm.toLowerCase()) ||
        log.action.toLowerCase().includes(searchTerm.toLowerCase()) ||
        log.module.toLowerCase().includes(searchTerm.toLowerCase()) ||
        log.details.toLowerCase().includes(searchTerm.toLowerCase())
      );
    }
    
    // Filter by type
    if (currentFilter !== "all") {
      filtered = filtered.filter(log => log.type === currentFilter);
    }
    
    setFilteredLogs(filtered);
  };

  const formatDate = (date: Date) => {
    return new Intl.DateTimeFormat(currentLocale(), {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(date);
  };

  const getLogIcon = (type: string) => {
    switch(type) {
      case "info": return <Info className="h-5 w-5 text-blue-500" />;
      case "warning": return <AlertTriangle className="h-5 w-5 text-amber-500" />;
      case "error": return <AlertTriangle className="h-5 w-5 text-red-500" />;
      case "success": return <CheckCircle2 className="h-5 w-5 text-green-500" />;
      default: return <Info className="h-5 w-5 text-blue-500" />;
    }
  };

  const getLogTypeLabel = (type: string) => {
    switch(type) {
      case "info": return tr("معلومات");
      case "warning": return tr("تحذير");
      case "error": return tr("خطأ");
      case "success": return tr("نجاح");
      default: return "";
    }
  };

  const getBadgeVariant = (type: string): "default" | "warning" | "destructive" | "success" => {
    switch(type) {
      case "info": return "default";
      case "warning": return "warning";
      case "error": return "destructive";
      case "success": return "success";
      default: return "default";
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder={tr("بحث في السجل...")}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pe-9 w-full"
          />
        </div>
      </div>

      <Tabs value={currentFilter} onValueChange={setCurrentFilter} className="space-y-4">
        <TabsList>
          <TabsTrigger value="all">{tr("الكل")}</TabsTrigger>
          <TabsTrigger value="info">{tr("معلومات")}</TabsTrigger>
          <TabsTrigger value="success">{tr("نجاح")}</TabsTrigger>
          <TabsTrigger value="warning">{tr("تحذير")}</TabsTrigger>
          <TabsTrigger value="error">{tr("أخطاء")}</TabsTrigger>
        </TabsList>

        <TabsContent value="all" className="mt-0">
          <LogList logs={filteredLogs} formatDate={formatDate} getLogIcon={getLogIcon} getLogTypeLabel={getLogTypeLabel} getBadgeVariant={getBadgeVariant} />
        </TabsContent>
        
        <TabsContent value="info" className="mt-0">
          <LogList logs={filteredLogs} formatDate={formatDate} getLogIcon={getLogIcon} getLogTypeLabel={getLogTypeLabel} getBadgeVariant={getBadgeVariant} />
        </TabsContent>
        
        <TabsContent value="success" className="mt-0">
          <LogList logs={filteredLogs} formatDate={formatDate} getLogIcon={getLogIcon} getLogTypeLabel={getLogTypeLabel} getBadgeVariant={getBadgeVariant} />
        </TabsContent>
        
        <TabsContent value="warning" className="mt-0">
          <LogList logs={filteredLogs} formatDate={formatDate} getLogIcon={getLogIcon} getLogTypeLabel={getLogTypeLabel} getBadgeVariant={getBadgeVariant} />
        </TabsContent>
        
        <TabsContent value="error" className="mt-0">
          <LogList logs={filteredLogs} formatDate={formatDate} getLogIcon={getLogIcon} getLogTypeLabel={getLogTypeLabel} getBadgeVariant={getBadgeVariant} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

interface LogListProps {
  logs: LogEntry[];
  formatDate: (date: Date) => string;
  getLogIcon: (type: string) => JSX.Element;
  getLogTypeLabel: (type: string) => string;
  getBadgeVariant: (type: string) => "default" | "warning" | "destructive" | "success";
}

function LogList({ logs, formatDate, getLogIcon, getLogTypeLabel, getBadgeVariant }: LogListProps) {
  if (logs.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center py-12">
          <Info className="h-8 w-8 text-muted-foreground mb-4" />
          <p className="text-muted-foreground">{tr("لا توجد سجلات تطابق البحث")}</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {logs.map(log => (
        <Card key={log.id} className="overflow-hidden">
          <div className={`h-1 ${
            log.type === 'info' ? 'bg-blue-500' : 
            log.type === 'warning' ? 'bg-amber-500' : 
            log.type === 'error' ? 'bg-red-500' : 
            'bg-green-500'
          }`}></div>
          <CardContent className="pt-6">
            <div className="flex items-start gap-4">
              <div className="flex-shrink-0">
                {getLogIcon(log.type)}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-2">
                  <div>
                    <p className="font-medium">{log.details}</p>
                    <p className="text-sm text-muted-foreground">
                      <span className="font-medium">{log.user}</span> • {log.action} • {log.module}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 whitespace-nowrap">
                    <Badge variant={getBadgeVariant(log.type)}>
                      {getLogTypeLabel(log.type)}
                    </Badge>
                    <span className="text-sm text-muted-foreground">
                      <DateText value={log.timestamp} />
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
