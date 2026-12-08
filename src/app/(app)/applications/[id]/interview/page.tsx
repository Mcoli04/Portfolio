import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isBillingConfigured } from "@/lib/config";
import { canUseInterviewPrep } from "@/lib/billing/plans";
import { buildInterviewPrep } from "@/lib/interview/prep";
import { InterviewPrep } from "@/components/app/interview-prep";
import { Button } from "@/components/ui/button";
import type { Application, BillingAccount, Job, Profile } from "@/lib/types/database";

export const dynamic = "force-dynamic";

interface ApplicationRow extends Application {
  jobs: Job | null;
}

export default async function InterviewPrepPage({ params }: { params: { id: string } }) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: application }, { data: profile }, { data: account }] = await Promise.all([
    supabase.from("applications").select("*, jobs(*)").eq("id", params.id).eq("user_id", user.id).maybeSingle<ApplicationRow>(),
    supabase.from("profiles").select("*").eq("id", user.id).single<Profile>(),
    supabase.from("billing_accounts").select("*").eq("user_id", user.id).maybeSingle<BillingAccount>(),
  ]);
  if (!application?.jobs || !profile) redirect("/applications");

  const allowed = canUseInterviewPrep(isBillingConfigured, account);

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-100 bg-white px-6 py-4">
        <div className="mx-auto max-w-3xl">
          <h1 className="text-lg font-bold text-slate-900">Interview prep</h1>
          <p className="text-sm text-slate-500">
            {application.jobs.title} at {application.jobs.company_name}
          </p>
        </div>
      </header>
      <main className="mx-auto max-w-3xl p-6">
        {allowed ? (
          <>
            <p className="mb-6 text-sm text-slate-600">
              Questions you&apos;re likely to face for this role, based on the job description, with pointers drawn from your CV.
              Practise your answers and get feedback.
            </p>
            <InterviewPrep applicationId={application.id} questions={buildInterviewPrep(application.jobs, profile)} />
          </>
        ) : (
          <div className="rounded-2xl border border-brand-200 bg-white p-8 text-center">
            <p className="text-base font-semibold text-slate-900">Interview prep is part of Premium</p>
            <p className="mt-2 text-sm text-slate-500">
              Get likely questions for every application, talking points from your CV, and feedback on your practice answers.
            </p>
            <Link href="/billing" className="mt-5 inline-block">
              <Button>See Premium</Button>
            </Link>
            <p className="mt-4 text-xs text-slate-400">
              Or try the free{" "}
              <Link href="/tools/interview-questions" className="text-brand-600 hover:underline">
                interview question generator
              </Link>
              .
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
