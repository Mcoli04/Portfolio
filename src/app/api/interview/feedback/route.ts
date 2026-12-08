import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isBillingConfigured } from "@/lib/config";
import { canUseInterviewPrep } from "@/lib/billing/plans";
import { assessAnswer } from "@/lib/tools/answer-feedback";
import { coachAnswer } from "@/lib/interview/coaching";
import type { BillingAccount } from "@/lib/types/database";

export const runtime = "nodejs";

const MAX_ANSWER = 4000;
const MAX_QUESTION = 500;

export async function POST(req: NextRequest) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const { applicationId, question, answer, skill } = (body ?? {}) as Record<string, unknown>;
  if (typeof applicationId !== "string" || typeof question !== "string" || typeof answer !== "string") {
    return NextResponse.json({ error: "applicationId, question and answer are required." }, { status: 400 });
  }
  if (!answer.trim() || answer.length > MAX_ANSWER || !question.trim() || question.length > MAX_QUESTION) {
    return NextResponse.json({ error: `Answers must be 1–${MAX_ANSWER} characters.` }, { status: 400 });
  }

  const { data: application } = await supabase
    .from("applications")
    .select("id, jobs(title)")
    .eq("id", applicationId)
    .eq("user_id", user.id)
    .maybeSingle<{ id: string; jobs: { title: string } | null }>();
  if (!application) return NextResponse.json({ error: "Application not found." }, { status: 404 });

  const { data: account } = await supabase.from("billing_accounts").select("*").eq("user_id", user.id).maybeSingle<BillingAccount>();
  if (!canUseInterviewPrep(isBillingConfigured, account)) {
    return NextResponse.json({ error: "Interview prep is part of Premium." }, { status: 402 });
  }

  const feedback = assessAnswer(answer, { skill: typeof skill === "string" && skill ? skill : undefined });
  const coaching = await coachAnswer(question, answer, application.jobs?.title ?? "this role");
  return NextResponse.json({ feedback, coaching });
}
