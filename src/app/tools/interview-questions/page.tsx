import type { Metadata } from "next";
import { InterviewQuestionGenerator } from "@/components/tools/interview-question-generator";
import { ToolPageShell } from "@/components/tools/tool-page-shell";

export const metadata: Metadata = {
  title: "Interview Question Generator | Sqwer",
  description: "Paste a job ad and get the questions you're likely to be asked, with what each one is really testing.",
};

export default function Page() {
  return (
    <ToolPageShell title="Interview question generator" subtitle="Paste a job ad and get the questions you're most likely to face — and what each one is really testing.">
      <InterviewQuestionGenerator />
    </ToolPageShell>
  );
}
