import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { DraftReview } from "@/components/app/draft-review";
import type { Application, Job } from "@/lib/types/database";

export const dynamic = "force-dynamic";

interface ApplicationRow extends Application {
  jobs: Job | null;
}

export default async function DraftsPage({ params }: { params: { id: string } }) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: application } = await supabase
    .from("applications")
    .select("*, jobs(*)")
    .eq("id", params.id)
    .eq("user_id", user.id)
    .maybeSingle<ApplicationRow>();
  if (!application) redirect("/applications");

  const docIds = [application.submitted_resume_id, application.cover_letter_id].filter((id): id is string => !!id);
  const { data: docs } = docIds.length
    ? await supabase.from("submitted_documents").select("id, content_text").in("id", docIds)
    : { data: [] as { id: string; content_text: string | null }[] };
  const resume = docs?.find((d) => d.id === application.submitted_resume_id)?.content_text ?? "";
  const coverLetter = docs?.find((d) => d.id === application.cover_letter_id)?.content_text ?? "";

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-100 bg-white px-6 py-4">
        <div className="mx-auto max-w-3xl">
          <h1 className="text-lg font-bold text-slate-900">Review your application</h1>
          <p className="text-sm text-slate-500">
            {application.jobs?.title ?? "Application"}
            {application.jobs?.company_name ? ` at ${application.jobs.company_name}` : ""}
          </p>
        </div>
      </header>
      <main className="mx-auto max-w-3xl p-6">
        {application.status === "awaiting_approval" ? (
          <>
            <p className="mb-6 text-sm text-slate-600">
              Edit anything you like. Nothing is sent until you approve.
            </p>
            <DraftReview applicationId={application.id} resumeText={resume} coverLetterText={coverLetter} />
          </>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            This application isn&apos;t waiting for your approval.
          </div>
        )}
      </main>
    </div>
  );
}
