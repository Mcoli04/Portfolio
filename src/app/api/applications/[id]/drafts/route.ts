import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { applyDraftDecision, parseDraftDecision } from "@/lib/applications/draft-approval";
import { claimApplicationForProcessing } from "@/lib/applications/claim";
import { getDefaultResumeVersion } from "@/lib/applications/load-context";
import { ApplicationAutomationEngine } from "@/lib/applications/engine";
import type { Job, Profile } from "@/lib/types/database";

export const runtime = "nodejs";

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const decision = parseDraftDecision(await req.json().catch(() => null));
  if ("error" in decision) return NextResponse.json({ error: decision.error }, { status: 400 });

  const result = await applyDraftDecision(supabase, user.id, params.id, decision);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  if (result.action === "discard") return NextResponse.json({ status: "withdrawn" });

  // Send right away, exactly like a swipe in Auto mode. If the claim loses
  // a race (e.g. the background worker picked it up first), the queued
  // application is still processed — just not in this request.
  const claimed = await claimApplicationForProcessing(supabase, result.application.id);
  if (!claimed) return NextResponse.json({ status: "queued" });

  const [{ data: job }, { data: profile }] = await Promise.all([
    supabase.from("jobs").select("*").eq("id", claimed.job_id).single<Job>(),
    supabase.from("profiles").select("*").eq("id", user.id).single<Profile>(),
  ]);
  if (!job || !profile) {
    await supabase.from("applications").update({ status: "queued" }).eq("id", claimed.id);
    return NextResponse.json({ status: "queued" });
  }

  const resumeVersion = await getDefaultResumeVersion(supabase, profile);
  const outcome = await new ApplicationAutomationEngine().run({ supabase, application: claimed, job, profile, resumeVersion });
  return NextResponse.json({ status: outcome.status, outcome });
}
