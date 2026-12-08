import type { Metadata } from "next";
import { AtsChecker } from "@/components/tools/ats-checker";
import { ToolPageShell } from "@/components/tools/tool-page-shell";

export const metadata: Metadata = {
  title: "Free ATS Resume Checker | Sqwer",
  description: "See how your CV scores against applicant tracking systems and which job-description keywords you're missing.",
};

export default function Page() {
  return (
    <ToolPageShell title="ATS resume checker" subtitle="Score your CV against a job description and see exactly which keywords and sections are missing.">
      <AtsChecker />
    </ToolPageShell>
  );
}
