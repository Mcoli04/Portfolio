import { test } from "node:test";
import assert from "node:assert/strict";
import { buildInterviewPrep, talkingPointFor } from "./prep";
import type { Job, Profile } from "@/lib/types/database";

const profile = {
  skills: ["SQL", "Excel"],
  job_titles: ["Data Analyst"],
  headline: null,
  years_experience: 3,
} as unknown as Profile;

test("skill talking points only claim skills that are actually on the profile", () => {
  const onCv = talkingPointFor({ category: "skill", skill: "sql", question: "", why: "" }, profile, "Acme");
  const notOnCv = talkingPointFor({ category: "skill", skill: "python", question: "", why: "" }, profile, "Acme");
  assert.match(onCv!, /Your CV lists SQL\./);
  assert.match(notOnCv!, /isn't on your CV/);
  assert.match(notOnCv!, /Don't claim experience/);
});

test("the opening talking point uses only profile facts, and stays generic when there are none", () => {
  const full = talkingPointFor({ category: "opening", question: "", why: "" }, profile, "Acme");
  assert.match(full!, /Data Analyst/);
  assert.match(full!, /3 years/);
  const empty = talkingPointFor(
    { category: "opening", question: "", why: "" },
    { skills: [], job_titles: [], headline: null, years_experience: null } as unknown as Profile,
    "Acme"
  );
  assert.doesNotMatch(empty!, /From your CV/);
});

test("buildInterviewPrep uses description, responsibilities and requirements", () => {
  const job = {
    title: "Data Analyst",
    company_name: "Acme",
    description: "Join our team.",
    responsibilities: "Build Power BI dashboards. Maintain Power BI reports.",
    requirements: "SQL required. SQL testing.",
  } as unknown as Job;
  const prep = buildInterviewPrep(job, profile);
  assert.ok(prep.some((q) => q.skill === "power bi"));
  assert.ok(prep.every((q) => "talkingPoint" in q));
  assert.ok(prep.some((q) => q.category === "motivation" && /Acme/.test(q.talkingPoint ?? "")));
});
