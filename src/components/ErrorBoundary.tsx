import { Component, type ReactNode } from "react";

/** لا صفحة بيضاء أبداً: أي خطأ رندر يعرض رسالة وزر إعادة تحميل. */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error("[ErrorBoundary]", error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div dir="rtl" style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, fontFamily: "system-ui, sans-serif" }}>
        <div style={{ maxWidth: 480, textAlign: "center" }}>
          <h1 style={{ fontSize: 22, marginBottom: 8 }}>حدث خطأ في تحميل النظام</h1>
          <p style={{ color: "#555", marginBottom: 16 }}>بياناتك محفوظة ولم تُفقد. أعد التحميل، وإن تكرر الخطأ أبلغنا.</p>
          <button onClick={() => window.location.reload()} style={{ padding: "10px 24px", borderRadius: 8, border: 0, background: "#0f766e", color: "#fff", cursor: "pointer", fontSize: 16 }}>إعادة التحميل</button>
          <pre dir="ltr" style={{ marginTop: 16, fontSize: 11, color: "#999", whiteSpace: "pre-wrap" }}>{String(this.state.error.message || this.state.error)}</pre>
        </div>
      </div>
    );
  }
}
