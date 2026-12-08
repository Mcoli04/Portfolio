import Link from "next/link";
import type { Metadata } from "next";
import { FileSearch, MessagesSquare, Mail } from "lucide-react";
import { PublicHeader } from "@/components/marketing/public-header";

export const metadata: Metadata = {
  title: "Free job search tools | Sqwer",
  description: "Free ATS resume checker, interview question generator and follow-up email writer. No sign-up needed.",
};

const TOOLS = [
  {
    href: "/tools/ats-checker",
    icon: FileSearch,
    title: "ATS resume checker",
    description: "Score your CV against a job description and see which keywords and sections are missing.",
  },
  {
    href: "/tools/interview-questions",
    icon: MessagesSquare,
    title: "Interview question generator",
    description: "Paste a job ad and get the questions you're likely to be asked, and what each one tests.",
  },
  {
    href: "/tools/follow-up-email",
    icon: Mail,
    title: "Follow-up email writer",
    description: "A polite follow-up after applying, or a thank-you after the interview, ready to copy.",
  },
];

export default function ToolsPage() {
  return (
    <main className="min-h-screen bg-gradient-to-b from-brand-50 via-white to-white">
      <PublicHeader />
      <section className="mx-auto max-w-5xl px-6 pb-20 pt-10">
        <h1 className="text-4xl font-extrabold tracking-tight text-slate-900">Free job search tools</h1>
        <p className="mt-3 text-slate-600">No sign-up. Everything runs in your browser — nothing you paste is stored.</p>
        <div className="mt-10 grid gap-6 sm:grid-cols-3">
          {TOOLS.map((tool) => (
            <Link
              key={tool.href}
              href={tool.href}
              className="rounded-2xl border border-slate-100 bg-white p-6 shadow-card transition hover:border-brand-200 hover:shadow-md"
            >
              <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                <tool.icon className="h-5 w-5" />
              </div>
              <h2 className="text-base font-semibold text-slate-900">{tool.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{tool.description}</p>
            </Link>
          ))}
        </div>
      </section>
    </main>
  );
}
