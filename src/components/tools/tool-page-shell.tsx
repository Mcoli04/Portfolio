import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PublicHeader } from "@/components/marketing/public-header";
import { Button } from "@/components/ui/button";

export function ToolPageShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-gradient-to-b from-brand-50 via-white to-white">
      <PublicHeader />
      <div className="mx-auto max-w-6xl px-6 pb-20">
        <Link href="/tools" className="text-sm font-medium text-brand-600 hover:underline">
          ← All free tools
        </Link>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">{title}</h1>
        <p className="mt-2 max-w-2xl text-slate-600">{subtitle}</p>
        <div className="mt-10">{children}</div>

        <div className="mt-16 rounded-2xl bg-slate-950 p-8 text-center">
          <p className="text-lg font-semibold text-white">Let Sqwer do this for every application.</p>
          <p className="mt-1 text-sm text-slate-400">
            Upload your CV once — we tailor it and write a cover letter for every Malta job you swipe right on.
          </p>
          <Link href="/signup" className="mt-5 inline-block">
            <Button>
              Get started free <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
        </div>
      </div>
    </main>
  );
}
