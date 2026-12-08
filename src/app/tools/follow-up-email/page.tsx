import type { Metadata } from "next";
import { FollowUpEmailWriter } from "@/components/tools/follow-up-email-writer";
import { ToolPageShell } from "@/components/tools/tool-page-shell";

export const metadata: Metadata = {
  title: "Follow-up Email Writer | Sqwer",
  description: "Write a polite follow-up after applying or a thank-you after an interview in seconds.",
};

export default function Page() {
  return (
    <ToolPageShell title="Follow-up email writer" subtitle="A polite follow-up after you apply, or a thank-you after the interview, ready to copy.">
      <FollowUpEmailWriter />
    </ToolPageShell>
  );
}
