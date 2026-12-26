import { t as tr, currentLocale } from '../../i18n';
import React, { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';

interface DocumentUploadDialogProps {
  isOpen: boolean;
  partnerId: string | null;
  onClose: () => void;
  onSuccess: () => void;
}

// Define the document type as Record to meet Json requirements
interface DocumentInfo {
  type: string;
  filename: string;
  url: string;
  size: number;
  uploaded_at: string;
  [key: string]: string | number; // Add index signature to match Json requirements
}

export function DocumentUploadDialog({ 
  isOpen, 
  partnerId, 
  onClose, 
  onSuccess 
}: DocumentUploadDialogProps) {
  const [file, setFile] = useState<File | null>(null);
  const [docType, setDocType] = useState('identity');
  const [isUploading, setIsUploading] = useState(false);
  const { toast } = useToast();

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      setFile(e.target.files[0]);
    }
  };

  const handleUpload = async () => {
    if (!file || !partnerId) return;

    try {
      setIsUploading(true);
      
      // الرفع إلى حاوية المستندات الخاصة الموجودة، تحت مجلد الشركاء
      const fileName = `partners/${partnerId}/${docType}/${Date.now()}-${file.name}`;
      const { error: fileError } = await supabase.storage
        .from('documents')
        .upload(fileName, file);

      if (fileError) throw fileError;
            
      // Update partner record with document info
      type PartnerDocumentsClient = {
        from: (table: string) => {
          update: (values: { documents: DocumentInfo[] }) => {
            eq: (column: string, value: string) => Promise<{
              error: { message: string } | null;
            }>;
          };
          select: (columns: string) => {
            eq: (column: string, value: string) => {
              single: () => Promise<{
                data: { documents: unknown } | null;
                error: { message: string } | null;
              }>;
            };
          };
        };
      };
      const { data: partnerData, error: partnerError } = await (
        supabase as unknown as PartnerDocumentsClient
      )
        .from('company_partners')
        .select('documents')
        .eq('id', partnerId)
        .single();
        
      if (partnerError) throw partnerError;
      
      // Prepare the documents array
      let documents: DocumentInfo[] = [];
      
      if (partnerData?.documents) {
        // Type assertion to handle dynamic data from database
        if (typeof partnerData.documents === 'string') {
          try {
            documents = JSON.parse(partnerData.documents) as DocumentInfo[];
          } catch (e) {
            documents = [];
          }
        } else if (Array.isArray(partnerData.documents)) {
          // Cast to DocumentInfo[] with type assertion after validation
          const docsArray = partnerData.documents as unknown[];
          documents = docsArray.map((doc) => {
            const item = (doc && typeof doc === 'object' ? doc : {}) as Record<string, unknown>;
            return {
              type: typeof item.type === 'string' ? item.type : '',
              filename: typeof item.filename === 'string' ? item.filename : '',
              url: typeof item.url === 'string' ? item.url : '',
              size: typeof item.size === 'number' ? item.size : 0,
              uploaded_at: typeof item.uploaded_at === 'string' ? item.uploaded_at : new Date().toISOString(),
            };
          });
        }
      }
      
      // Add new document
      const newDocument: DocumentInfo = {
        type: docType,
        filename: file.name,
        // مسار التخزين داخل الحاوية الخاصة، لا رابط عام
        url: `documents/${fileName}`,
        size: file.size,
        uploaded_at: new Date().toISOString()
      };
      
      documents.push(newDocument);
      
      // Update the partner record
      const { error: updateError } = await (
        supabase as unknown as PartnerDocumentsClient
      )
        .from('company_partners')
        .update({ documents }) // Supabase will handle the JSON conversion
        .eq('id', partnerId);
        
      if (updateError) throw updateError;
      
      toast({
        title: tr("تم رفع المستند بنجاح"),
        description: tr("تم إضافة المستند لملف الشريك"),
      });
      
      onSuccess();
    } catch (error) {
      console.error("Error uploading document:", error);
      toast({
        title: tr("خطأ في رفع المستند"),
        description: tr("حدث خطأ أثناء محاولة رفع المستند"),
        variant: "destructive",
      });
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr("رفع مستند")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="docType">{tr("نوع المستند")}</Label>
            <select
              id="docType"
              value={docType}
              onChange={(e) => setDocType(e.target.value)}
              className="w-full p-2 border rounded"
            >
              <option value="identity">{tr("هوية وطنية")}</option>
              <option value="commercial">{tr("سجل تجاري")}</option>
              <option value="contract">{tr("عقد تأسيس")}</option>
              <option value="other">{tr("مستند آخر")}</option>
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="file">{tr("اختر الملف")}</Label>
            <Input id="file" type="file" onChange={handleFileChange} />
          </div>
          <div className="flex justify-end space-x-2 space-x-reverse">
            <Button variant="outline" onClick={onClose}>{tr("إلغاء")}</Button>
            <Button 
              onClick={handleUpload} 
              disabled={!file || isUploading}
            >
              {isUploading ? tr("جاري الرفع...") : tr("رفع المستند")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
