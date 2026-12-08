import type { SupabaseClient } from "@supabase/supabase-js";
import type { Profile, ResumeVersion } from "@/lib/types/database";

/** The latest version of the user's default CV, or null if they have none. */
export async function getDefaultResumeVersion(supabase: SupabaseClient, profile: Profile): Promise<ResumeVersion | null> {
  if (!profile.default_resume_id) return null;
  const { data: resume } = await supabase
    .from("resumes")
    .select("latest_version_id")
    .eq("id", profile.default_resume_id)
    .single();
  if (!resume?.latest_version_id) return null;
  const { data: version } = await supabase
    .from("resume_versions")
    .select("*")
    .eq("id", resume.latest_version_id)
    .single<ResumeVersion>();
  return version ?? null;
}
