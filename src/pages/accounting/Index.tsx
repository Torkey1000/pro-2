import { t as tr, currentLocale } from '../../i18n';

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import JournalEntryTable from "./components/JournalEntryTable";
import JournalEntryDialog from "./components/JournalEntryDialog";
import JournalEntryImportExport from "./components/JournalEntryImportExport";
import { useJournalEntries } from "./hooks/useJournalEntries";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import Ledger from "@/components/accounting/ledger/Ledger";
import PageHeader from "@/components/PageHeader";
import type { JournalEntry } from "@/types/database";

export default function AccountingPage() {
  const [isOpen, setIsOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<JournalEntry | null>(null);
  const { journalEntries, isLoading, fetchJournalEntries, handleDeleteEntry } = useJournalEntries();

  const handleEditEntry = (entry: JournalEntry) => {
    setEditingEntry(entry);
    setIsOpen(true);
  };

  const handleAddEntry = () => {
    setEditingEntry(null);
    setIsOpen(true);
  };

  const handleDialogClose = () => {
    setIsOpen(false);
    setEditingEntry(null);
  };

  return (
    <>
      <div className="space-y-6">
      <PageHeader title={tr("المحاسبة")} description={tr("الدفاتر المزدوجة وشجرة الحسابات وميزان المراجعة")} />
      <Tabs defaultValue="ledger">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="ledger">{tr("الدفاتر")}</TabsTrigger>
          <TabsTrigger value="legacy">{tr("القيود السابقة")}</TabsTrigger>
        </TabsList>
        <TabsContent value="ledger">
          <Ledger />
        </TabsContent>
        <TabsContent value="legacy">
      <Card>
        <CardHeader>
          <CardTitle className="flex justify-between items-center">
            {' '}{tr("النظام المحاسبي")}{' '}<JournalEntryImportExport 
              journalEntries={journalEntries} 
              onImportSuccess={fetchJournalEntries} 
            />
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Button className="mb-4" onClick={handleAddEntry}>
            <Plus className="ms-2" /> {' '}{tr("إضافة قيد محاسبي")}{' '}</Button>
          
          <JournalEntryTable 
            entries={journalEntries} 
            isLoading={isLoading} 
            onEdit={handleEditEntry}
            onDelete={handleDeleteEntry}
          />
          
          <JournalEntryDialog 
            isOpen={isOpen}
            setIsOpen={setIsOpen}
            editingEntry={editingEntry}
            onSuccess={fetchJournalEntries}
          />
        </CardContent>
      </Card>
        </TabsContent>
      </Tabs>
    </div>
    </>
  );
}
