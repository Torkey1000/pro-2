
import { SidebarProvider, Sidebar, SidebarContent, SidebarTrigger } from "@/components/ui/sidebar";
import { Menu, Settings, LogOut, LayoutDashboard, Calculator, Users, Wallet, FolderKanban, UserSquare2, FileText } from "lucide-react";
import { useEffect, useState } from "react";
import { AppNavigation } from "./AppNavigation";
import { 
  DropdownMenu, 
  DropdownMenuContent, 
  DropdownMenuItem, 
  DropdownMenuLabel, 
  DropdownMenuSeparator, 
  DropdownMenuTrigger 
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useNavigate, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const [userEmail, setUserEmail] = useState("");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setUserEmail(data.session?.user.email ?? "");
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserEmail(session?.user.email ?? "");
    });
    return () => subscription.unsubscribe();
  }, []);
  const { toast } = useToast();
  const navigate = useNavigate();

  const handleLogout = async () => {
    try {
      await supabase.auth.signOut();
      toast({
        title: "تم تسجيل الخروج",
        description: "تم تسجيل خروجك بنجاح",
      });
      navigate("/auth/login", { replace: true });
    } catch (error) {
      console.error("Error during logout:", error);
      toast({
        title: "حدث خطأ",
        description: "لم نتمكن من تسجيل خروجك. الرجاء المحاولة مرة أخرى.",
        variant: "destructive",
      });
    }
  };

  // إنشاء قائمة الانتقال السريع مع تصنيف العناصر حسب المجموعة - تظهر أيضًا في الجانب الأيمن
  const organizeQuickLinks = () => {
    const categories = {
      "نظرة عامة": [
        { icon: LayoutDashboard, label: "لوحة المعلومات", href: "/dashboard" },
      ],
      "العمليات المالية": [
        { icon: Wallet, label: "المحاسبة", href: "/accounting" },
        { icon: Calculator, label: "الزكاة والضرائب", href: "/zakat" },
      ],
      "العمليات الأساسية": [
        { icon: Users, label: "الموارد البشرية", href: "/hr" },
        { icon: Users, label: "الشركاء", href: "/partners" },
        { icon: UserSquare2, label: "العملاء", href: "/clients" },
        { icon: FolderKanban, label: "المشاريع", href: "/projects" },
      ],
      "الوثائق والمستندات": [
        { icon: FileText, label: "المستندات", href: "/documents" },
      ],
      "الأدوات والإعدادات": [
        { icon: Settings, label: "إعدادات النظام", href: "/settings" },
      ],
    };
    
    return categories;
  };
  
  const quickLinksCategories = organizeQuickLinks();

  return (
    <SidebarProvider>
      <div dir="rtl" className="min-h-screen flex w-full bg-background">
        <Sidebar className="border-l bg-card" side="right">
          <SidebarContent>
            <AppNavigation />
          </SidebarContent>
        </Sidebar>
        <main className="flex-1 overflow-hidden">
          <div className="h-16 border-b flex items-center justify-between px-6">
            <div className="flex items-center gap-4">
              <SidebarTrigger>
                <div className="p-2 hover:bg-accent rounded-md transition-colors">
                  <Menu className="h-5 w-5" />
                </div>
              </SidebarTrigger>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="h-9 gap-1">
                    <LayoutDashboard className="h-4 w-4" />
                    <span className="hidden md:inline">الانتقال السريع</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56 bg-card bg-opacity-100 border border-border">
                  <DropdownMenuLabel>الانتقال السريع</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  
                  {Object.entries(quickLinksCategories).map(([category, links]) => (
                    <div key={category}>
                      <DropdownMenuLabel className="text-xs text-muted-foreground py-1">
                        {category}
                      </DropdownMenuLabel>
                      {links.map((link) => (
                        <DropdownMenuItem key={link.href} asChild>
                          <Link to={link.href} className="flex items-center gap-2 cursor-pointer">
                            <link.icon className="h-4 w-4" />
                            <span>{link.label}</span>
                          </Link>
                        </DropdownMenuItem>
                      ))}
                      <DropdownMenuSeparator />
                    </div>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="h-8 w-8 rounded-full" size="icon">
                  <Avatar className="h-8 w-8">
                    <AvatarImage src="" alt="المستخدم" />
                    <AvatarFallback>{userEmail ? userEmail.charAt(0).toUpperCase() : "م"}</AvatarFallback>
                  </Avatar>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-56 bg-card bg-opacity-100 border border-border" align="end" forceMount>
                <DropdownMenuLabel className="font-normal">
                  <div className="flex flex-col space-y-1">
                    <p className="text-sm font-medium leading-none">مستخدم النظام</p>
                    <p className="text-xs leading-none text-muted-foreground">
                      {userEmail}
                    </p>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="cursor-pointer" asChild>
                  <Link to="/settings" className="flex items-center">
                    <Settings className="ml-2 h-4 w-4" />
                    <span>الإعدادات</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="cursor-pointer" onClick={handleLogout}>
                  <LogOut className="ml-2 h-4 w-4" />
                  <span>تسجيل الخروج</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <div className="p-6 overflow-auto max-h-[calc(100vh-4rem)]">
            {children}
          </div>
        </main>
      </div>
    </SidebarProvider>
  );
}
