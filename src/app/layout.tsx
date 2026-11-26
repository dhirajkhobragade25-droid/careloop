import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CareLoop | Doctor-led follow-up for chronic disease",
  description: "CareLoop keeps the treating doctor in the loop between visits for diabetes, hypertension and heart failure. Demo with fictional patients.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className="h-full antialiased"
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
